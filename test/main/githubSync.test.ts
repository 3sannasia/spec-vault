import fs from 'node:fs';
import path from 'node:path';
import git from 'isomorphic-git';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { RepoInfo } from '../../src/main/github/account';
import { GithubSync, type RepoApi } from '../../src/main/github/githubSync';
import { fetchRemote, pushRemote } from '../../src/main/github/remote';
import { TokenStore } from '../../src/main/github/tokenStore';
import {
  Library,
  LIBRARY_MARKER,
  type LibraryMarker,
} from '../../src/main/library/library';
import { Settings } from '../../src/main/settings';
import { Vault, type VaultChange } from '../../src/main/vault/vault';
import type { FoundSpec, GithubState } from '../../src/shared/types';
import { startGitServer, type GitServer } from '../helpers/gitServer';
import { makeTmpDir, writeAt } from '../helpers/tmp';

const USER = '/Users/me';
const GOOD = 'ghp_goodTOKEN123';
const AUTHOR = { name: 'Someone', email: 'someone@example.com' };
const T0 = new Date('2026-11-25T10:00:00.000Z');

let root: string;
let server: GitServer;
let n = 0;
let validToken = GOOD;

beforeAll(async () => {
  root = await makeTmpDir();
  server = await startGitServer(root, { user: 'x-access-token', pass: GOOD });
});
afterAll(() => server.close());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: T0 });
  validToken = GOOD;
  server.setAuth({ user: 'x-access-token', pass: GOOD });
  server.setDown(false);
  server.setHook(null);
});
afterEach(() => {
  vi.useRealTimers();
  server.setHook(null);
  server.setDown(false);
});

function found(name: string, over: Partial<FoundSpec> = {}): FoundSpec {
  const p = `${USER}/.claude/commands/${name}.md`;
  return {
    id: `${name}`.padEnd(16, '0'),
    sourcePath: p,
    resolvedPath: p,
    rootPath: USER,
    tool: 'Claude Code',
    type: 'workflow',
    format: 'markdown',
    name,
    hooksOnly: false,
    alsoUsedBy: [],
    libraryRel: `commands/${name}.md`,
    skill: false,
    ...over,
  };
}
const A = found('alpha');
const B = found('beta');
const fileOf = (s: FoundSpec) => `claude-code/commands/${s.name}.md`;

async function setup(opts: { private?: boolean } = {}) {
  const dir = await makeTmpDir();
  const name = `lib${n++}`;
  await git.init({
    fs,
    dir: path.join(root, `${name}.git`),
    bare: true,
    defaultBranch: 'main',
  });
  const vault = await Vault.open(path.join(dir, 'vault'));
  const settings = await Settings.load(path.join(dir, 'settings.json'));
  const library = await Library.open(path.join(dir, 'library'), {
    userRootPath: USER,
  });
  const tokens = new TokenStore(path.join(dir, 'token.bin'), {
    encrypt: async (s) => Buffer.from(s),
    decrypt: async (b) => b.toString(),
  });
  const repo = { private: opts.private ?? true, installed: true, name };
  const info = (): RepoInfo => ({
    fullName: `me/${repo.name}`,
    private: repo.private,
    cloneUrl: server.urlFor(`${repo.name}.git`),
    htmlUrl: `https://github.com/me/${repo.name}`,
  });
  const api = (token: string): RepoApi => ({
    getRepo: async () => {
      if (token !== validToken)
        throw Object.assign(new Error('Bad credentials'), { status: 401 });
      return info();
    },
    listReachableRepos: async () => [info()],
    hasInstallation: async () => repo.installed,
    parseRepoUrl: (u: string) =>
      u.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, ''),
  });
  const sync = new GithubSync({
    vault,
    settings,
    library,
    tokens,
    api,
    deviceSignIn: async (onCode) => {
      onCode({
        userCode: 'ABCD-1234',
        verificationUri: 'https://github.com/login/device',
      });
      return GOOD;
    },
    macName: 'This Mac',
  });
  const states: GithubState[] = [];
  sync.on('state', (s: GithubState) => states.push(s));
  let clock = 0;
  const save = async (s: FoundSpec, content: string) => {
    clock++;
    await vault.save({
      spec: s,
      content,
      at: new Date(T0.getTime() - 100_000 + clock * 1000),
    });
  };
  const connect = async () => {
    await sync.start();
    await sync.useToken(GOOD, `https://github.com/me/${name}`);
    await sync.settled();
  };
  return {
    dir,
    name,
    vault,
    settings,
    library,
    tokens,
    sync,
    repo,
    info,
    states,
    save,
    connect,
  };
}

type Env = Awaited<ReturnType<typeof setup>>;

/** Empties the repo on GitHub (as deleting and recreating it would). */
async function emptyRepo(env: Env) {
  const bare = path.join(root, `${env.repo.name}.git`);
  await fs.promises.rm(bare, { recursive: true, force: true });
  await git.init({ fs, dir: bare, bare: true, defaultBranch: 'main' });
}

/** Points env at a new, empty repo and connects to it. */
async function connectNewRepo(env: Env) {
  await env.sync.disconnect();
  env.repo.name = `lib${n++}`;
  await git.init({
    fs,
    dir: path.join(root, `${env.repo.name}.git`),
    bare: true,
    defaultBranch: 'main',
  });
  await env.sync.useToken(GOOD, `https://github.com/me/${env.repo.name}`);
  await env.sync.settled();
}

const specCommits = (r: Awaited<ReturnType<typeof remote>>, id: string) =>
  r.log
    .filter((c) => c.commit.message.includes(`spec: ${id}`))
    .map((c) => c.commit.message.split('\n')[0]);

/** The remote's commits (newest first) as seen by a fresh clone. */
async function remote(env: Env) {
  const dir = await makeTmpDir();
  await git.init({ fs, dir, defaultBranch: 'main' });
  const head = await fetchRemote(dir, env.info().cloneUrl, GOOD);
  const log = head ? await git.log({ fs, dir, ref: head }) : [];
  const files = async (oid = head) =>
    oid ? git.listFiles({ fs, dir, ref: oid }) : [];
  const read = async (p: string, oid = head) =>
    new TextDecoder().decode(
      (await git.readBlob({ fs, dir, oid: oid!, filepath: p })).blob,
    );
  return {
    dir,
    head,
    log,
    files,
    read,
    messages: log.map((c) => c.commit.message.split('\n')[0]),
  };
}

/** Commits an outside change to the remote (as someone editing on github.com would). */
async function outsideCommit(
  env: Env,
  files: Record<string, string>,
  message = 'Edit on GitHub',
) {
  const dir = await makeTmpDir();
  await git.init({ fs, dir, defaultBranch: 'main' });
  const head = await fetchRemote(dir, env.info().cloneUrl, GOOD);
  if (head) {
    await git.writeRef({
      fs,
      dir,
      ref: 'refs/heads/main',
      value: head,
      force: true,
    });
    await git.checkout({ fs, dir, ref: 'main', force: true });
  }
  for (const [rel, c] of Object.entries(files)) {
    await writeAt(dir, rel, c);
    await git.add({ fs, dir, filepath: rel });
  }
  const oid = await git.commit({ fs, dir, message, author: AUTHOR });
  await pushRemote(dir, env.info().cloneUrl, GOOD);
  return oid;
}

const touchesSpec = (r: Awaited<ReturnType<typeof remote>>, id: string) =>
  r.log.some((c) => c.commit.message.includes(`spec: ${id}`));

