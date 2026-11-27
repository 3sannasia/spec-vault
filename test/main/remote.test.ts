import fs from 'node:fs';
import path from 'node:path';
import git from 'isomorphic-git';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fetchRemote,
  GithubAuthError,
  GithubNetworkError,
  outsideTouched,
  ProtectedBranchError,
  pushRemote,
  PushRejectedError,
} from '../../src/main/github/remote';
import { startGitServer, type GitServer } from '../helpers/gitServer';
import { makeTmpDir, writeAt } from '../helpers/tmp';

const TOKEN = 'ghp_secretTOKEN123';
const AUTHOR = { name: 'T', email: 't@localhost' };

let root: string;
let server: GitServer;
let authServer: GitServer;
let n = 0;

async function bare(name: string): Promise<string> {
  const dir = path.join(root, name);
  await git.init({ fs, dir, bare: true, defaultBranch: 'main' });
  return dir;
}

async function newLib(): Promise<string> {
  const dir = await makeTmpDir();
  await git.init({ fs, dir, defaultBranch: 'main' });
  return dir;
}

async function commitFiles(
  dir: string,
  files: Record<string, string>,
  message = 'c',
): Promise<string> {
  for (const [rel, content] of Object.entries(files)) {
    await writeAt(dir, rel, content);
    await git.add({ fs, dir, filepath: rel });
  }
  return git.commit({ fs, dir, message, author: AUTHOR });
}

beforeAll(async () => {
  root = await makeTmpDir();
  server = await startGitServer(root);
  authServer = await startGitServer(root, {
    user: 'x-access-token',
    pass: TOKEN,
  });
});

afterAll(async () => {
  await server.close();
  await authServer.close();
});

describe('remote transport', () => {
  it('fetch empty remote returns null', async () => {
    const name = `empty${n++}.git`;
    await bare(name);
    const dir = await newLib();
    expect(await fetchRemote(dir, server.urlFor(name), TOKEN)).toBeNull();
  });

  it('push then fetch returns the pushed oid', async () => {
    const name = `push${n++}.git`;
    await bare(name);
    const dir = await newLib();
    const oid = await commitFiles(dir, { 'a.md': 'one' });
    await pushRemote(dir, server.urlFor(name), TOKEN);
    expect(await fetchRemote(dir, server.urlFor(name), TOKEN)).toBe(oid);
    expect(
      await git.resolveRef({ fs, dir, ref: 'refs/remotes/origin/main' }),
    ).toBe(oid);
  });

  it('[BATCH-11] push never forces: a diverged remote raises PushRejectedError', async () => {
    const name = `div${n++}.git`;
    await bare(name);
    const url = server.urlFor(name);
    const other = await newLib();
    await commitFiles(other, { 'a.md': 'other' });
    await pushRemote(other, url, TOKEN);
    const dir = await newLib();
    await commitFiles(dir, { 'b.md': 'mine' });
    await expect(pushRemote(dir, url, TOKEN)).rejects.toBeInstanceOf(
      PushRejectedError,
    );
  });

  it('a declined push (branch protection hook) raises ProtectedBranchError', async () => {
    const name = `prot${n++}.git`;
    const b = await bare(name);
    fs.mkdirSync(path.join(b, 'hooks'), { recursive: true });
    fs.writeFileSync(
      path.join(b, 'hooks', 'pre-receive'),
      '#!/bin/sh\necho "GH006: Protected branch update failed" >&2\nexit 1\n',
      {
        mode: 0o755,
      },
    );
    const dir = await newLib();
    await commitFiles(dir, { 'a.md': 'one' });
    const err = await pushRemote(dir, server.urlFor(name), TOKEN).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ProtectedBranchError);
    expect(err).not.toBeInstanceOf(PushRejectedError);
  });

  it('[SAFE-01] bad credentials raise GithubAuthError without the token in the message', async () => {
    const name = `auth${n++}.git`;
    await bare(name);
    const dir = await newLib();
    await commitFiles(dir, { 'a.md': 'one' });
    const bad = 'ghp_wrongTOKEN999';
    for (const op of [
      () => fetchRemote(dir, authServer.urlFor(name), bad),
      () => pushRemote(dir, authServer.urlFor(name), bad),
    ]) {
      const err = await op().then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(GithubAuthError);
      expect((err as Error).message).not.toContain(bad);
      expect((err as Error).message).not.toContain(TOKEN);
    }
    // the right token works against the same server
    await pushRemote(dir, authServer.urlFor(name), TOKEN);
  });

  it('server down raises GithubNetworkError', async () => {
    const dead = await startGitServer(root);
    const url = dead.urlFor('whatever.git');
    await dead.close();
    const dir = await newLib();
    await commitFiles(dir, { 'a.md': 'one' });
    await expect(fetchRemote(dir, url, TOKEN)).rejects.toBeInstanceOf(
      GithubNetworkError,
    );
    await expect(pushRemote(dir, url, TOKEN)).rejects.toBeInstanceOf(
      GithubNetworkError,
    );
  });

  it('outsideTouched ignores unmanaged files and commits up to fromOid', async () => {
    const dir = await newLib();
    const c0 = await commitFiles(dir, {
      'claude-code/x.md': '0',
      'other/y.md': '0',
    });
    await commitFiles(dir, {
      'claude-code/x.md': '1',
      'notes.txt': '1',
      'claude-code/skills/s/SKILL.md': '1',
    });
    const c2 = await commitFiles(dir, {
      'other/y.md': '2',
      'claude-code/skills/s/ref/z.md': '2',
      'claude-code/new.md': '2',
    });
    const c3 = await commitFiles(dir, { 'claude-code/late.md': '3' });
    const managed = new Set([
      'claude-code/x.md',
      'claude-code/new.md',
      'claude-code/late.md',
      'claude-code/skills/s',
    ]);
    expect(await outsideTouched(dir, c0, c2, managed)).toEqual(
      [
        'claude-code/new.md',
        'claude-code/skills/s/SKILL.md',
        'claude-code/skills/s/ref/z.md',
        'claude-code/x.md',
      ].sort(),
    );
    expect(await outsideTouched(dir, c2, c3, managed)).toEqual([
      'claude-code/late.md',
    ]);
    expect(await outsideTouched(dir, c3, c3, managed)).toEqual([]);
    // null fromOid: every commit up to toOid counts, including the first
    expect(await outsideTouched(dir, null, c0, managed)).toEqual([
      'claude-code/x.md',
    ]);
  });
});
