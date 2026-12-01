import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import git from 'isomorphic-git';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adopt,
  checkRepo,
  REFUSAL_COPY,
} from '../../src/main/github/connector';
import type { RepoInfo } from '../../src/main/github/account';
import { fetchRemote, pushRemote } from '../../src/main/github/remote';
import {
  Library,
  LIBRARY_MARKER,
  type LibraryMarker,
} from '../../src/main/library/library';
import { Settings } from '../../src/main/settings';
import { startGitServer, type GitServer } from '../helpers/gitServer';
import { makeTmpDir, writeAt } from '../helpers/tmp';

const TOKEN = 'ghp_tok';
const AUTHOR = { name: 'T', email: 't@localhost' };
let root: string;
let server: GitServer;
let n = 0;

beforeAll(async () => {
  root = await makeTmpDir();
  server = await startGitServer(root);
});
afterAll(() => server.close());

async function remote(
  files: Record<string, string> | null,
  extraCommits = 0,
): Promise<RepoInfo> {
  const name = `r${n++}.git`;
  await git.init({
    fs,
    dir: path.join(root, name),
    bare: true,
    defaultBranch: 'main',
  });
  if (files) {
    const dir = await makeTmpDir();
    await git.init({ fs, dir, defaultBranch: 'main' });
    for (let i = 0; i <= extraCommits; i++) {
      for (const [rel, c] of Object.entries(files)) {
        await writeAt(dir, rel, c + '\n'.repeat(i));
        await git.add({ fs, dir, filepath: rel });
      }
      await git.commit({ fs, dir, message: `c${i}`, author: AUTHOR });
    }
    await pushRemote(dir, server.urlFor(name), TOKEN);
  }
  return {
    fullName: `me/${name}`,
    private: true,
    cloneUrl: server.urlFor(name),
    htmlUrl: `https://github.com/me/${name}`,
  };
}

const marker = (macId: string): string =>
  JSON.stringify({
    version: 1,
    macId,
    macName: 'Old Mac',
    paths: { a: 'x/a.md', b: 'x/b.md' },
    projectNames: {},
  });

async function deps() {
  const dir = await makeTmpDir();
  const library = await Library.open(path.join(dir, 'lib'), {
    userRootPath: '/u',
  });
  const settings = await Settings.load(path.join(dir, 'settings.json'));
  return { library, settings, token: TOKEN, auth: 'token' as const };
}