describe('GithubSync', () => {
  it('[BATCH-01] first change starts a 60s batch and pushes once', async () => {
    const env = await setup();
    await env.connect();
    expect(env.sync.state()).toMatchObject({
      kind: 'idle',
      repo: `me/${env.name}`,
    });
    const pushesBefore = server.pushes();
    const before = (await remote(env)).log.length;

    await env.save(A, 'a1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    const pushAt = new Date(T0.getTime() + 60_000).toISOString();
    expect(env.sync.state()).toEqual({
      kind: 'waiting',
      repo: `me/${env.name}`,
      pushAt,
      count: 1,
      locked: 0,
      lastPushAt: T0.toISOString(),
    });

    await vi.advanceTimersByTimeAsync(10_000);
    await env.save(B, 'b1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'waiting',
      pushAt,
      count: 2,
    });

    await vi.advanceTimersByTimeAsync(49_000);
    await env.sync.settled();
    expect(server.pushes()).toBe(pushesBefore);

    await vi.advanceTimersByTimeAsync(1_000);
    await env.sync.settled();
    expect(server.pushes()).toBe(pushesBefore + 1);
    const r = await remote(env);
    expect(r.messages.slice(0, r.log.length - before)).toEqual([
      'Update library index',
      'Added beta (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    expect(env.sync.state()).toEqual({
      kind: 'idle',
      repo: `me/${env.name}`,
      lastPushAt: pushAt,
    });
    expect(env.settings.github?.lastPushedVaultOid).toBe(
      await env.vault.headOid(),
    );
    expect(env.settings.github?.lastPushedRemoteOid).toBe(r.head);
    const meta = (await env.vault.listSpecs()).find((s) => s.id === A.id)!;
    expect(env.sync.githubUrlFor(meta)).toBe(
      `https://github.com/me/${env.name}/blob/main/${fileOf(A)}`,
    );
  });

  it('[CONN-02] first connect pushes full history', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.save(A, 'a2');
    await env.connect();
    const r = await remote(env);
    expect(r.messages).toEqual([
      'Update library index',
      'Updated alpha (Claude Code)',
      'Added beta (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(await r.read(fileOf(A), r.log[3].oid)).toBe('a1');
    expect(env.states.some((s) => s.kind === 'uploading')).toBe(true);
    expect(env.sync.state().kind).toBe('idle');
    expect(await env.tokens.load()).toBe(GOOD);
  });

  it('[LOCK-12] locking a pushed spec then editing pushes nothing for it', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    const before = (await remote(env)).log.length;
    await env.sync.setLocked(A.id, true);
    await env.save(A, 'secret 2');
    await env.save(A, 'secret 3');
    await env.save(B, 'b2');
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(await r.read(fileOf(B))).toBe('b2');
    const added = r.log.slice(0, r.log.length - before);
    expect(added.length).toBeGreaterThan(0);
    for (const c of added) {
      expect(c.commit.message).not.toContain(`spec: ${A.id}`);
      expect(await r.files(c.oid)).toContain(fileOf(A));
      expect(await r.read(fileOf(A), c.oid)).toBe('a1');
    }
    // nothing waits for a locked spec that GitHub already has
    expect(env.sync.state().kind).toBe('idle');
    const metas = await env.vault.listSpecs();
    expect(env.sync.syncStatusFor(metas).get(A.id)).toBe('local');
    expect(env.sync.githubUrlFor(metas.find((m) => m.id === A.id)!)).toBeNull();
  });

  it("[LOCK-12] edits on GitHub to a locked spec's file are kept and do not pause", async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    await env.sync.setLocked(A.id, true);
    const outside = await outsideCommit(env, {
      [fileOf(A)]: 'edited on github',
    });
    await env.save(B, 'b2');
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    let r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('edited on github');
    expect(await r.read(fileOf(B))).toBe('b2');

    await env.sync.setLocked(A.id, false);
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(
      await git.isDescendent({
        fs,
        dir: r.dir,
        oid: r.head!,
        ancestor: outside,
        depth: -1,
      }),
    ).toBe(true);

    // an edit made while locked, then unlocked before any push: the Mac's version goes on top
    await env.sync.setLocked(A.id, true);
    await env.save(A, 'a2');
    const outside2 = await outsideCommit(env, { [fileOf(A)]: 'edited again' });
    await env.sync.setLocked(A.id, false);
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(
      await git.isDescendent({
        fs,
        dir: r.dir,
        oid: r.head!,
        ancestor: outside2,
        depth: -1,
      }),
    ).toBe(true);
  });

  it('[LOCK-15] unlock after three locked edits pushes one commit with the latest version', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    const before = (await remote(env)).log.length;
    await env.sync.setLocked(A.id, true);
    for (const v of ['a2', 'a3', 'a4']) {
      await env.save(A, v);
      env.sync.notifyVaultChanged();
      await env.sync.pushNow();
    }
    expect((await remote(env)).log.length).toBe(before);
    await env.sync.setLocked(A.id, false);
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'pending',
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await env.sync.settled();
    const r = await remote(env);
    expect(r.log.length).toBe(before + 1);
    expect(await r.read(fileOf(A))).toBe('a4');
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'ok',
    );
  });

  it('[LOCK-15] a spec locked while it waits offline, then unlocked, reaches GitHub as one commit with the latest version', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    const before = (await remote(env)).log.length;
    server.setDown(true);
    await env.save(A, 'a2');
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('error');
    await env.sync.setLocked(A.id, true);
    await env.save(A, 'a3');
    await env.save(A, 'a4');
    await env.sync.setLocked(A.id, false);
    server.setDown(false);
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(r.log.length).toBe(before + 1);
    expect(await r.read(fileOf(A))).toBe('a4');
  });

  it("[DEL-05] an edit on GitHub to a deleted spec's file is kept and does not pause", async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    await env.save(A, 'a2'); // waiting when it is deleted: never pushed
    await env.vault.deleteSpec(A.id, new Date(T0.getTime() - 1000));
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await outsideCommit(env, { [fileOf(A)]: 'edited on github' });
    await env.save(B, 'b2');
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    let r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('edited on github');
    expect(await r.read(fileOf(B))).toBe('b2');
    expect(r.log[0].commit.message).not.toContain(`spec: ${A.id}`);
    expect(await r.read('README.md')).not.toContain('alpha');
    expect(
      JSON.parse(await r.read(LIBRARY_MARKER)).paths[A.id],
    ).toBeUndefined();

    await outsideCommit(env, { [fileOf(A)]: 'edited again' });
    await env.save(B, 'b3');
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('edited again');
    expect(await r.read(fileOf(B))).toBe('b3');
  });

  it('[LOCK-08][BATCH-05] lock while offline drops waiting versions', async () => {
    const env = await setup();
    await env.save(B, 'b1');
    await env.connect();
    server.setDown(true);
    await env.save(A, 'secret 1');
    await env.save(A, 'secret 2');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await vi.advanceTimersByTimeAsync(60_000);
    await env.sync.settled();
    const retryAt = new Date(Date.now() + 30_000).toISOString();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message: "Can't reach GitHub. Retrying in 30s.",
      signInAgain: false,
      retryAt,
    });
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'error',
    );

    await env.sync.setLocked(A.id, true);
    server.setDown(false);
    await vi.advanceTimersByTimeAsync(30_000);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(touchesSpec(r, A.id)).toBe(false);
    for (const c of r.log)
      expect(await r.files(c.oid)).not.toContain(fileOf(A));
    expect(env.settings.github?.lastPushedVaultOid).toBe(
      await env.vault.headOid(),
    );
  });

  it('[BATCH-05] network failures retry on the 30s, 60s, 300s schedule', async () => {
    const env = await setup();
    await env.connect();
    server.setDown(true);
    await env.save(A, 'a1');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message: "Can't reach GitHub. Retrying in 30s.",
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message: "Can't reach GitHub. Retrying in 60s.",
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message: "Can't reach GitHub. Retrying in 300s.",
    });
    server.setDown(false);
    await vi.advanceTimersByTimeAsync(300_000);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    expect(touchesSpec(await remote(env), A.id)).toBe(true);
  });

  it('[LOCK-07] unlock adds the current version to the next batch', async () => {
    const env = await setup();
    await env.settings.setLocked(A.id, true);
    await env.save(A, 'a1');
    await env.save(A, 'a2');
    await env.save(B, 'b1');
    await env.connect();
    let r = await remote(env);
    expect(touchesSpec(r, A.id)).toBe(false);
    expect(await r.files()).not.toContain(fileOf(A));

    await env.sync.setLocked(A.id, false);
    expect(env.sync.state()).toMatchObject({ kind: 'waiting', count: 1 });
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'pending',
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await env.sync.settled();
    r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'ok',
    );
  });

  it('[BATCH-07] rejected push refetches and retries', async () => {
    const env = await setup();
    await env.save(B, 'b1');
    await env.connect();
    let outside = '';
    server.setHook(async ({ service, advertise }) => {
      if (service !== 'git-receive-pack' || !advertise) return;
      server.setHook(null);
      outside = await outsideCommit(env, { 'NOTES.md': 'my notes\n' });
    });
    await env.save(A, 'a1');
    await env.sync.pushNow();
    expect(outside).not.toBe('');
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(await r.read('NOTES.md')).toBe('my notes\n');
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(
      await git.isDescendent({
        fs,
        dir: r.dir,
        oid: r.head!,
        ancestor: outside,
        depth: -1,
      }),
    ).toBe(true);
  });

  it('[BATCH-07] a second rejection stops with the branch protection message and no retry', async () => {
    const env = await setup();
    await env.connect();
    let busy = false;
    server.setHook(async ({ service, advertise }) => {
      if (service !== 'git-receive-pack' || !advertise || busy) return;
      busy = true;
      await outsideCommit(env, { [`n${Date.now()}-${Math.random()}.md`]: 'x' });
      busy = false;
    });
    await env.save(A, 'a1');
    await env.sync.pushNow();
    server.setHook(null);
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message:
        "GitHub refused the push. Check the repo's branch protection settings.",
      signInAgain: false,
      retryAt: null,
    });
    const pushes = server.pushes();
    await vi.advanceTimersByTimeAsync(600_000);
    await env.sync.settled();
    expect(server.pushes()).toBe(pushes);
  });

  it('[BATCH-07] a push declined by a branch protection hook stops with the protection message and no retry', async () => {
    const env = await setup();
    await env.connect();
    const hook = path.join(root, `${env.name}.git`, 'hooks', 'pre-receive');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(
      hook,
      '#!/bin/sh\necho "GH006: Protected branch update failed" >&2\nexit 1\n',
      { mode: 0o755 },
    );
    try {
      await env.save(A, 'a1');
      const before = server.pushes();
      await env.sync.pushNow();
      expect(server.pushes()).toBe(before + 1); // declined once, not retried as a rejection
      expect(env.sync.state()).toMatchObject({
        kind: 'error',
        message:
          "GitHub refused the push. Check the repo's branch protection settings.",
        signInAgain: false,
        retryAt: null,
      });
      await vi.advanceTimersByTimeAsync(600_000);
      await env.sync.settled();
      expect(server.pushes()).toBe(before + 1);
    } finally {
      fs.rmSync(hook, { force: true });
    }
  });

  it('[BATCH-11] edit on GitHub to a managed file pauses with conflict info', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await outsideCommit(env, { [fileOf(A)]: 'edited on github' });
    await env.save(A, 'a2');
    await env.sync.pushNow();
    expect(env.sync.state()).toEqual({
      kind: 'paused',
      repo: `me/${env.name}`,
      reason: 'conflict',
      message:
        "alpha was edited on GitHub. Use your Mac's version to keep syncing.",
      conflict: {
        path: fileOf(A),
        specId: A.id,
        specName: 'alpha',
        githubText: 'edited on github',
        macText: 'a2',
      },
      lastPushAt: T0.toISOString(),
    });
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'error',
    );
    expect(await (await remote(env)).read(fileOf(A))).toBe('edited on github');
  });

  it('[BATCH-11] useMacVersion adds a commit on top and resumes', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    const outside = await outsideCommit(env, {
      [fileOf(A)]: 'edited on github',
    });
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'conflict',
    });
    await env.sync.useMacVersion();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(
      await git.isDescendent({
        fs,
        dir: r.dir,
        oid: r.head!,
        ancestor: outside,
        depth: -1,
      }),
    ).toBe(true);
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'ok',
    );
  });

  it('[BATCH-04] repo made public pauses', async () => {
    const env = await setup();
    await env.connect();
    env.repo.private = false;
    const pushes = server.pushes();
    await env.save(A, 'a1');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'public',
      message:
        'Your library repo is now public, so syncing is paused. Make it private again on GitHub, or connect another repo.',
      conflict: null,
    });
    expect(server.pushes()).toBe(pushes);
    env.repo.private = true;
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    expect(touchesSpec(await remote(env), A.id)).toBe(true);
  });

  it('[BATCH-09] a symlink added on GitHub pauses as unsafe and nothing is written outside the library', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    const toolFolder = await makeTmpDir(); // stands in for ~/.claude
    // An outside commit with a link where the claude-code folder could go.
    const dir = await makeTmpDir();
    await git.init({ fs, dir, defaultBranch: 'main' });
    const head = await fetchRemote(dir, env.info().cloneUrl, GOOD);
    await git.writeRef({
      fs,
      dir,
      ref: 'refs/heads/main',
      value: head!,
      force: true,
    });
    await git.checkout({ fs, dir, ref: 'main', force: true });
    fs.symlinkSync(toolFolder, path.join(dir, 'devin'));
    await git.add({ fs, dir, filepath: 'devin' });
    await git.commit({ fs, dir, message: 'Add link', author: AUTHOR });
    await pushRemote(dir, env.info().cloneUrl, GOOD);

    await env.save(A, 'a2');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'unsafe',
      message:
        "Your library repo on GitHub contains a link Spec Vault can't safely use (devin). Remove it on GitHub to keep syncing.",
      conflict: null,
    });
    expect(fs.readdirSync(toolFolder)).toEqual([]);
    expect(fs.existsSync(path.join(env.library.directory, 'devin'))).toBe(
      false,
    );
    const r = await remote(env);
    expect(r.messages[0]).toBe('Add link'); // nothing pushed on top
  });

  it("[CONN-08] another Mac's marker pauses taken-over", async () => {
    const env = await setup();
    await env.connect();
    const r0 = await remote(env);
    const m = JSON.parse(await r0.read(LIBRARY_MARKER)) as LibraryMarker;
    await outsideCommit(env, {
      [LIBRARY_MARKER]: JSON.stringify({
        ...m,
        macId: 'other-mac',
        macName: 'Other Mac',
      }),
    });
    const pushes = server.pushes();
    await env.save(A, 'a1');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'taken-over',
      message:
        'Another Mac is now backing up to this library, so this Mac has stopped pushing.',
    });
    expect(server.pushes()).toBe(pushes);
  });

  it('[BATCH-06] auth failure keeps waiting versions', async () => {
    const env = await setup();
    await env.connect();
    validToken = 'ghp_newTOKEN456';
    server.setAuth({ user: 'x-access-token', pass: validToken });
    await env.save(A, 'a1');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message: 'Sign in to GitHub again to keep backing up.',
      signInAgain: true,
      retryAt: null,
    });
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'error',
    );
    await vi.advanceTimersByTimeAsync(600_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      signInAgain: true,
    });

    await env.sync.useToken(validToken, `me/${env.name}`);
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    server.setAuth({ user: 'x-access-token', pass: GOOD });
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(await env.tokens.load()).toBe(validToken);
  });

  it('an edit on GitHub made while signed out pauses with a conflict after useToken', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    validToken = 'ghp_newTOKEN456';
    await env.save(A, 'a2');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      signInAgain: true,
    });
    await outsideCommit(env, { [fileOf(A)]: 'edited on github' });
    server.setAuth({ user: 'x-access-token', pass: validToken });
    await env.sync.useToken(validToken, `me/${env.name}`);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'conflict',
      conflict: {
        path: fileOf(A),
        githubText: 'edited on github',
        macText: 'a2',
      },
    });
    server.setAuth({ user: 'x-access-token', pass: GOOD });
    expect(await (await remote(env)).read(fileOf(A))).toBe('edited on github');
  });

  it('an edit on GitHub made while disconnected pauses with a conflict on reconnect', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await env.sync.disconnect();
    await outsideCommit(env, { [fileOf(A)]: 'edited on github' });
    await env.sync.useToken(GOOD, `me/${env.name}`);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'conflict',
      conflict: { path: fileOf(A) },
    });
    expect(await (await remote(env)).read(fileOf(A))).toBe('edited on github');
  });

  it('[CONN-06][CONN-12] reconnecting with no outside edits resumes and pushes normally', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await env.sync.disconnect();
    await env.save(A, 'a2');
    await env.sync.useToken(GOOD, `me/${env.name}`);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(r.messages.filter((m) => m.startsWith('Added alpha'))).toHaveLength(
      1,
    );
  });

  it('[CONN-07] takeover replays this Mac history on top', async () => {
    const env = await setup();
    // Another Mac's library, already on GitHub.
    const otherDir = path.join(await makeTmpDir(), 'lib');
    const other = await Library.open(otherDir, { userRootPath: USER });
    const C = found('gamma');
    const cMeta = {
      ...C,
      sourceRemoved: false,
      updatedAt: T0.toISOString(),
      contentHash: 'c',
      files: [],
      skipped: [],
    };
    const change: VaultChange = {
      oid: 'x',
      at: T0.toISOString(),
      meta: cMeta,
      content: 'c1',
      files: {},
    };
    const marker: LibraryMarker = {
      version: 1,
      macId: 'other-mac',
      macName: 'Other Mac',
      paths: {},
      projectNames: {},
    };
    await other.apply(change, marker);
    await other.reconcile([change], new Set(), marker, T0);
    await pushRemote(otherDir, env.info().cloneUrl, GOOD);
    const otherHead = await other.head();

    await env.save(A, 'a1');
    await env.save(A, 'a2');
    await env.sync.start();
    await env.sync.useToken(GOOD, `me/${env.name}`);
    expect(env.sync.state()).toEqual({
      kind: 'confirm-takeover',
      repo: `me/${env.name}`,
      macName: 'Other Mac',
      lastPushAt: T0.toISOString(), // the other Mac's last commit
      specCount: 1,
      versionCount: 2,
    });
    await env.sync.confirmTakeover();
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(
      await git.isDescendent({
        fs,
        dir: r.dir,
        oid: r.head!,
        ancestor: otherHead!,
        depth: -1,
      }),
    ).toBe(true);
    expect(r.messages.slice(0, 4)).toEqual([
      'Update library index',
      'Updated alpha (Claude Code)',
      'Added alpha (Claude Code)',
      'Continue library on This Mac', // the macName GithubSync was given
    ]);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(await r.read('claude-code/commands/gamma.md')).toBe('c1');
    expect(
      (JSON.parse(await r.read(LIBRARY_MARKER)) as LibraryMarker).macId,
    ).toBe(env.settings.macId);
  });

  it('[SET-02] disconnect stops pushes and forgets the token', async () => {
    const env = await setup();
    await env.save(B, 'b1');
    await env.connect();
    const libHead = await env.library.head();
    await env.sync.disconnect();
    expect(env.sync.state()).toEqual({
      kind: 'disconnected',
      deviceSignIn: expect.any(Boolean),
    });
    expect(await env.tokens.load()).toBeNull();
    const pushes = server.pushes();
    await env.save(A, 'a1');
    const vaultHead = await env.vault.headOid();
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await vi.advanceTimersByTimeAsync(600_000);
    await env.sync.settled();
    await env.sync.pushNow();
    expect(server.pushes()).toBe(pushes);
    expect(await env.library.head()).toBe(libHead);
    expect(await env.vault.headOid()).toBe(vaultHead);
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'none',
    );
  });

  it('statuses: local, pending, error, ok, none across states', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    const specs = () => env.vault.listSpecs();
    const status = async () =>
      Object.fromEntries(env.sync.syncStatusFor(await specs()));
    await env.sync.start();
    expect(await status()).toEqual({ [A.id]: 'none', [B.id]: 'none' });
    await env.sync.useToken(GOOD, `me/${env.name}`);
    await env.sync.settled();
    expect(await status()).toEqual({ [A.id]: 'ok', [B.id]: 'ok' });
    await env.sync.setLocked(B.id, true);
    await env.save(A, 'a2');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    expect(await status()).toEqual({ [A.id]: 'pending', [B.id]: 'local' });
    server.setDown(true);
    await env.sync.pushNow();
    expect(await status()).toEqual({ [A.id]: 'error', [B.id]: 'local' });
    server.setDown(false);
    await env.sync.pushNow();
    expect(await status()).toEqual({ [A.id]: 'ok', [B.id]: 'local' });
    await env.sync.disconnect();
    expect(await status()).toEqual({ [A.id]: 'none', [B.id]: 'local' });
  });

  it('[LOCK-05] a spec locked while disconnected shows local and stays out of the first upload', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.sync.start();
    let statusEvents = 0;
    env.sync.on('statuses', () => statusEvents++);
    await env.sync.setLocked(B.id, true);
    expect(statusEvents).toBeGreaterThan(0);
    expect(
      Object.fromEntries(env.sync.syncStatusFor(await env.vault.listSpecs())),
    ).toEqual({
      [A.id]: 'none',
      [B.id]: 'local',
    });
    await env.sync.useToken(GOOD, `me/${env.name}`);
    await env.sync.settled();
    const r = await remote(env);
    expect(await r.files()).toContain(fileOf(A));
    expect(await r.files()).not.toContain(fileOf(B));
    expect(
      r.log.some(
        (c) =>
          c.commit.message.includes(B.id) || c.commit.message.includes('beta'),
      ),
    ).toBe(false);
  });

  it('[BATCH-08] a failed refresh shows an error and schedules the batch after the retry', async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    vi.spyOn(env.vault, 'listSpecs').mockRejectedValueOnce(
      new Error('vault busy'),
    );
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message:
        "Spec Vault couldn't check what needs backing up. Retrying in 30s.",
      signInAgain: false,
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({ kind: 'waiting', count: 1 });
  });

  it('[CONN-01][CONN-04][CONN-10] device sign-in walks through choosing a repo', async () => {
    const env = await setup();
    await env.sync.start();
    expect(env.sync.state().kind).toBe('disconnected');
    await env.sync.beginDeviceSignIn();
    expect(
      env.states.some(
        (s) => s.kind === 'signing-in' && s.userCode === 'ABCD-1234',
      ),
    ).toBe(true);
    expect(env.sync.state()).toEqual({
      kind: 'choose-repo',
      repos: [{ fullName: `me/${env.name}`, private: true }],
      error: null,
    });
    env.repo.private = false;
    await env.sync.chooseRepo(`me/${env.name}`);
    expect(env.sync.state()).toMatchObject({
      kind: 'choose-repo',
      error:
        'This repo is public. Spec Vault only backs up to private repos. Make it private on GitHub or choose another repo.',
    });
    env.repo.private = true;
    await env.sync.chooseRepo(`me/${env.name}`);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    expect(env.settings.github?.auth).toBe('app');
    await env.sync.cancelConnect();
    expect(env.sync.state().kind).toBe('idle');
  });

  it('[LOCK-15] a restart between unlock and the push still sends one commit with the latest version', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    const before = (await remote(env)).log.length;
    server.setDown(true);
    await env.save(A, 'a2');
    await env.sync.pushNow();
    await env.sync.setLocked(A.id, true);
    await env.save(A, 'a3');
    await env.save(A, 'a4');
    await env.sync.setLocked(A.id, false);
    await env.sync.stop();
    server.setDown(false);
    const again = new GithubSync({
      vault: env.vault,
      settings: env.settings,
      library: env.library,
      tokens: env.tokens,
      api: () => ({
        getRepo: async () => env.info(),
        listReachableRepos: async () => [],
        hasInstallation: async () => true,
        parseRepoUrl: (u: string) => u,
      }),
    });
    await again.start();
    await again.settled();
    expect(again.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'pending',
    );
    await again.pushNow();
    expect(again.state().kind).toBe('idle');
    const r = await remote(env);
    expect(r.log.length).toBe(before + 1);
    expect(await r.read(fileOf(A))).toBe('a4');
    expect(env.settings.unlockedSpecs).toEqual([]);
    again.stop();
  });

  it('[LOCK-15] after a restart, an unlocked spec GitHub already has is pending, not ok', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await env.sync.setLocked(A.id, true);
    await env.save(A, 'a2');
    await env.save(B, 'b1');
    await env.sync.pushNow(); // the locked edit is past the pushed base now
    expect(await (await remote(env)).read(fileOf(A))).toBe('a1');
    await env.sync.setLocked(A.id, false);
    env.sync.stop();
    const again = new GithubSync({
      vault: env.vault,
      settings: env.settings,
      library: env.library,
      tokens: env.tokens,
      api: () => ({
        getRepo: async () => env.info(),
        listReachableRepos: async () => [],
        hasInstallation: async () => true,
        parseRepoUrl: (u: string) => u,
      }),
    });
    await again.start();
    await again.settled();
    expect(again.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'pending',
    );
    expect(again.state()).toMatchObject({ kind: 'waiting', count: 1 });
    await vi.advanceTimersByTimeAsync(60_000);
    await again.settled();
    expect(await (await remote(env)).read(fileOf(A))).toBe('a2');
    expect(again.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'ok',
    );
    again.stop();
  });

  it('a failed lock save restores whether the spec counts as unlocked', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await env.sync.setLocked(A.id, true);
    await env.sync.setLocked(A.id, false);
    expect(env.settings.unlockedSpecs).toEqual([A.id]);
    const spy = vi
      .spyOn(env.settings, 'setLocked')
      .mockRejectedValueOnce(new Error('disk full'));
    await expect(env.sync.setLocked(A.id, true)).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(env.settings.unlockedSpecs).toEqual([A.id]);
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'pending',
    );
  });

  it('a restart picks up versions recorded while closed', async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    const again = new GithubSync({
      vault: env.vault,
      settings: env.settings,
      library: env.library,
      tokens: env.tokens,
      api: () => ({
        getRepo: async () => env.info(),
        listReachableRepos: async () => [],
        hasInstallation: async () => true,
        parseRepoUrl: (u: string) => u,
      }),
    });
    await env.sync.disconnect();
    await env.tokens.save(GOOD);
    await again.start();
    await again.settled();
    expect(again.state()).toMatchObject({ kind: 'waiting', count: 1 });
    await vi.advanceTimersByTimeAsync(60_000);
    await again.settled();
    expect(touchesSpec(await remote(env), A.id)).toBe(true);
  });
});

