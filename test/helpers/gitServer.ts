import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

/**
 * A minimal smart-HTTP git server for tests: it serves bare repos from `root` by running the real
 * git-upload-pack / git-receive-pack, with optional basic auth. (git-http-mock-server copies the repo
 * on every push, so a push is never visible to a later fetch; this one persists pushes.)
 */
export interface GitServer {
  port: number;
  urlFor(name: string): string;
  close(): Promise<void>;
  /** While down, every request's connection is dropped (as if offline). */
  setDown(down: boolean): void;
  /** Changes the basic-auth credentials the server accepts. */
  setAuth(auth: { user: string; pass: string } | undefined): void;
  /** Runs before a request is served; `service` is git-upload-pack or git-receive-pack. */
  setHook(
    hook:
      | ((req: { service: string; advertise: boolean }) => Promise<void> | void)
      | null,
  ): void;
  /** Number of receive-pack POSTs (actual pushes) served. */
  pushes(): number;
}

export async function startGitServer(
  root: string,
  initialAuth?: { user: string; pass: string },
): Promise<GitServer> {
  let auth = initialAuth;
  let down = false;
  let hook:
    | ((req: { service: string; advertise: boolean }) => Promise<void> | void)
    | null = null;
  let pushes = 0;
  const server = http.createServer(async (req, res) => {
    if (down) {
      req.socket.destroy();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (auth) {
      const expected =
        'Basic ' + Buffer.from(`${auth.user}:${auth.pass}`).toString('base64');
      if (req.headers.authorization !== expected) {
        res.statusCode = 401;
        res.setHeader('WWW-Authenticate', 'Basic');
        res.end('Bad credentials\n');
        return;
      }
    }
    const isInfo = req.method === 'GET' && url.pathname.endsWith('/info/refs');
    const service = isInfo
      ? url.searchParams.get('service')
      : url.pathname.endsWith('/git-upload-pack')
        ? 'git-upload-pack'
        : url.pathname.endsWith('/git-receive-pack')
          ? 'git-receive-pack'
          : null;
    if (service !== 'git-upload-pack' && service !== 'git-receive-pack') {
      res.statusCode = 404;
      res.end();
      return;
    }
    if (hook) await hook({ service, advertise: isInfo });
    if (service === 'git-receive-pack' && !isInfo) pushes++;
    const name = url.pathname.split('/').filter(Boolean)[0] ?? '';
    const gitdir = path.join(root, name);
    const env = req.headers['git-protocol']
      ? { GIT_PROTOCOL: String(req.headers['git-protocol']) }
      : {};
    const args = [
      '--stateless-rpc',
      ...(isInfo ? ['--advertise-refs'] : []),
      gitdir,
    ];
    res.setHeader(
      'content-type',
      `application/x-${service}-${isInfo ? 'advertisement' : 'result'}`,
    );
    if (isInfo) {
      const line = `# service=${service}\n`;
      res.write(
        (4 + line.length).toString(16).padStart(4, '0') + line + '0000',
      );
    }
    const ps = spawn(service, args, { env });
    req.pipe(ps.stdin);
    ps.stdout.pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    urlFor: (name) => `http://127.0.0.1:${port}/${name}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
    setDown: (d) => {
      down = d;
      if (d) server.closeAllConnections();
    },
    setAuth: (a) => {
      auth = a;
    },
    setHook: (h) => {
      hook = h;
    },
    pushes: () => pushes,
  };
}