describe('connector', () => {
  it('empty private repo is accepted', async () => {
    const d = await deps();
    expect(await checkRepo(await remote(null), d)).toEqual({ kind: 'empty' });
  });

  it('[CONN-10] public repo is refused', async () => {
    const d = await deps();
    const repo = { ...(await remote(null)), private: false };
    expect(await checkRepo(repo, d)).toEqual({
      kind: 'refused',
      reason: 'public',
    });
  });

  it('[CONN-09] repo with foreign files is refused', async () => {
    const d = await deps();
    expect(await checkRepo(await remote({ 'README.md': 'hi' }), d)).toEqual({
      kind: 'refused',
      reason: 'not-a-library',
    });
  });

  it('[CONN-09][CONN-10] refusal copy is exact', () => {
    expect(REFUSAL_COPY.public).toBe(
      'This repo is public. Spec Vault only backs up to private repos. Make it private on GitHub or choose another repo.',
    );
    expect(REFUSAL_COPY['not-a-library']).toBe(
      "This repo already has files that Spec Vault didn't create. Choose an empty private repo.",
    );
  });

  it('[CONN-06] own marker resumes and keeps lastPushedVaultOid', async () => {
    const d = await deps();
    const repo = await remote({ [LIBRARY_MARKER]: marker(d.settings.macId) });
    await d.settings.setGithub({
      repo: repo.fullName,
      cloneUrl: repo.cloneUrl,
      htmlUrl: repo.htmlUrl,
      auth: 'token',
      lastPushedVaultOid: 'vault1',
      lastPushedRemoteOid: null,
      lastPushAt: 'T1',
    });
    const check = await checkRepo(repo, d);
    expect(check).toEqual({ kind: 'resume' });
    await adopt(repo, check, d);
    const g = d.settings.github!;
    expect(g.lastPushedVaultOid).toBe('vault1');
    expect(g.lastPushAt).toBe('T1');
    expect(g.lastPushedRemoteOid).toBe(await d.library.head());
  });

  it('resume keeps the saved remote oid when the remote head descends from it', async () => {
    const d = await deps();
    const repo = await remote(
      { [LIBRARY_MARKER]: marker(d.settings.macId) },
      1,
    );
    const probe = await makeTmpDir();
    await git.init({ fs, dir: probe, defaultBranch: 'main' });
    const head = (await fetchRemote(probe, repo.cloneUrl, TOKEN))!;
    const older = (await git.log({ fs, dir: probe, ref: head }))[1].oid;
    await d.settings.setGithub({
      repo: repo.fullName,
      cloneUrl: repo.cloneUrl,
      htmlUrl: repo.htmlUrl,
      auth: 'token',
      lastPushedVaultOid: 'vault1',
      lastPushedRemoteOid: older,
      lastPushAt: 'T1',
    });
    const check = await checkRepo(repo, d);
    await adopt(repo, check, d);
    expect(d.settings.github!.lastPushedRemoteOid).toBe(older);
    expect(await d.library.head()).toBe(head);
  });

  it('resume uses the remote head when the saved remote oid is not in its history', async () => {
    const d = await deps();
    const repo = await remote({ [LIBRARY_MARKER]: marker(d.settings.macId) });
    await d.settings.setGithub({
      repo: repo.fullName,
      cloneUrl: repo.cloneUrl,
      htmlUrl: repo.htmlUrl,
      auth: 'token',
      lastPushedVaultOid: 'vault1',
      lastPushedRemoteOid: 'a'.repeat(40),
      lastPushAt: 'T1',
    });
    const check = await checkRepo(repo, d);
    await adopt(repo, check, d);
    expect(d.settings.github!.lastPushedRemoteOid).toBe(await d.library.head());
  });

  it('[CONN-12] resume of a different repo than the saved one starts fresh bookmarks', async () => {
    const d = await deps();
    const repo = await remote({ [LIBRARY_MARKER]: marker(d.settings.macId) });
    await d.settings.setGithub({
      repo: 'me/other.git',
      cloneUrl: 'x',
      htmlUrl: 'y',
      auth: 'app',
      lastPushedVaultOid: 'vault1',
      lastPushedRemoteOid: 'r1',
      lastPushAt: 'T1',
    });
    const check = await checkRepo(repo, d);
    expect(check).toEqual({ kind: 'resume' });
    await adopt(repo, check, d);
    const g = d.settings.github!;
    expect(g.repo).toBe(repo.fullName);
    expect(g.auth).toBe('token');
    expect(g.lastPushedVaultOid).toBeNull();
    expect(g.lastPushAt).toBeNull();
    expect(g.lastPushedRemoteOid).toBe(await d.library.head());
  });

  it("[CONN-07] another Mac's marker offers takeover with counts", async () => {
    const d = await deps();
    const repo = await remote({ [LIBRARY_MARKER]: marker('other-mac') }, 2);
    const check = await checkRepo(repo, d);
    expect(check).toMatchObject({
      kind: 'takeover',
      macName: 'Old Mac',
      specCount: 2,
      versionCount: 3,
    });
    // lastPushAt is the fetched head commit's committer time
    const head = await git.readCommit({
      fs,
      dir: d.library.directory,
      oid: (await d.library.head())!,
    });
    expect(check.kind === 'takeover' && check.lastPushAt).toBe(
      new Date(head.commit.committer.timestamp * 1000).toISOString(),
    );
  });

  it('takeover writes the given Mac name into the marker', async () => {
    const d = { ...(await deps()), macName: 'Studio Mac' };
    const repo = await remote({ [LIBRARY_MARKER]: marker('other-mac') });
    await adopt(repo, await checkRepo(repo, d), d);
    expect(((await d.library.readMarker()) as LibraryMarker).macName).toBe(
      'Studio Mac',
    );
  });

  it('[CONN-09] a non-empty repo without a main branch is refused, not treated as empty', async () => {
    const d = await deps();
    const name = `r${n++}.git`;
    await git.init({
      fs,
      dir: path.join(root, name),
      bare: true,
      defaultBranch: 'main',
    });
    const src = await makeTmpDir();
    await git.init({ fs, dir: src, defaultBranch: 'master' });
    await writeAt(src, 'a.md', 'a');
    await git.add({ fs, dir: src, filepath: 'a.md' });
    await git.commit({ fs, dir: src, message: 'c', author: AUTHOR });
    await git.push({
      fs,
      http: (await import('isomorphic-git/http/node')).default,
      dir: src,
      url: server.urlFor(name),
      ref: 'master',
      remoteRef: 'master',
    });
    const repo = {
      fullName: `me/${name}`,
      private: true,
      cloneUrl: server.urlFor(name),
      htmlUrl: `https://github.com/me/${name}`,
    };
    expect(await checkRepo(repo, d)).toEqual({
      kind: 'refused',
      reason: 'not-a-library',
    });
  });

  it('[CONN-09] a repo holding a submodule link is refused and nothing is checked out', async () => {
    const d = await deps();
    const name = `r${n++}.git`;
    await git.init({
      fs,
      dir: path.join(root, name),
      bare: true,
      defaultBranch: 'main',
    });
    const src = await makeTmpDir();
    await git.init({ fs, dir: src, defaultBranch: 'main' });
    const blob = await git.writeBlob({
      fs,
      dir: src,
      blob: new TextEncoder().encode(marker('other-mac')),
    });
    const tree = await git.writeTree({
      fs,
      dir: src,
      tree: [
        { mode: '100644', path: LIBRARY_MARKER, oid: blob, type: 'blob' },
        { mode: '160000', path: 'devin', oid: 'a'.repeat(40), type: 'commit' },
      ],
    });
    const when = { ...AUTHOR, timestamp: 1_700_000_000, timezoneOffset: 0 };
    const oid = await git.writeCommit({
      fs,
      dir: src,
      commit: {
        message: 'c\n',
        tree,
        parent: [],
        author: when,
        committer: when,
      },
    });
    await git.writeRef({
      fs,
      dir: src,
      ref: 'refs/heads/main',
      value: oid,
      force: true,
    });
    await pushRemote(src, server.urlFor(name), TOKEN);
    const repo = {
      fullName: `me/${name}`,
      private: true,
      cloneUrl: server.urlFor(name),
      htmlUrl: `https://github.com/me/${name}`,
    };
    expect(await checkRepo(repo, d)).toEqual({
      kind: 'refused',
      reason: 'not-a-library',
    });
    expect(fs.readdirSync(d.library.directory)).toEqual(['.git']);
  });

  it('[CONN-09] a repo holding a symlink is refused and nothing is checked out', async () => {
    const d = await deps();
    const name = `r${n++}.git`;
    await git.init({
      fs,
      dir: path.join(root, name),
      bare: true,
      defaultBranch: 'main',
    });
    const src = await makeTmpDir();
    await git.init({ fs, dir: src, defaultBranch: 'main' });
    await writeAt(src, LIBRARY_MARKER, marker('other-mac'));
    await git.add({ fs, dir: src, filepath: LIBRARY_MARKER });
    fs.symlinkSync(os.homedir(), path.join(src, 'devin'));
    await git.add({ fs, dir: src, filepath: 'devin' });
    await git.commit({ fs, dir: src, message: 'c', author: AUTHOR });
    await pushRemote(src, server.urlFor(name), TOKEN);
    const repo = {
      fullName: `me/${name}`,
      private: true,
      cloneUrl: server.urlFor(name),
      htmlUrl: `https://github.com/me/${name}`,
    };
    expect(await checkRepo(repo, d)).toEqual({
      kind: 'refused',
      reason: 'not-a-library',
    });
    expect(fs.readdirSync(d.library.directory)).toEqual(['.git']);
  });

  it('[CONN-07] takeover rewrites the marker and clears lastPushedVaultOid', async () => {
    const d = await deps();
    const repo = await remote({ [LIBRARY_MARKER]: marker('other-mac') });
    const check = await checkRepo(repo, d);
    await adopt(repo, check, d);
    const g = d.settings.github!;
    expect(g.repo).toBe(repo.fullName);
    expect(g.lastPushedVaultOid).toBeNull();
    expect(g.lastPushAt).toBeNull();
    const m = (await d.library.readMarker()) as LibraryMarker;
    expect(m.macId).toBe(d.settings.macId);
    expect(m.macName).toBe(os.hostname());
    expect(Object.keys(m.paths)).toEqual(['a', 'b']);
    // the rewritten marker is pushed: the remote now shows this Mac's marker
    const fresh = await makeTmpDir();
    await git.init({ fs, dir: fresh, defaultBranch: 'main' });
    const lib2 = await Library.open(fresh, { userRootPath: '/u' });
    const remoteHead = await fetchRemote(fresh, repo.cloneUrl, TOKEN);
    expect(remoteHead).not.toBeNull();
    await lib2.resetTo(remoteHead);
    const rm = (await lib2.readMarker()) as LibraryMarker;
    expect(rm.macId).toBe(d.settings.macId);
    expect(rm.macName).toBe(os.hostname());
    expect(g.lastPushedRemoteOid).toBe(remoteHead);
    expect(g.lastPushedRemoteOid).toBe(await d.library.head());
  });

  it('a failed takeover push leaves settings.github unset', async () => {
    const d = await deps();
    const dir = await makeTmpDir();
    const own = await startGitServer(dir);
    const name = 'x.git';
    await git.init({
      fs,
      dir: path.join(dir, name),
      bare: true,
      defaultBranch: 'main',
    });
    const src = await makeTmpDir();
    await git.init({ fs, dir: src, defaultBranch: 'main' });
    await writeAt(src, LIBRARY_MARKER, marker('other-mac'));
    await git.add({ fs, dir: src, filepath: LIBRARY_MARKER });
    await git.commit({ fs, dir: src, message: 'c', author: AUTHOR });
    await pushRemote(src, own.urlFor(name), TOKEN);
    const repo: RepoInfo = {
      fullName: 'me/x',
      private: true,
      cloneUrl: own.urlFor(name),
      htmlUrl: 'https://github.com/me/x',
    };
    const check = await checkRepo(repo, d);
    expect(check.kind).toBe('takeover');
    await own.close();
    await expect(adopt(repo, check, d)).rejects.toThrow();
    expect(d.settings.github).toBeNull();
  });

  it('empty adopt saves settings with null oids; refused never saves', async () => {
    const d = await deps();
    const repo = await remote(null);
    await adopt(repo, { kind: 'refused', reason: 'public' }, d);
    expect(d.settings.github).toBeNull();
    await adopt(repo, { kind: 'empty' }, d);
    expect(d.settings.github).toMatchObject({
      repo: repo.fullName,
      auth: 'token',
      lastPushedVaultOid: null,
      lastPushedRemoteOid: null,
      lastPushAt: null,
    });
  });

  it('connecting a new repo or taking one over forgets one-spec backups; resuming the same repo keeps them', async () => {
    const d = await deps();
    const saved = (repo: RepoInfo) =>
      d.settings.setGithub({
        repo: repo.fullName,
        cloneUrl: repo.cloneUrl,
        htmlUrl: repo.htmlUrl,
        auth: 'token',
        lastPushedVaultOid: null,
        lastPushedRemoteOid: null,
        lastPushAt: null,
      });
    const own = await remote({ [LIBRARY_MARKER]: marker(d.settings.macId) });
    await saved(own);
    await d.settings.setAhead('a', 'o1');
    await adopt(own, await checkRepo(own, d), d);
    expect(d.settings.aheadSpecs).toEqual({ a: 'o1' });

    const empty = await remote(null);
    await adopt(empty, await checkRepo(empty, d), d);
    expect(d.settings.aheadSpecs).toEqual({});

    await saved(own);
    await d.settings.setAhead('a', 'o1');
    const other = await remote({ [LIBRARY_MARKER]: marker(d.settings.macId) });
    await adopt(other, await checkRepo(other, d), d);
    expect(d.settings.aheadSpecs).toEqual({});

    await d.settings.setAhead('a', 'o1');
    const theirs = await remote({ [LIBRARY_MARKER]: marker('other-mac') });
    await adopt(theirs, await checkRepo(theirs, d), d);
    expect(d.settings.aheadSpecs).toEqual({});
  });
});