describe('GithubSync scenarios', () => {
  /** Pushes a commit to the remote built from the given tree entries on top of its head. */
  async function outsideTree(
    env: Env,
    edit: (
      entries: Awaited<ReturnType<typeof git.readTree>>['tree'],
    ) => typeof entries,
    message: string,
  ) {
    const dir = await makeTmpDir();
    await git.init({ fs, dir, defaultBranch: 'main' });
    const head = (await fetchRemote(dir, env.info().cloneUrl, GOOD))!;
    const { tree } = await git.readTree({ fs, dir, oid: head });
    const newTree = await git.writeTree({ fs, dir, tree: edit(tree) });
    const when = {
      ...AUTHOR,
      timestamp: Math.floor(Date.now() / 1000),
      timezoneOffset: 0,
    };
    const oid = await git.writeCommit({
      fs,
      dir,
      commit: {
        message: `${message}\n`,
        tree: newTree,
        parent: [head],
        author: when,
        committer: when,
      },
    });
    await git.writeRef({
      fs,
      dir,
      ref: 'refs/heads/main',
      value: oid,
      force: true,
    });
    await pushRemote(dir, env.info().cloneUrl, GOOD);
    return oid;
  }

  it('[CONN-03] without the App installed, it waits on the install page and continues once access is given', async () => {
    const env = await setup();
    env.repo.installed = false;
    await env.sync.start();
    await env.sync.beginDeviceSignIn();
    expect(env.sync.state()).toEqual({
      kind: 'needs-install',
      installUrl: expect.stringContaining('github.com/apps/'),
    });
    await env.sync.installDone();
    expect(env.sync.state().kind).toBe('needs-install');
    env.repo.installed = true;
    await env.sync.installDone();
    expect(env.sync.state()).toEqual({
      kind: 'choose-repo',
      repos: [{ fullName: `me/${env.name}`, private: true }],
      error: null,
    });
  });

  it("[CONN-05] an empty private repo becomes this Mac's library with a marker holding this Mac's ID", async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    const m = JSON.parse(await r.read(LIBRARY_MARKER)) as LibraryMarker;
    expect(m.macId).toBe(env.settings.macId);
    expect(m.macName).toBe('This Mac');
    expect(env.settings.github?.repo).toBe(`me/${env.name}`);
  });

  it('[CONN-11] the first push holds one commit per version in date order and none for a locked spec', async () => {
    const env = await setup();
    const C = found('gamma');
    await env.settings.setLocked(C.id, true);
    await env.save(A, 'a1');
    await env.save(C, 'c1');
    await env.save(B, 'b1');
    await env.save(A, 'a2');
    await env.save(C, 'c2');
    await env.save(B, 'b2');
    await env.connect();
    const r = await remote(env);
    expect(r.messages).toEqual([
      'Update library index',
      'Updated beta (Claude Code)',
      'Updated alpha (Claude Code)',
      'Added beta (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    const times = r.log
      .slice(1)
      .map((c) => c.commit.author.timestamp)
      .reverse();
    expect(times).toEqual([...times].sort((x, y) => x - y));
    expect(new Set(times).size).toBe(4);
    expect(touchesSpec(r, C.id)).toBe(false);
    for (const c of r.log)
      expect(await r.files(c.oid)).not.toContain(fileOf(C));
  });

  it('[BATCH-03] back up now pushes a waiting batch at once', async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('waiting');
    const pushes = server.pushes();
    await env.sync.pushNow();
    expect(server.pushes()).toBe(pushes + 1);
    expect(env.sync.state().kind).toBe('idle');
    expect(await (await remote(env)).read(fileOf(A))).toBe('a1');
  });

  it('[BATCH-04] a repo made public is checked again every 5 minutes and syncing resumes once it is private', async () => {
    const env = await setup();
    await env.connect();
    env.repo.private = false;
    const pushes = server.pushes();
    await env.save(A, 'a1');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'public',
    });
    await vi.advanceTimersByTimeAsync(300_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'public',
    });
    expect(server.pushes()).toBe(pushes);
    env.repo.private = true;
    await vi.advanceTimersByTimeAsync(299_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'public',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    expect(server.pushes()).toBe(pushes + 1);
    expect(touchesSpec(await remote(env), A.id)).toBe(true);
  });

  it('[BATCH-05] a GitHub request that hangs gives up after 60 seconds and is retried', async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    let release = () => {};
    const hung = new Promise<void>((r) => (release = r));
    server.setHook(({ service }) =>
      service === 'git-upload-pack' ? hung : undefined,
    );
    const p = env.sync.pushNow();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(env.sync.state().kind).toBe('pushing');
    await vi.advanceTimersByTimeAsync(1_000);
    await p;
    expect(env.sync.state()).toMatchObject({
      kind: 'error',
      message: "Can't reach GitHub. Retrying in 30s.",
    });
    server.setHook(null);
    release();
    await vi.advanceTimersByTimeAsync(30_000);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    expect(touchesSpec(await remote(env), A.id)).toBe(true);
  });

  it("[BATCH-08] while what is waiting can't be read, it retries on the 30 s, 1 min, 5 min schedule and never shows backed up", async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    vi.spyOn(env.vault, 'listSpecs')
      .mockRejectedValueOnce(new Error('vault busy'))
      .mockRejectedValueOnce(new Error('vault busy'))
      .mockRejectedValueOnce(new Error('vault busy'))
      .mockRejectedValueOnce(new Error('vault busy'));
    const seen: GithubState[] = [];
    env.sync.on('state', (s: GithubState) => seen.push(s));
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await vi.advanceTimersByTimeAsync(0);
    const msg = () => (env.sync.state() as { message?: string }).message;
    expect(msg()).toBe(
      "Spec Vault couldn't check what needs backing up. Retrying in 30s.",
    );
    await vi.advanceTimersByTimeAsync(30_000);
    await env.sync.settled();
    expect(msg()).toBe(
      "Spec Vault couldn't check what needs backing up. Retrying in 60s.",
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await env.sync.settled();
    expect(msg()).toBe(
      "Spec Vault couldn't check what needs backing up. Retrying in 300s.",
    );
    await vi.advanceTimersByTimeAsync(300_000);
    await env.sync.settled();
    expect(msg()).toBe(
      "Spec Vault couldn't check what needs backing up. Retrying in 300s.",
    );
    expect(seen.some((s) => s.kind === 'idle')).toBe(false);
    await vi.advanceTimersByTimeAsync(300_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({ kind: 'waiting', count: 1 });
  });

  it('[BATCH-09] a submodule link on GitHub pauses syncing, is looked at again every 5 minutes, and syncing resumes once it is removed', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await outsideTree(
      env,
      (t) => [
        ...t,
        { mode: '160000', path: 'linked', oid: 'b'.repeat(40), type: 'commit' },
      ],
      'Add submodule',
    );
    await env.save(A, 'a2');
    await env.sync.pushNow();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'unsafe',
      message:
        "Your library repo on GitHub contains a link Spec Vault can't safely use (linked). Remove it on GitHub to keep syncing.",
    });
    expect(fs.existsSync(path.join(env.library.directory, 'linked'))).toBe(
      false,
    );
    await vi.advanceTimersByTimeAsync(300_000);
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({
      kind: 'paused',
      reason: 'unsafe',
    });
    await outsideTree(
      env,
      (t) => t.filter((e) => e.path !== 'linked'),
      'Remove submodule',
    );
    await vi.advanceTimersByTimeAsync(300_000);
    await env.sync.settled();
    expect(env.sync.state().kind).toBe('idle');
    expect(await (await remote(env)).read(fileOf(A))).toBe('a2');
  });

  it('[BATCH-10] a file added on GitHub that Spec Vault does not manage is kept and the push builds on it', async () => {
    const env = await setup();
    await env.save(B, 'b1');
    await env.connect();
    const outside = await outsideCommit(
      env,
      { 'NOTES.md': 'mine\n' },
      'Add notes',
    );
    await env.save(A, 'a1');
    const pushes = server.pushes();
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    expect(server.pushes()).toBe(pushes + 1);
    const r = await remote(env);
    expect(await r.read('NOTES.md')).toBe('mine\n');
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(
      await git.isDescendent({
        fs,
        dir: r.dir,
        oid: r.head!,
        ancestor: outside,
        depth: -1,
      }),
    ).toBe(true);
  });

  it('[LOCK-05] locking a spec in a waiting batch takes it out of the batch and it never reaches GitHub', async () => {
    const env = await setup();
    await env.save(B, 'b1');
    await env.connect();
    await env.save(A, 'secret');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    expect(env.sync.state()).toMatchObject({ kind: 'waiting', count: 1 });
    await env.sync.setLocked(A.id, true);
    expect(env.sync.state().kind).toBe('idle');
    expect(env.sync.syncStatusFor(await env.vault.listSpecs()).get(A.id)).toBe(
      'local',
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await env.sync.settled();
    await env.sync.pushNow();
    const r = await remote(env);
    expect(touchesSpec(r, A.id)).toBe(false);
    for (const c of r.log)
      expect(await r.files(c.oid)).not.toContain(fileOf(A));
  });

  it('[SET-02] disconnecting keeps the vault, the library and the record of what was pushed', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    const record = structuredClone(env.settings.github);
    const libHead = await env.library.head();
    const libFiles = fs.readdirSync(env.library.directory).sort();
    const versions = await env.vault.listVersions(A.id);
    await env.sync.disconnect();
    expect(await env.tokens.load()).toBeNull();
    expect(env.settings.github).toEqual(record);
    const reloaded = await Settings.load(path.join(env.dir, 'settings.json'));
    expect(reloaded.github).toEqual(record);
    expect(await env.library.head()).toBe(libHead);
    expect(fs.readdirSync(env.library.directory).sort()).toEqual(libFiles);
    expect(await env.vault.listVersions(A.id)).toEqual(versions);
  });

  it('[SAFE-01] the sign-in token is never written to the vault, the library, settings or logs', async () => {
    const logged: unknown[] = [];
    for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, k).mockImplementation(
        (...a: unknown[]) => void logged.push(...a),
      );
    }
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    await env.save(A, 'a2');
    server.setDown(true);
    await env.sync.pushNow(); // a network failure
    server.setDown(false);
    validToken = 'ghp_otherTOKEN789';
    await env.sync.pushNow(); // an auth failure
    validToken = GOOD;
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? walk(p) : [p];
      });
    const files = walk(env.dir).filter(
      (p) => p !== path.join(env.dir, 'token.bin'),
    );
    expect(files.some((p) => p.startsWith(env.library.directory))).toBe(true);
    for (const p of files)
      expect(fs.readFileSync(p).includes(GOOD), p).toBe(false);
    expect(JSON.stringify(env.states)).not.toContain(GOOD);
    expect(
      logged
        .map((x) =>
          x instanceof Error ? `${x.message} ${x.stack}` : String(x),
        )
        .join('\n'),
    ).not.toContain(GOOD);
  });

  it('[LIB-01] pushed specs sit at readable paths, with a README index and the marker', async () => {
    const env = await setup();
    const specs: [FoundSpec, string, Record<string, string>?][] = [
      [found('review'), '---\ndescription: Reviews a PR\n---\n'],
      [
        found('release-notes', {
          sourcePath: `${USER}/.claude/skills/release-notes/SKILL.md`,
          libraryRel: 'skills/release-notes/SKILL.md',
          skill: true,
        }),
        '---\ndescription: Writes notes\n---\n',
        { 'scripts/run.sh': 'echo\n' },
      ],
      [
        found('Hooks (~)', {
          id: 'hooks00000000000',
          type: 'hooks',
          format: 'json',
          hooksOnly: true,
          sourcePath: `${USER}/.claude/settings.json`,
          libraryRel: 'hooks.json',
        }),
        '{\n  "hooks": {}\n}\n',
      ],
      [
        found('dev', {
          tool: 'Codex',
          type: 'subagent',
          format: 'toml',
          sourcePath: `${USER}/.codex/agents/dev.toml`,
          libraryRel: 'agents/dev.toml',
        }),
        'name = "dev"\n',
      ],
      [
        found('style', {
          tool: 'Cursor',
          type: 'instruction',
          sourcePath: `${USER}/.cursor/rules/style.mdc`,
          libraryRel: 'rules/style.mdc',
        }),
        '---\ndescription: House style\n---\n',
      ],
      [
        found('triage', {
          tool: 'Devin',
          sourcePath: `${USER}/.devin/rules/triage.md`,
          libraryRel: 'rules/triage.md',
          type: 'instruction',
        }),
        'triage\n',
      ],
      [
        found('CLAUDE.md (my-app)', {
          id: 'proj000000000000',
          type: 'instruction',
          rootPath: '/work/my-app',
          sourcePath: '/work/my-app/CLAUDE.md',
          libraryRel: 'CLAUDE.md',
        }),
        '# app\n',
      ],
    ];
    let t = 0;
    for (const [s, content, files] of specs) {
      await env.vault.save({
        spec: s,
        content,
        files,
        at: new Date(T0.getTime() - 50_000 + ++t * 1000),
      });
    }
    await env.connect();
    const r = await remote(env);
    expect((await r.files()).sort()).toEqual([
      LIBRARY_MARKER,
      'README.md',
      'claude-code/commands/review.md',
      'claude-code/hooks.json',
      'claude-code/skills/release-notes/SKILL.md',
      'claude-code/skills/release-notes/scripts/run.sh',
      'codex/agents/dev.toml',
      'cursor/rules/style.mdc',
      'devin/rules/triage.md',
      'projects/my-app/claude-code/CLAUDE.md',
    ]);
    const readme = await r.read('README.md');
    for (const [s] of specs)
      expect(readme).toContain(`| ${s.name} | ${s.tool} |`);
    expect(readme).toContain(
      '| review | Claude Code | Slash workflows | Reviews a PR |',
    );
    expect(readme).toContain('| style | Cursor | Instructions | House style |');
    expect(readme).toContain('| dev | Codex | Subagents |');
    expect(readme).toContain('| Hooks (~) | Claude Code | Hooks |');
    const m = JSON.parse(await r.read(LIBRARY_MARKER)) as LibraryMarker;
    expect(m.macId).toBe(env.settings.macId);
    expect(Object.keys(m.paths).sort()).toEqual(
      specs.map(([s]) => s.id).sort(),
    );
  });
});

