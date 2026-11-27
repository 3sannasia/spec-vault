import fs from 'node:fs';
import git from 'isomorphic-git';
import http from 'isomorphic-git/http/node';

export class GithubAuthError extends Error {}
export class GithubNetworkError extends Error {}
/** GitHub has commits this Mac lacks (non-fast-forward): fetch, rebuild and push again. */
export class PushRejectedError extends Error {}
/** GitHub declined the update itself (branch protection, a pre-receive hook): retrying won't help. */
export class ProtectedBranchError extends Error {}

/** The remote has branches (or tags) but no `main`: not an empty repo, and not a library. */
export class NoMainBranchError extends Error {}

const NOT_FAST_FORWARD = /fetch first|non-fast-forward|not-fast-forward/i;
const DECLINED = /declined|protected/i;

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function scrub(message: string, token: string): string {
  return token ? message.split(token).join('***') : message;
}

/** Turn an isomorphic-git / node error into one of ours. The token never reaches a message. */
function translate(err: unknown, token: string): Error {
  const e = err as {
    code?: string;
    message?: string;
    data?: { statusCode?: number; prettyDetails?: string };
    cause?: { code?: string };
  };
  const message = scrub(String(e?.message ?? err), token);
  const status = e?.data?.statusCode;
  if (status === 401 || status === 403 || e?.code === 'UserCanceledError') {
    return new GithubAuthError(
      `GitHub refused the token (HTTP ${status ?? 401})`,
    );
  }
  if (e?.code === 'GitPushError') {
    // The server answered, but refused the ref update.
    const detail = `${message} ${scrub(String(e.data?.prettyDetails ?? ''), token)}`;
    if (NOT_FAST_FORWARD.test(detail))
      return new PushRejectedError(
        'GitHub has commits this Mac does not have yet',
      );
    if (DECLINED.test(detail))
      return new ProtectedBranchError('GitHub declined the push');
    return new Error(message);
  }
  if (e?.code === 'PushRejectedError' || NOT_FAST_FORWARD.test(message)) {
    return new PushRejectedError(
      'GitHub has commits this Mac does not have yet',
    );
  }
  const code = e?.code ?? e?.cause?.code;
  if (
    (code && NETWORK_CODES.has(code)) ||
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|socket hang up/i.test(
      message,
    )
  ) {
    return new GithubNetworkError(message);
  }
  return new Error(message);
}

function auth(token: string) {
  return () => ({ username: 'x-access-token', password: token });
}

/**
 * Fetch `main` into refs/remotes/origin/main; its oid, or null when the remote is empty. A remote
 * with other branches or tags but no `main` raises NoMainBranchError.
 */
export async function fetchRemote(
  dir: string,
  url: string,
  token: string,
): Promise<string | null> {
  try {
    const info = await git.getRemoteInfo({ http, url, onAuth: auth(token) });
    if (!info.refs?.heads?.main) {
      const others =
        Object.keys(info.refs?.heads ?? {}).length +
        Object.keys(info.refs?.tags ?? {}).length;
      if (others > 0)
        throw new NoMainBranchError('The repo has branches but no main branch');
      return null;
    }
    // fetch maps remote branches through this refspec; the url itself is passed on every call
    await git.setConfig({
      fs,
      dir,
      path: 'remote.origin.fetch',
      value: '+refs/heads/*:refs/remotes/origin/*',
    });
    await git.fetch({
      fs,
      http,
      dir,
      url,
      remote: 'origin',
      ref: 'main',
      remoteRef: 'main',
      singleBranch: true,
      tags: false,
      onAuth: auth(token),
    });
    return await git.resolveRef({ fs, dir, ref: 'refs/remotes/origin/main' });
  } catch (err) {
    if (err instanceof NoMainBranchError) throw err;
    throw translate(err, token);
  }
}

/**
 * Push `main`. Never forced: a remote with commits we lack raises PushRejectedError; a declined
 * update (branch protection) raises ProtectedBranchError.
 */
export async function pushRemote(
  dir: string,
  url: string,
  token: string,
): Promise<void> {
  try {
    const result = await git.push({
      fs,
      http,
      dir,
      url,
      remote: 'origin',
      ref: 'main',
      remoteRef: 'main',
      onAuth: auth(token),
    });
    if (result.ok === false) {
      const detail = scrub(result.error ?? '', token);
      if (NOT_FAST_FORWARD.test(detail))
        throw new PushRejectedError(
          'GitHub has commits this Mac does not have yet',
        );
      if (DECLINED.test(detail))
        throw new ProtectedBranchError('GitHub declined the push');
      throw new Error(`Push failed: ${detail}`);
    }
  } catch (err) {
    if (err instanceof PushRejectedError || err instanceof ProtectedBranchError)
      throw err;
    throw translate(err, token);
  }
}

function isManaged(filepath: string, managed: Set<string>): boolean {
  if (managed.has(filepath)) return true;
  for (const entry of managed)
    if (filepath.startsWith(`${entry}/`)) return true;
  return false;
}

/** Files changed by one commit relative to its first parent (all files for a root commit). */
async function changedIn(
  dir: string,
  oid: string,
  parent: string | undefined,
): Promise<string[]> {
  const trees = parent
    ? [git.TREE({ ref: parent }), git.TREE({ ref: oid })]
    : [git.TREE({ ref: oid })];
  const out: string[] = [];
  await git.walk({
    fs,
    dir,
    trees,
    map: async (filepath, entries) => {
      if (filepath === '.') return undefined;
      const a = parent ? entries[0] : null;
      const b = parent ? entries[1] : entries[0];
      const [aType, bType] = await Promise.all([a?.type(), b?.type()]);
      const [aOid, bOid] = await Promise.all([a?.oid(), b?.oid()]);
      if (aOid === bOid) return null; // identical (or both absent): nothing below differs
      if (aType === 'blob' || bType === 'blob') out.push(filepath);
      return undefined; // recurse into trees
    },
  });
  return out;
}

/**
 * Managed library paths changed by the commits after `fromOid` up to `toOid`. A path is managed when
 * it is in `managed` or below a managed folder entry. Sorted.
 */
export async function outsideTouched(
  dir: string,
  fromOid: string | null,
  toOid: string,
  managed: Set<string>,
): Promise<string[]> {
  const commits = await git.log({ fs, dir, ref: toOid });
  const touched = new Set<string>();
  for (const { oid, commit } of commits) {
    if (oid === fromOid) break;
    for (const p of await changedIn(dir, oid, commit.parent[0])) {
      if (isManaged(p, managed)) touched.add(p);
    }
  }
  return [...touched].sort();
}