describe('GithubSync one spec and delete', () => {
  const status = async (env: Env) =>
    Object.fromEntries(env.sync.syncStatusFor(await env.vault.listSpecs()));
  const waitBoth = async (env: Env) => {
    await env.connect();
    await env.save(A, 'a1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await vi.advanceTimersByTimeAsync(10_000);
    await env.save(B, 'b1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    const s = env.sync.state();
    expect(s.kind).toBe('waiting');
    return (s as { pushAt: string }).pushAt;
  };

  it("[ONE-01] pushSpec pushes only that spec and the other's timer is unchanged", async () => {
    const env = await setup();
    const pushAt = await waitBoth(env);
    expect(pushAt).toBe(new Date(T0.getTime() + 60_000).toISOString());
    const vaultBase = env.settings.github?.lastPushedVaultOid;
    const pushes = server.pushes();

    await env.sync.pushSpec(A.id);
    expect(server.pushes()).toBe(pushes + 1);
    let r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(touchesSpec(r, A.id)).toBe(true);
    expect(touchesSpec(r, B.id)).toBe(false);
    expect(await r.files()).not.toContain(fileOf(B));
    expect(env.sync.state()).toMatchObject({
      kind: 'waiting',
      pushAt,
      count: 1,
    });
    expect(env.settings.github?.lastPushedVaultOid).toBe(vaultBase);
    expect(env.settings.github?.lastPushedRemoteOid).toBe(r.head);
    expect(await status(env)).toEqual({ [A.id]: 'ok', [B.id]: 'pending' });

    await vi.advanceTimersByTimeAsync(49_999);
    await env.sync.settled();
    expect(server.pushes()).toBe(pushes + 1);
    await vi.advanceTimersByTimeAsync(1);
    await env.sync.settled();
    expect(server.pushes()).toBe(pushes + 2);
    r = await remote(env);
    expect(await r.read(fileOf(B))).toBe('b1');
    expect(
      r.log.filter((c) => c.commit.message.includes(`spec: ${A.id}`)),
    ).toHaveLength(1);
    expect(env.sync.state().kind).toBe('idle');
    expect(env.settings.aheadSpecs).toEqual({});
    expect(env.settings.github?.lastPushedVaultOid).toBe(
      await env.vault.headOid(),
    );
    expect(await status(env)).toEqual({ [A.id]: 'ok', [B.id]: 'ok' });
  });

  it('[ONE-02] pushNow pushes everything waiting', async () => {
    const env = await setup();
    await waitBoth(env);
    const pushes = server.pushes();
    await env.sync.pushNow();
    expect(server.pushes()).toBe(pushes + 1);
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(await r.read(fileOf(B))).toBe('b1');
    expect(env.sync.state().kind).toBe('idle');
  });

  it('[ONE-03] pushSpec during a push runs right after it', async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    const pushes = server.pushes();
    let one: Promise<void> | null = null;
    let headAtFirst: string | null = null;
    server.setHook(async ({ service, advertise }) => {
      if (service !== 'git-receive-pack' || !advertise) return;
      server.setHook(null);
      await env.save(B, 'b1');
      one = env.sync.pushSpec(B.id);
    });
    const all = env.sync.pushNow();
    await all;
    headAtFirst = env.settings.github?.lastPushedVaultOid ?? null;
    expect(one).not.toBeNull();
    await one;
    await env.sync.settled();
    expect(server.pushes()).toBe(pushes + 2);
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(await r.read(fileOf(B))).toBe('b1');
    const addedB = r.log.findIndex((c) =>
      c.commit.message.includes(`spec: ${B.id}`),
    );
    const addedA = r.log.findIndex((c) =>
      c.commit.message.includes(`spec: ${A.id}`),
    );
    expect(addedB).toBeLessThan(addedA);
    // The first push carried A only; B's push left the vault bookmark there.
    expect(await r.files(r.log[addedA].oid)).not.toContain(fileOf(B));
    expect(env.settings.github?.lastPushedVaultOid).toBe(headAtFirst);
    expect(Object.keys(env.settings.aheadSpecs)).toEqual([B.id]);
    expect(env.sync.state().kind).toBe('idle');
    expect(await status(env)).toEqual({ [A.id]: 'ok', [B.id]: 'ok' });
  });

  it("a full push after a one-spec push doesn't push the older version over the newer", async () => {
    const env = await setup();
    await waitBoth(env);
    await env.sync.pushSpec(A.id);
    expect(await status(env)).toEqual({ [A.id]: 'ok', [B.id]: 'pending' });
    await env.save(A, 'a2');
    await env.sync.pushNow();
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(await r.read(fileOf(B))).toBe('b1');
    const aCommits = r.log.filter((c) =>
      c.commit.message.includes(`spec: ${A.id}`),
    );
    expect(aCommits.map((c) => c.commit.message.split('\n')[0])).toEqual([
      'Updated alpha (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    expect(env.settings.aheadSpecs).toEqual({});
    expect(await status(env)).toEqual({ [A.id]: 'ok', [B.id]: 'ok' });
  });

  it('a second one-spec push sends only the newer version, and the full push then sends only the others', async () => {
    const env = await setup();
    await waitBoth(env);
    await env.sync.pushSpec(A.id);
    await env.save(A, 'a2');
    await env.sync.pushSpec(A.id);
    let r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(
      r.log.filter((c) => c.commit.message.includes(`spec: ${A.id}`)),
    ).toHaveLength(2);
    expect(touchesSpec(r, B.id)).toBe(false);
    expect(await status(env)).toEqual({ [A.id]: 'ok', [B.id]: 'pending' });
    await env.sync.pushNow();
    r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(await r.read(fileOf(B))).toBe('b1');
    expect(
      r.log.filter((c) => c.commit.message.includes(`spec: ${A.id}`)),
    ).toHaveLength(2);
    expect(
      r.log.filter((c) => c.commit.message.includes(`spec: ${B.id}`)),
    ).toHaveLength(1);
  });

  it('pushSpec while GitHub fails does what pushNow does: everything waiting goes up', async () => {
    const env = await setup();
    await waitBoth(env);
    server.setDown(true);
    await env.sync.pushSpec(A.id);
    expect(env.sync.state()).toMatchObject({ kind: 'error' });
    expect(await status(env)).toEqual({ [A.id]: 'error', [B.id]: 'error' });
    server.setDown(false);
    await env.sync.pushSpec(A.id);
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(await r.read(fileOf(B))).toBe('b1');
    expect(env.sync.state().kind).toBe('idle');
    expect(env.settings.github?.lastPushedVaultOid).toBe(
      await env.vault.headOid(),
    );
  });

  it('pushSpec does nothing for a locked spec or when not connected', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    const pushes0 = server.pushes();
    await env.sync.pushSpec(A.id); // not connected
    expect(server.pushes()).toBe(pushes0);
    await env.connect();
    await env.save(B, 'b1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await env.sync.setLocked(B.id, true);
    const pushes = server.pushes();
    await env.sync.pushSpec(B.id);
    expect(server.pushes()).toBe(pushes);
    expect(touchesSpec(await remote(env), B.id)).toBe(false);
    expect(env.settings.aheadSpecs).toEqual({});
  });

  it('[DEL-03] deleting a pushed spec makes no library commit and leaves its file on GitHub', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    await env.vault.setSourceRemoved(A.id, true, new Date(T0.getTime() - 1000));
    await env.sync.pushNow();
    const before = await remote(env);
    const marker = JSON.parse(
      await before.read(LIBRARY_MARKER),
    ) as LibraryMarker;
    const p = marker.paths[A.id]!;
    expect(p).toBeDefined();
    const text = await before.read(p);

    await env.vault.deleteSpec(A.id, new Date(T0.getTime() + 1000));
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    const after = await remote(env);
    expect(await after.read(p)).toBe(text);
    const fresh = after.log.slice(0, after.log.length - before.log.length);
    expect(fresh.some((c) => c.commit.message.includes(`spec: ${A.id}`))).toBe(
      false,
    );
  });

  it('[LIB-02] a spec deleted with the x whose original comes back gets a suffixed path and the old file stays as it was', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    expect(await (await remote(env)).read(fileOf(A))).toBe('a1');
    // The original goes away and the user deletes it with the x before a backup moves it.
    await env.vault.setSourceRemoved(A.id, true, new Date(T0.getTime() + 1000));
    await env.vault.deleteSpec(A.id, new Date(T0.getTime() + 2000));
    env.sync.notifyVaultChanged();
    await env.sync.pushNow();
    expect(await (await remote(env)).read(fileOf(A))).toBe('a1');
    // The original comes back.
    await env.vault.save({
      spec: A,
      content: 'a-back',
      at: new Date(T0.getTime() + 3000),
    });
    env.sync.notifyVaultChanged();
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(await r.read(fileOf(A))).toBe('a1');
    expect(await r.read('claude-code/commands/alpha-2.md')).toBe('a-back');
    const marker = JSON.parse(await r.read(LIBRARY_MARKER)) as LibraryMarker;
    expect(marker.paths[A.id]).toBe('claude-code/commands/alpha-2.md');
  });

  it('a one-spec backup then a fresh repo: the first push sends the whole history', async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    await env.save(A, 'a2');
    await env.save(B, 'b1');
    env.sync.notifyVaultChanged();
    await env.sync.pushSpec(A.id);
    expect(Object.keys(env.settings.aheadSpecs)).toEqual([A.id]);
    await connectNewRepo(env);
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(specCommits(r, A.id)).toEqual([
      'Updated alpha (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    expect(specCommits(r, B.id)).toEqual(['Added beta (Claude Code)']);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(env.settings.aheadSpecs).toEqual({});
  });

  it('a one-spec backup then an emptied repo: the next full push sends the whole history', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    await env.save(A, 'a2');
    env.sync.notifyVaultChanged();
    await env.sync.pushSpec(A.id);
    await emptyRepo(env);
    await env.sync.pushNow();
    expect(env.sync.state().kind).toBe('idle');
    const r = await remote(env);
    expect(specCommits(r, A.id)).toEqual([
      'Updated alpha (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    expect(specCommits(r, B.id)).toEqual(['Added beta (Claude Code)']);
    expect(await r.read(fileOf(A))).toBe('a2');
    expect(env.settings.aheadSpecs).toEqual({});
  });

  it('a one-spec backup into an emptied repo sends that spec, and the others keep their whole history waiting', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    await env.save(A, 'a2');
    await env.save(B, 'b2');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    await emptyRepo(env);
    await env.sync.pushSpec(A.id);
    let r = await remote(env);
    expect(specCommits(r, A.id)).toEqual([
      'Updated alpha (Claude Code)',
      'Added alpha (Claude Code)',
    ]);
    expect(specCommits(r, B.id)).toEqual([]);
    expect(
      Object.fromEntries(env.sync.syncStatusFor(await env.vault.listSpecs())),
    ).toEqual({ [A.id]: 'ok', [B.id]: 'pending' });
    await env.sync.pushNow();
    r = await remote(env);
    expect(specCommits(r, A.id)).toHaveLength(2);
    expect(specCommits(r, B.id)).toEqual([
      'Updated beta (Claude Code)',
      'Added beta (Claude Code)',
    ]);
    expect(await r.read(fileOf(B))).toBe('b2');
    expect(env.settings.aheadSpecs).toEqual({});
  });
});

describe('GithubSync pushed versions', () => {
  /** spec content per version, newest first, with whether it shows ✓. */
  const marks = async (env: Env, s: FoundSpec) => {
    const versions = await env.vault.listVersions(s.id);
    const out = await env.sync.markPushed(s.id, versions);
    return Promise.all(
      out.map(async (v) => [
        await env.vault.readVersion(s.id, v.oid),
        v.pushed,
      ]),
    );
  };

  it("[VIEW-04] a one-spec backup of A checks A's versions, not B's waiting ones", async () => {
    const env = await setup();
    await env.connect();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    env.sync.notifyVaultChanged();
    await env.sync.settled();
    expect(await marks(env, A)).toEqual([['a1', false]]);
    await env.sync.pushSpec(A.id);
    expect(await marks(env, A)).toEqual([['a1', true]]);
    expect(await marks(env, B)).toEqual([['b1', false]]);
    await env.sync.pushNow();
    expect(await marks(env, B)).toEqual([['b1', true]]);
  });

  it('[VIEW-04] versions recorded while locked are never checked, even after unlock', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(B, 'b1');
    await env.connect();
    await env.sync.setLocked(A.id, true);
    for (const v of ['a2', 'a3', 'a4']) {
      await env.save(A, v);
      env.sync.notifyVaultChanged();
      await env.sync.pushNow();
    }
    await env.sync.setLocked(A.id, false);
    await env.sync.pushNow();
    expect(await marks(env, A)).toEqual([
      ['a4', true],
      ['a3', false],
      ['a2', false],
      ['a1', true],
    ]);
  });

  it('[VIEW-04] a locked spec whose copy is on GitHub keeps the check on its pushed versions', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.save(A, 'a2');
    await env.connect();
    await env.sync.setLocked(A.id, true);
    await env.save(A, 'a3');
    env.sync.notifyVaultChanged();
    await env.sync.pushNow();
    expect(await marks(env, A)).toEqual([
      ['a3', false],
      ['a2', true],
      ['a1', true],
    ]);
  });

  const SKILL = found('notes', {
    sourcePath: `${USER}/.claude/skills/notes/SKILL.md`,
    libraryRel: 'skills/notes/SKILL.md',
    skill: true,
  });
  const saveSkill = async (
    env: Env,
    content: string,
    files: Record<string, string>,
    sec: number,
  ) =>
    env.vault.save({
      spec: SKILL,
      content,
      files,
      at: new Date(T0.getTime() - 50_000 + sec * 1000),
    });
  const skillMarks = async (env: Env) =>
    (
      await env.sync.markPushed(
        SKILL.id,
        await env.vault.listVersions(SKILL.id),
      )
    ).map((v) => v.pushed);

  it('[VIEW-04] a skill edit to only a supporting file is not checked while waiting', async () => {
    const env = await setup();
    await saveSkill(env, 'same', { 'run.sh': 'v1' }, 1);
    await env.connect();
    expect(await skillMarks(env)).toEqual([true]);
    await saveSkill(env, 'same', { 'run.sh': 'v2' }, 2);
    expect(await skillMarks(env)).toEqual([false, true]);
  });

  it('[VIEW-04] a locked skill edited in only a supporting file is not checked', async () => {
    const env = await setup();
    await saveSkill(env, 'same', { 'run.sh': 'v1' }, 1);
    await env.connect();
    await env.sync.setLocked(SKILL.id, true);
    await saveSkill(env, 'same', { 'run.sh': 'v2' }, 2);
    env.sync.notifyVaultChanged();
    await env.sync.pushNow();
    expect(await skillMarks(env)).toEqual([false, true]);
  });

  it('[VIEW-04] nothing is checked while GitHub is not connected', async () => {
    const env = await setup();
    await env.save(A, 'a1');
    await env.connect();
    expect(await marks(env, A)).toEqual([['a1', true]]);
    await env.sync.disconnect();
    expect(await marks(env, A)).toEqual([['a1', false]]);
  });
});
