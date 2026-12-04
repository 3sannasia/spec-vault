import {
  mkdir,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SyncEngine } from '../../src/main/sync/syncEngine';
import { Vault } from '../../src/main/vault/vault';
import type {
  FolderChoice,
  Root,
  StoredSpec,
  SyncStatus,
} from '../../src/shared/types';
import { makeTmpDir, writeAt } from '../helpers/tmp';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(
  fn: () => Promise<boolean> | boolean,
  timeout = 3000,
): Promise<void> {
  const start = Date.now();
  for (;;) {
    if (await fn()) return;
    if (Date.now() - start > timeout) throw new Error('waitFor timed out');
    await sleep(20);
  }
}

const engines: SyncEngine[] = [];
afterEach(async () => {
  await Promise.all(engines.splice(0).map((e) => e.stop()));
  vi.restoreAllMocks();
});

interface Ctx {
  home: string;
  vaultDir: string;
  vault: Vault;
  roots: Root[];
}

async function setup(): Promise<Ctx> {
  const home = await makeTmpDir();
  const vaultDir = path.join(await makeTmpDir(), 'vault');
  return {
    home,
    vaultDir,
    vault: await Vault.open(vaultDir),
    roots: [{ path: home, scope: 'user', userAdded: false }],
  };
}

async function startEngine(
  ctx: Ctx,
  debounceMs = 50,
  rescanMs?: number,
): Promise<SyncEngine> {
  const engine = new SyncEngine({
    vault: ctx.vault,
    roots: ctx.roots,
    debounceMs,
    rescanMs,
  });
  engines.push(engine);
  await engine.start();
  return engine;
}

/**
 * For tests that then change files: on macOS, fs.watch on a folder is backed by an FSEvents
 * stream that starts on a background thread after chokidar's 'ready', and a change made in
 * that gap is never reported. Let it settle first.
 */
async function startWatching(ctx: Ctx, debounceMs = 50): Promise<SyncEngine> {
  const engine = await startEngine(ctx, debounceMs);
  await sleep(250);
  return engine;
}

const skill = (name: string) => `.claude/skills/${name}/SKILL.md`;
const byName = async (
  vault: Vault,
  name: string,
): Promise<StoredSpec | undefined> =>
  (await vault.listSpecs()).find((s) => s.name === name);
const versionCount = async (vault: Vault, id: string) =>
  (await vault.listVersions(id)).length;

const fakeToken = (c: string) => 'ghp_' + c.repeat(36);
const hooksJson = (token: string, cmd = 'echo hi') =>
  JSON.stringify(
    {
      hooks: { env: { GITHUB_TOKEN: token }, PreToolUse: [{ command: cmd }] },
      theme: 'dark',
    },
    null,
    2,
  );

describe('SyncEngine', () => {
  it('first scan saves version 1', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    await writeAt(ctx.home, skill('beta'), '# beta\n');
    const engine = await startEngine(ctx);
    const specs = await ctx.vault.listSpecs();
    expect(specs).toHaveLength(2);
    for (const s of specs) {
      expect(await versionCount(ctx.vault, s.id)).toBe(1);
    }
    expect(engine.status().state).toBe('watching');
    expect(engine.status().problems).toEqual([]);
    expect(engine.status().lastSavedAt).not.toBeNull();
  });

  it('an edit while running makes a new version', async () => {
    const ctx = await setup();
    const file = await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = await startWatching(ctx);
    const changed: string[][] = [];
    engine.on('specs-changed', (ids: string[]) => changed.push(ids));
    const before = (await byName(ctx.vault, 'alpha'))!;

    await writeFile(file, '# alpha v2\n');
    await waitFor(async () => (await versionCount(ctx.vault, before.id)) === 2);

    const versions = await ctx.vault.listVersions(before.id);
    expect(versions[0].label).toBe('Updated in Claude Code');
    expect(await ctx.vault.readVersion(before.id, versions[0].oid)).toBe(
      '# alpha v2\n',
    );
    await waitFor(() => changed.some((ids) => ids.includes(before.id)));
  });

  it("editing a skill's supporting file saves a new version", async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const script = await writeAt(
      ctx.home,
      '.claude/skills/alpha/scripts/check.sh',
      'echo 1\n',
    );
    await startWatching(ctx);
    const before = (await byName(ctx.vault, 'alpha'))!;
    expect(before.files).toEqual(['scripts/check.sh']);
    expect(await versionCount(ctx.vault, before.id)).toBe(1);

    await writeFile(script, 'echo 2\n');
    await waitFor(async () => (await versionCount(ctx.vault, before.id)) === 2);
    await sleep(300);
    expect(await versionCount(ctx.vault, before.id)).toBe(2);
  });

  it("editing a skill's top-level reference file saves a new version", async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const ref = await writeAt(
      ctx.home,
      '.claude/skills/alpha/reference.md',
      'one\n',
    );
    await startWatching(ctx);
    const before = (await byName(ctx.vault, 'alpha'))!;
    expect(await versionCount(ctx.vault, before.id)).toBe(1);

    await writeFile(ref, 'two\n');
    await waitFor(async () => (await versionCount(ctx.vault, before.id)) === 2);
  });

  it('a burst of writes makes one version', async () => {
    const ctx = await setup();
    const file = await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    // a burst whose events land within the debounce window; 200 ms keeps a busy test machine from splitting it
    await startWatching(ctx, 200);
    const { id } = (await byName(ctx.vault, 'alpha'))!;

    for (let i = 1; i <= 5; i++) {
      await writeFile(file, `# alpha burst ${i}\n`);
      await sleep(10);
    }
    await waitFor(async () => (await versionCount(ctx.vault, id)) === 2);
    await sleep(300);
    const versions = await ctx.vault.listVersions(id);
    expect(versions).toHaveLength(2);
    expect(await ctx.vault.readVersion(id, versions[0].oid)).toBe(
      '# alpha burst 5\n',
    );
  });

  it('a new skill gets its first version', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    await startWatching(ctx);

    await writeAt(ctx.home, skill('gamma'), '# gamma\n');
    await waitFor(async () => (await byName(ctx.vault, 'gamma')) !== undefined);
    const gamma = (await byName(ctx.vault, 'gamma'))!;
    expect(await versionCount(ctx.vault, gamma.id)).toBe(1);
  });

  it('half-written settings.json makes no version', async () => {
    const ctx = await setup();
    const file = await writeAt(
      ctx.home,
      '.claude/settings.json',
      hooksJson(fakeToken('A')),
    );
    const engine = await startWatching(ctx);
    const { id } = (await byName(ctx.vault, 'Hooks (~)'))!;
    expect(await versionCount(ctx.vault, id)).toBe(1);

    await writeFile(file, '{"hooks": {');
    await sleep(300);
    expect(await versionCount(ctx.vault, id)).toBe(1);
    expect(engine.status().state).toBe('watching');

    await writeFile(file, hooksJson(fakeToken('A'), 'echo changed'));
    await waitFor(async () => (await versionCount(ctx.vault, id)) === 2);
    expect((await byName(ctx.vault, 'Hooks (~)'))!.sourceRemoved).toBe(false);
  });

  it('stores the hooks section exactly as written', async () => {
    const ctx = await setup();
    const token = fakeToken('A');
    await writeAt(ctx.home, '.claude/settings.json', hooksJson(token));
    await startWatching(ctx);
    const { id } = (await byName(ctx.vault, 'Hooks (~)'))!;
    const [latest] = await ctx.vault.listVersions(id);
    const stored = await ctx.vault.readVersion(id, latest.oid);
    expect(JSON.parse(stored)).toEqual({
      hooks: {
        env: { GITHUB_TOKEN: token },
        PreToolUse: [{ command: 'echo hi' }],
      },
    });
  });

  it('deleting a source keeps history', async () => {
    const ctx = await setup();
    const file = await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = await startWatching(ctx);
    const changed: string[] = [];
    engine.on('specs-changed', (ids: string[]) => changed.push(...ids));
    const { id } = (await byName(ctx.vault, 'alpha'))!;

    await unlink(file);
    await waitFor(
      async () => (await byName(ctx.vault, 'alpha'))!.sourceRemoved === true,
    );
    expect(await versionCount(ctx.vault, id)).toBe(1);
    expect(changed).toContain(id);
  });

  it('a removed spec that comes back unchanged is restored', async () => {
    const ctx = await setup();
    const file = await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = await startWatching(ctx);
    const { id } = (await byName(ctx.vault, 'alpha'))!;
    await unlink(file);
    await waitFor(
      async () => (await byName(ctx.vault, 'alpha'))!.sourceRemoved === true,
    );

    const changed: string[] = [];
    engine.on('specs-changed', (ids: string[]) => changed.push(...ids));
    await writeFile(file, '# alpha\n');
    await waitFor(
      async () => (await byName(ctx.vault, 'alpha'))!.sourceRemoved === false,
    );
    expect(await versionCount(ctx.vault, id)).toBe(1);
    await waitFor(() => changed.includes(id));
  });

  it('changes made while closed are caught on launch', async () => {
    const ctx = await setup();
    const file = await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const first = await startEngine(ctx);
    const { id } = (await byName(ctx.vault, 'alpha'))!;
    await first.stop();

    await writeFile(file, '# alpha edited while closed\n');
    const vault = await Vault.open(ctx.vaultDir);
    expect(vault.isNew).toBe(false);
    await startEngine({ ...ctx, vault });
    expect(await versionCount(vault, id)).toBe(2);
  });

  it('an unreachable added folder is not marked removed', async () => {
    const ctx = await setup();
    const added = path.join(await makeTmpDir(), 'proj');
    await writeAt(added, 'CLAUDE.md', '# project\n');
    await writeAt(added, skill('local'), '# local\n');
    const roots: Root[] = [
      ...ctx.roots,
      { path: added, scope: 'project', userAdded: true },
    ];
    const first = await startEngine({ ...ctx, roots });
    expect(await ctx.vault.listSpecs()).toHaveLength(2);
    await first.stop();

    await rm(added, { recursive: true, force: true });
    const vault = await Vault.open(ctx.vaultDir);
    const engine = await startEngine({ ...ctx, vault, roots });
    const specs = await vault.listSpecs();
    expect(specs).toHaveLength(2);
    for (const s of specs) expect(s.sourceRemoved).toBe(false);
    expect(engine.status().problems).toEqual([]);
    expect(engine.status().unreachable).toEqual([added]);
    expect(engine.status().addedFolders).toEqual([added]);
  });

  it('addRoot scans a new folder and then watches it', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = await startEngine(ctx);
    const added = path.join(await makeTmpDir(), 'proj');
    await writeAt(added, 'AGENTS.md', '# agents\n');

    await engine.addRoot({ path: added, scope: 'project', userAdded: true });
    expect(await byName(ctx.vault, 'AGENTS.md (proj)')).toBeDefined();
    expect((await byName(ctx.vault, 'alpha'))!.sourceRemoved).toBe(false);

    await sleep(250); // let the new folder's fs.watch go live (see startWatching)
    await writeAt(added, '.cursor/rules/style.mdc', '# style\n');
    await waitFor(async () => (await byName(ctx.vault, 'style')) !== undefined);
  });

  it('[SB-25] adding a folder sends a status that lists it', async () => {
    const ctx = await setup();
    const engine = await startEngine(ctx);
    const added = path.join(await makeTmpDir(), 'proj');
    await mkdir(added, { recursive: true }); // nothing to find, so the scan alone sends no status
    const lists: string[][] = [];
    engine.on('status', (s: { addedFolders: string[] }) =>
      lists.push(s.addedFolders),
    );

    await engine.addRoot({ path: added, scope: 'project', userAdded: true });
    expect(lists.some((l) => l.includes(added))).toBe(true);
  });

  it("removeRoot moves only that folder's specs to No longer in use and stops versioning it", async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = await startEngine(ctx);
    const proj = path.join(await makeTmpDir(), 'proj');
    const other = path.join(await makeTmpDir(), 'other');
    await writeAt(proj, 'AGENTS.md', '# agents\n');
    await writeAt(other, 'AGENTS.md', '# other\n');
    await engine.addRoot({ path: proj, scope: 'project', userAdded: true });
    await engine.addRoot({ path: other, scope: 'project', userAdded: true });
    const { id } = (await byName(ctx.vault, 'AGENTS.md (proj)'))!;
    await sleep(250);

    await engine.removeRoot(proj);
    expect((await byName(ctx.vault, 'AGENTS.md (proj)'))!.sourceRemoved).toBe(
      true,
    );
    expect((await byName(ctx.vault, 'AGENTS.md (other)'))!.sourceRemoved).toBe(
      false,
    );
    expect((await byName(ctx.vault, 'alpha'))!.sourceRemoved).toBe(false);
    expect(await versionCount(ctx.vault, id)).toBe(1);

    await writeFile(path.join(proj, 'AGENTS.md'), '# agents v2\n');
    await sleep(500);
    expect(await versionCount(ctx.vault, id)).toBe(1);
    expect((await byName(ctx.vault, 'AGENTS.md (proj)'))!.sourceRemoved).toBe(
      true,
    );
    expect(await readFile(path.join(proj, 'AGENTS.md'), 'utf8')).toBe(
      '# agents v2\n',
    );
  });

  it('the follow-up rescan after adding a folder skips it once it is removed', async () => {
    const ctx = await setup();
    const engine = await startEngine(ctx, 50, 300);
    const proj = path.join(await makeTmpDir(), 'proj');
    await writeAt(proj, 'AGENTS.md', '# agents\n');
    await engine.addRoot({ path: proj, scope: 'project', userAdded: true });
    const { id } = (await byName(ctx.vault, 'AGENTS.md (proj)'))!;
    await engine.removeRoot(proj);
    await writeFile(path.join(proj, 'AGENTS.md'), '# agents v2\n');
    await sleep(600); // past the 300 ms follow-up rescan
    expect(await versionCount(ctx.vault, id)).toBe(1);
    expect((await byName(ctx.vault, 'AGENTS.md (proj)'))!.sourceRemoved).toBe(
      true,
    );
  });

  it('[SB-10] a spec also found through another watched folder stays when one folder is removed', async () => {
    const ctx = await setup();
    const engine = await startEngine(ctx);
    const a = path.join(await makeTmpDir(), 'a');
    const b = path.join(await makeTmpDir(), 'b');
    const real = await writeAt(b, 'AGENTS.md', '# shared\n');
    await mkdir(a, { recursive: true });
    await symlink(real, path.join(a, 'AGENTS.md'));
    await engine.addRoot({ path: a, scope: 'project', userAdded: true });
    await engine.addRoot({ path: b, scope: 'project', userAdded: true });
    await sleep(250);
    const specs = (await ctx.vault.listSpecs()).filter((s) =>
      s.name.startsWith('AGENTS.md'),
    );
    expect(specs).toHaveLength(1);

    await engine.removeRoot(specs[0].rootPath);
    const after = (await ctx.vault.listSpecs()).find(
      (s) => s.id === specs[0].id,
    )!;
    expect(after.sourceRemoved).toBe(false);
  });

  it('watches a project folder that lives under the home folder', async () => {
    const ctx = await setup();
    const proj = path.join(ctx.home, 'code', 'proj');
    await writeAt(proj, 'CLAUDE.md', '# project\n');
    const roots: Root[] = [
      ...ctx.roots,
      { path: proj, scope: 'project', userAdded: true },
    ];
    await startWatching({ ...ctx, roots });
    const { id } = (await byName(ctx.vault, 'CLAUDE.md (proj)'))!;

    await writeFile(path.join(proj, 'CLAUDE.md'), '# project v2\n');
    await waitFor(async () => (await versionCount(ctx.vault, id)) === 2);
  });

  it('stop leaves no pending work', async () => {
    const ctx = await setup();
    const file = await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = await startEngine(ctx);
    const { id } = (await byName(ctx.vault, 'alpha'))!;
    await writeFile(file, '# alpha v2\n');
    await engine.stop();
    const n = await versionCount(ctx.vault, id);
    await sleep(200);
    expect(await versionCount(ctx.vault, id)).toBe(n);
  });

  it('stop during start does not hang', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const engine = new SyncEngine({
      vault: ctx.vault,
      roots: ctx.roots,
      debounceMs: 50,
    });
    const starting = engine.start();
    await engine.stop();
    await starting;
    expect(engine.status().state).not.toBe('watching');
  });

  it('ignores noise in ~/.claude', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    for (let d = 0; d < 20; d++) {
      const dir = path.join(ctx.home, '.claude', 'projects', `p${d}`);
      await mkdir(dir, { recursive: true });
      await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          writeFile(path.join(dir, `CLAUDE${i}.md`), `# noise ${i}\n`),
        ),
      );
    }
    const t0 = Date.now();
    await startEngine(ctx);
    expect(Date.now() - t0).toBeLessThan(2000);
    const specs = await ctx.vault.listSpecs();
    expect(specs.map((s) => s.name)).toEqual(['alpha']);
    expect(
      specs.some((s) =>
        s.sourcePath.includes(`${path.sep}projects${path.sep}`),
      ),
    ).toBe(false);
  });

  it('[DISC-12] a failed save is shown as a problem until a later save succeeds', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    vi.spyOn(ctx.vault, 'save').mockRejectedValueOnce(new Error('disk full'));
    const statuses: string[][] = [];
    const engine = new SyncEngine({
      vault: ctx.vault,
      roots: ctx.roots,
      debounceMs: 50,
    });
    engines.push(engine);
    engine.on('status', (s: { problems: string[] }) =>
      statuses.push(s.problems),
    );
    await engine.start();
    expect(engine.status().problems).toEqual([
      "Spec Vault couldn't save versions: disk full",
    ]);
    expect(
      statuses.some((p) =>
        p.includes("Spec Vault couldn't save versions: disk full"),
      ),
    ).toBe(true);

    await engine.addRoot(ctx.roots[0]); // rescan: the save now succeeds
    expect(await byName(ctx.vault, 'alpha')).toBeDefined();
    expect(engine.status().problems).toEqual([]);
    expect(statuses.at(-1)).toEqual([]);
  });

  it('a corrupt vault record is skipped and reported', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const betaFile = await writeAt(ctx.home, skill('beta'), '# beta\n');
    const first = await startEngine(ctx);
    const specs = await ctx.vault.listSpecs();
    await first.stop();

    for (const s of specs)
      await writeFile(
        path.join(ctx.vaultDir, 'specs', s.id, 'meta.json'),
        '{"id":',
      );
    await unlink(betaFile);
    const vault = await Vault.open(ctx.vaultDir);
    const engine = await startEngine({ ...ctx, vault });
    // alpha's source is still there, so its record is repaired; beta's stays hidden.
    expect((await vault.listSpecs()).map((s) => s.name)).toEqual(['alpha']);
    expect(engine.status().problems).toEqual([
      "Spec Vault couldn't read the saved details of 1 spec in its vault, so it is hidden. Its versions are kept.",
    ]);
  });

  it('addRoot resolves with the number of specs found in that folder', async () => {
    const ctx = await setup();
    const engine = await startEngine(ctx);
    const proj = path.join(await makeTmpDir(), 'proj');
    await writeAt(proj, 'CLAUDE.md', '# p\n');
    await writeAt(proj, 'AGENTS.md', '# a\n');
    expect(
      await engine.addRoot({ path: proj, scope: 'project', userAdded: true }),
    ).toBe(2);
    const parent = await makeTmpDir();
    await writeAt(parent, 'nested/proj/CLAUDE.md', '# nested\n');
    expect(
      await engine.addRoot({ path: parent, scope: 'project', userAdded: true }),
    ).toBe(0);
  });

  it('rescans once shortly after start and after addRoot, and stop cancels it', async () => {
    const ctx = await setup();
    const engine = await startEngine(ctx, 50, 100);
    const scan = vi.spyOn(
      engine as unknown as { scan: (r: Root[]) => Promise<number> },
      'scan',
    );
    await waitFor(() => scan.mock.calls.length === 1);
    expect(scan.mock.calls[0][0].map((r) => r.path)).toEqual([ctx.home]);

    const proj = path.join(await makeTmpDir(), 'proj');
    await mkdir(proj);
    await engine.addRoot({ path: proj, scope: 'project', userAdded: true });
    expect(scan.mock.calls.length).toBe(2); // the addRoot scan itself
    await waitFor(() => scan.mock.calls.length === 3);
    expect(scan.mock.calls[2][0].map((r) => r.path)).toEqual([proj]);

    await engine.addRoot({ path: proj, scope: 'project', userAdded: true });
    await engine.stop();
    const n = scan.mock.calls.length;
    await sleep(200);
    expect(scan.mock.calls.length).toBe(n);
  });

  it('addRoot rejects when scanning the new folder fails', async () => {
    const ctx = await setup();
    const engine = await startEngine(ctx);
    const proj = path.join(await makeTmpDir(), 'proj');
    await writeAt(proj, 'CLAUDE.md', '# p\n');
    vi.spyOn(ctx.vault, 'listSpecs').mockRejectedValueOnce(
      new Error('vault unreadable'),
    );
    await expect(
      engine.addRoot({ path: proj, scope: 'project', userAdded: true }),
    ).rejects.toThrow('vault unreadable');
    expect(engine.status().problems).toEqual([
      "Spec Vault couldn't save versions: vault unreadable",
    ]);
  });
  it('[DISC-10] a git-cloned skill saves a version without its .git and node_modules files', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('cloned'), '# cloned\n');
    await writeAt(ctx.home, '.claude/skills/cloned/notes.md', 'notes\n');
    await writeAt(
      ctx.home,
      '.claude/skills/cloned/.git/HEAD',
      'ref: refs/heads/main\n',
    );
    await writeAt(ctx.home, '.claude/skills/cloned/.git/config', '[core]\n');
    await writeAt(
      ctx.home,
      '.claude/skills/cloned/node_modules/x/index.js',
      'x\n',
    );
    await writeAt(ctx.home, skill('later'), '# later\n');
    const engine = await startEngine(ctx);
    const s = await byName(ctx.vault, 'cloned');
    expect(s).toBeDefined();
    expect(s!.files).toEqual(['notes.md']);
    expect(s!.skipped).toEqual([
      { path: '.git', reason: 'ignored-folder' },
      { path: 'node_modules', reason: 'ignored-folder' },
    ]);
    expect(await versionCount(ctx.vault, s!.id)).toBe(1);
    expect(await byName(ctx.vault, 'later')).toBeDefined();
    expect(engine.status().problems).toEqual([]);
  });

  it('[DISC-12] one spec whose save throws does not stop the scan', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    await writeAt(ctx.home, skill('beta'), '# beta\n');
    await writeAt(ctx.home, skill('gamma'), '# gamma\n');
    const real = ctx.vault.save.bind(ctx.vault);
    let calls = 0;
    vi.spyOn(ctx.vault, 'save').mockImplementation(async (input) => {
      calls++;
      if (calls === 1) throw new Error('unsafe path');
      return real(input);
    });
    const engine = await startEngine(ctx);
    const names = (await ctx.vault.listSpecs()).map((s) => s.name).sort();
    expect(names).toHaveLength(2);
    expect(engine.status().problems).toEqual([
      "Spec Vault couldn't save versions: unsafe path",
    ]);

    await engine.addRoot(ctx.roots[0]); // the rescan saves it, and the problem goes away
    expect((await ctx.vault.listSpecs()).length).toBe(3);
    expect(engine.status().problems).toEqual([]);
  });
  it('[DISC-10] the watcher ignores .git and node_modules inside a skill folder', async () => {
    const ctx = await setup();
    const engine = new SyncEngine({
      vault: ctx.vault,
      roots: ctx.roots,
    });
    const ignored = (p: string) =>
      (engine as unknown as { isIgnored: (p: string) => boolean }).isIgnored(p);
    const dir = path.join(ctx.home, '.claude/skills/cloned');
    expect(ignored(path.join(dir, 'notes.md'))).toBe(false);
    expect(ignored(path.join(dir, '.git'))).toBe(true);
    expect(ignored(path.join(dir, '.git/HEAD'))).toBe(true);
    expect(ignored(path.join(dir, 'node_modules/x/index.js'))).toBe(true);
    expect(ignored(ctx.home)).toBe(false);
  });
  it('[DISC-08] when only a supporting file changes, the new version holds both files', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const run = await writeAt(
      ctx.home,
      '.claude/skills/alpha/scripts/run.sh',
      'echo 1\n',
    );
    await startWatching(ctx);
    const s = (await byName(ctx.vault, 'alpha'))!;
    await writeFile(run, 'echo 2\n');
    await waitFor(async () => (await versionCount(ctx.vault, s.id)) === 2);
    const [cur] = (await ctx.vault.currentVersions()).filter(
      (c) => c.meta.id === s.id,
    );
    expect(cur.content).toBe('# alpha\n');
    expect(cur.files).toEqual({ 'scripts/run.sh': 'echo 2\n' });
  });

  it('[DISC-09] a large and a binary file in a skill are not stored and are listed as skipped', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    await writeAt(ctx.home, '.claude/skills/alpha/notes.md', 'n\n');
    await writeFile(
      path.join(ctx.home, '.claude/skills/alpha/logo.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]),
    );
    await writeFile(
      path.join(ctx.home, '.claude/skills/alpha/big.txt'),
      'a'.repeat(1_048_577),
    );
    await startEngine(ctx);
    const s = (await byName(ctx.vault, 'alpha'))!;
    expect(s.files).toEqual(['notes.md']);
    expect(s.skipped).toEqual([
      { path: 'big.txt', reason: 'too-large' },
      { path: 'logo.png', reason: 'binary' },
    ]);
    const [cur] = (await ctx.vault.currentVersions()).filter(
      (c) => c.meta.id === s.id,
    );
    expect(Object.keys(cur.files)).toEqual(['notes.md']);
  });

  it('[DISC-14] scanning, saving and watching never create, change, move or delete files in tool folders', async () => {
    const ctx = await setup();
    await writeAt(ctx.home, skill('alpha'), '# alpha\n');
    const run = await writeAt(
      ctx.home,
      '.claude/skills/alpha/scripts/run.sh',
      'echo 1\n',
    );
    await writeAt(ctx.home, '.claude/settings.json', hooksJson('x', 'echo'));
    await writeAt(ctx.home, '.devin/rules/style.md', 's\n');
    const gone = await writeAt(ctx.home, '.claude/commands/old.md', 'old\n');
    const snapshot = async (
      dir: string,
      out = new Map<string, string>(),
    ): Promise<Map<string, string>> => {
      const { readdir, lstat } = await import('node:fs/promises');
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        const st = await lstat(p);
        out.set(
          p,
          e.isDirectory()
            ? `dir ${st.mtimeMs}`
            : `${st.mtimeMs} ${st.size} ${st.mode} ${await readFile(p, 'utf8')}`,
        );
        if (e.isDirectory()) await snapshot(p, out);
      }
      return out;
    };
    let before = await snapshot(ctx.home);
    const engine = await startWatching(ctx);
    expect(await snapshot(ctx.home)).toEqual(before);

    await writeFile(run, 'echo 2\n');
    await unlink(gone);
    before = await snapshot(ctx.home);
    const s = (await byName(ctx.vault, 'alpha'))!;
    await waitFor(async () => (await versionCount(ctx.vault, s.id)) === 2);
    await waitFor(
      async () => (await byName(ctx.vault, 'old'))?.sourceRemoved === true,
    );
    await engine.addRoot(ctx.roots[0]);
    await sleep(200);
    expect(await snapshot(ctx.home)).toEqual(before);
  });

  describe('[SB-24] project folders that are no longer added', () => {
    const proj = (path0: string): Root => ({
      path: path0,
      scope: 'project',
      userAdded: true,
    });
    // What start() retires, before the scan can change anything (a scan may revive or remove specs itself).
    const retiredOnStart = async (
      ctx: Ctx,
      roots: Root[],
    ): Promise<string[]> => {
      const engine = new SyncEngine({
        vault: ctx.vault,
        roots,
        debounceMs: 50,
      });
      return (
        engine as unknown as { retireUnwatchedProjects(): Promise<string[]> }
      ).retireUnwatchedProjects();
    };
    const restart = async (ctx: Ctx, roots: Root[]) => {
      const next = { ...ctx, roots };
      return startEngine(next);
    };

    it('[SB-24] specs of a project folder that is no longer added move to No longer in use on start', async () => {
      const ctx = await setup();
      const a = path.join(await makeTmpDir(), 'a');
      await writeAt(a, 'AGENTS.md', '# agents\n');
      ctx.roots.push(proj(a));
      const first = await startEngine(ctx);
      const { id } = (await byName(ctx.vault, 'AGENTS.md (a)'))!;
      await first.stop();

      await restart(ctx, [ctx.roots[0]]);
      expect((await byName(ctx.vault, 'AGENTS.md (a)'))!.sourceRemoved).toBe(
        true,
      );
      expect(await versionCount(ctx.vault, id)).toBe(1);
      expect(await readFile(path.join(a, 'AGENTS.md'), 'utf8')).toBe(
        '# agents\n',
      );
    });

    it('[SB-24] a spec also reachable through an added folder is not retired', async () => {
      const ctx = await setup();
      // Nesting alone doesn't make a spec reachable (a folder only finds its own tool paths), so
      // reach it the way SB-10 does: A links to a file that B holds.
      const a = path.join(await makeTmpDir(), 'a');
      const b = path.join(await makeTmpDir(), 'b');
      const real = await writeAt(b, 'AGENTS.md', '# shared\n');
      await mkdir(a, { recursive: true });
      await symlink(real, path.join(a, 'AGENTS.md'));
      ctx.roots.push(proj(a));
      const first = await startEngine(ctx);
      const stored = (await ctx.vault.listSpecs()).find(
        (s) => s.rootPath === a,
      )!;
      expect(stored).toBeDefined();
      await first.stop();

      expect(await retiredOnStart(ctx, [ctx.roots[0], proj(b)])).toEqual([]);
      expect(
        (await ctx.vault.listSpecs()).find((s) => s.id === stored.id)!
          .sourceRemoved,
      ).toBe(false);
    });

    it('[SB-24] an added folder given through a symlink or with a trailing slash is not retired', async () => {
      const ctx = await setup();
      const a = path.join(await makeTmpDir(), 'a');
      await writeAt(a, 'AGENTS.md', '# agents\n');
      ctx.roots.push(proj(a));
      const first = await startEngine(ctx);
      const { id } = (await byName(ctx.vault, 'AGENTS.md (a)'))!;
      await first.stop();
      // With the file gone, only the folder's own path can keep the spec (no re-match rescues it).
      await rm(path.join(a, 'AGENTS.md'));

      const link = path.join(await makeTmpDir(), 'link');
      await symlink(a, link);
      for (const given of [link, a + '/']) {
        expect(await retiredOnStart(ctx, [ctx.roots[0], proj(given)])).toEqual(
          [],
        );
      }
      expect(
        (await ctx.vault.listSpecs()).find((s) => s.id === id)!.sourceRemoved,
      ).toBe(false);
    });

    it('[SB-24] an added folder that is unreachable keeps its specs', async () => {
      const ctx = await setup();
      const a = path.join(await makeTmpDir(), 'a');
      await writeAt(a, 'AGENTS.md', '# agents\n');
      ctx.roots.push(proj(a));
      const first = await startEngine(ctx);
      const { id } = (await byName(ctx.vault, 'AGENTS.md (a)'))!;
      await first.stop();

      await rm(a, { recursive: true, force: true });
      await restart(ctx, [ctx.roots[0], proj(a)]);
      expect(
        (await ctx.vault.listSpecs()).find((s) => s.id === id)!.sourceRemoved,
      ).toBe(false);
    });
  });

  describe('chosen folder files', () => {
    /** A plain folder holding a.md, added with a file choice. */
    const chosenFolder = async (
      ctx: Ctx,
      choice: FolderChoice = { included: ['a.md'], skipped: [] },
    ): Promise<string> => {
      const folder = path.join(await makeTmpDir(), 'grok-routines');
      await writeAt(folder, 'a.md', '# a\n');
      ctx.roots = [
        ...ctx.roots,
        { path: folder, scope: 'project', userAdded: true, choice },
      ];
      return folder;
    };
    const snapshot = async (
      dir: string,
      out = new Map<string, string>(),
    ): Promise<Map<string, string>> => {
      const { readdir, lstat } = await import('node:fs/promises');
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        const st = await lstat(p);
        out.set(
          p,
          `${e.isDirectory() ? 'dir' : 'file'} ${st.mtimeMs} ${st.size}`,
        );
        if (e.isDirectory()) await snapshot(p, out);
      }
      return out;
    };

    it('[PICK-08] a new Markdown file in a folder with a choice is reported and not saved', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      const engine = await startWatching(ctx);
      expect(engine.status().newFiles).toEqual([]);
      expect(await byName(ctx.vault, 'a')).toBeDefined();
      const statuses: SyncStatus[] = [];
      engine.on('status', (s: SyncStatus) => statuses.push(s));

      await writeAt(folder, 'notes.txt', 'not markdown\n');
      await writeAt(folder, 'new-routine.md', '# new\n');
      await waitFor(() => engine.status().newFiles.length > 0);
      expect(engine.status().newFiles).toEqual([
        { folder, files: ['new-routine.md'] },
      ]);
      expect(statuses.at(-1)!.newFiles).toEqual([
        { folder, files: ['new-routine.md'] },
      ]);
      expect(await byName(ctx.vault, 'new-routine')).toBeUndefined();
      expect(await ctx.vault.listSpecs()).toHaveLength(1);
    });

    it('[PICK-08] folders are listed in the order their new files appeared', async () => {
      const ctx = await setup();
      const first = await chosenFolder(ctx);
      const second = await chosenFolder(ctx);
      const engine = await startWatching(ctx);

      await writeAt(second, 'b.md', '# b\n');
      await waitFor(() => engine.status().newFiles.length === 1);
      await writeAt(first, 'daily/c.md', '# c\n');
      await writeAt(first, 'b.md', '# b\n');
      await waitFor(
        () =>
          engine.status().newFiles.length === 2 &&
          engine.status().newFiles[1].files.length === 2,
      );
      expect(engine.status().newFiles).toEqual([
        { folder: second, files: ['b.md'] },
        { folder: first, files: ['b.md', 'daily/c.md'] },
      ]);
    });

    it('[PICK-06] a code project without a choice reports no new files', async () => {
      const ctx = await setup();
      const proj = path.join(await makeTmpDir(), 'proj');
      await writeAt(proj, 'CLAUDE.md', '# project\n');
      await writeAt(proj, 'docs/plan.md', '# plan\n');
      ctx.roots = [
        ...ctx.roots,
        { path: proj, scope: 'project', userAdded: true },
      ];
      const engine = await startWatching(ctx);
      expect(engine.status().newFiles).toEqual([]);

      await writeAt(proj, 'docs/next.md', '# next\n');
      await writeAt(proj, '.claude/commands/review.md', '# review\n');
      await waitFor(
        async () => (await byName(ctx.vault, 'review')) !== undefined,
      );
      await sleep(150);
      expect(engine.status().newFiles).toEqual([]);
    });

    it('[PICK-13] after Choose Files… in a code project, new Markdown files are reported live', async () => {
      const ctx = await setup();
      const proj = path.join(await makeTmpDir(), 'proj');
      await writeAt(proj, 'CLAUDE.md', '# project\n');
      await writeAt(proj, 'docs/plan.md', '# plan\n');
      ctx.roots = [
        ...ctx.roots,
        { path: proj, scope: 'project', userAdded: true },
      ];
      // The start-up follow-up rescan runs early, so only the watcher can see the new file.
      const engine = await startEngine(ctx, 50, 50);
      await sleep(250);

      await engine.setRootChoice(proj, {
        included: ['docs/plan.md'],
        skipped: [],
      });
      expect((await byName(ctx.vault, 'docs/plan'))?.tool).toBe('Markdown');
      await writeAt(proj, 'docs/next.md', '# next\n');
      await waitFor(() => engine.status().newFiles.length > 0);
      expect(engine.status().newFiles).toEqual([
        { folder: proj, files: ['docs/next.md'] },
      ]);
    });

    it('[PICK-11] new files are reported again after a restart', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      const first = await startWatching(ctx);
      await writeAt(folder, 'new-routine.md', '# new\n');
      await waitFor(() => first.status().newFiles.length > 0);
      const before = first.status().newFiles;
      await first.stop();

      const vault = await Vault.open(ctx.vaultDir);
      const engine = await startEngine({ ...ctx, vault });
      expect(engine.status().newFiles).toEqual(before);
      expect(before).toEqual([{ folder, files: ['new-routine.md'] }]);
    });

    it("[PICK-12] unticking moves a spec to Deleted and later edits aren't saved, ticking brings it back with history", async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      const engine = await startWatching(ctx);
      const { id } = (await byName(ctx.vault, 'a'))!;
      const [firstVersion] = await ctx.vault.listVersions(id);

      await engine.setRootChoice('/no/such/folder', {
        included: [],
        skipped: [],
      });
      await engine.setRootChoice(folder, { included: [], skipped: ['a.md'] });
      expect((await byName(ctx.vault, 'a'))!.sourceRemoved).toBe(true);
      expect(engine.status().newFiles).toEqual([]);

      await writeFile(path.join(folder, 'a.md'), '# a edited\n');
      await writeAt(folder, 'other.md', '# other\n');
      await waitFor(() => engine.status().newFiles.length > 0);
      expect(engine.status().newFiles).toEqual([
        { folder, files: ['other.md'] },
      ]);
      expect(await versionCount(ctx.vault, id)).toBe(1);
      expect((await byName(ctx.vault, 'a'))!.sourceRemoved).toBe(true);

      await engine.setRootChoice(folder, { included: ['a.md'], skipped: [] });
      expect((await byName(ctx.vault, 'a'))!.sourceRemoved).toBe(false);
      const versions = await ctx.vault.listVersions(id);
      expect(versions.map((v) => v.oid)).toContain(firstVersion.oid);
      expect(engine.status().newFiles).toEqual([
        { folder, files: ['other.md'] },
      ]);
    });

    it('[PICK-12] the follow-up rescan uses the choice made after it was scheduled', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      const engine = await startEngine(ctx, 50, 300);
      const { id } = (await byName(ctx.vault, 'a'))!;
      const scan = vi.spyOn(
        engine as unknown as { scan: (r: Root[]) => Promise<number> },
        'scan',
      );

      await engine.setRootChoice(folder, { included: [], skipped: ['a.md'] });
      expect((await byName(ctx.vault, 'a'))!.sourceRemoved).toBe(true);
      await waitFor(() => scan.mock.calls.length >= 2); // the follow-up rescan ran
      await sleep(100);
      expect((await byName(ctx.vault, 'a'))!.sourceRemoved).toBe(true);
      expect(await versionCount(ctx.vault, id)).toBe(1);
    });

    it('[PICK-21] a rename sends the old name to Deleted and asks about the new one', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      const engine = await startWatching(ctx);
      const { id } = (await byName(ctx.vault, 'a'))!;

      await rename(path.join(folder, 'a.md'), path.join(folder, 'b.md'));
      await waitFor(
        async () =>
          (await byName(ctx.vault, 'a'))!.sourceRemoved &&
          engine.status().newFiles.length > 0,
      );
      expect(engine.status().newFiles).toEqual([{ folder, files: ['b.md'] }]);
      expect(await versionCount(ctx.vault, id)).toBe(1);
      expect(await byName(ctx.vault, 'b')).toBeUndefined();
    });

    it('[PICK-17] never writes to the folder', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      await writeAt(folder, 'README.md', '# readme\n');
      await writeAt(folder, 'daily/news-digest.md', '# digest\n');
      let before = await snapshot(folder);
      const engine = await startWatching(ctx);
      await engine.setRootChoice(folder, {
        included: ['daily/news-digest.md'],
        skipped: ['a.md'],
      });
      await engine.setRootChoice(folder, {
        included: ['a.md', 'daily/news-digest.md'],
        skipped: ['README.md'],
      });
      expect(await snapshot(folder)).toEqual(before);

      await writeAt(folder, 'new-routine.md', '# new\n');
      await writeFile(path.join(folder, 'a.md'), '# a edited\n');
      await rename(
        path.join(folder, 'daily/news-digest.md'),
        path.join(folder, 'daily/digest.md'),
      );
      before = await snapshot(folder);
      await waitFor(
        () =>
          engine.status().newFiles[0]?.files.join() ===
          'daily/digest.md,new-routine.md',
      );
      await engine.addRoot(ctx.roots[1]);
      await sleep(200);
      expect(await snapshot(folder)).toEqual(before);
    });

    it('an included file deleted and restored comes back with history and no banner', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      const engine = await startWatching(ctx);
      const { id } = (await byName(ctx.vault, 'a'))!;
      const statuses: SyncStatus[] = [];
      engine.on('status', (s: SyncStatus) => statuses.push(s));

      await unlink(path.join(folder, 'a.md'));
      await waitFor(async () => (await byName(ctx.vault, 'a'))!.sourceRemoved);
      await writeAt(folder, 'a.md', '# a\n');
      await waitFor(async () => !(await byName(ctx.vault, 'a'))!.sourceRemoved);
      expect(await versionCount(ctx.vault, id)).toBe(1);
      expect(engine.status().newFiles).toEqual([]);
      expect(statuses.every((s) => s.newFiles.length === 0)).toBe(true);
    });

    it('an unreachable folder drops out of newFiles', async () => {
      const ctx = await setup();
      const folder = await chosenFolder(ctx);
      await writeAt(folder, 'pending.md', '# pending\n');
      const engine = await startWatching(ctx);
      expect(engine.status().newFiles).toEqual([
        { folder, files: ['pending.md'] },
      ]);

      await rename(folder, folder + '-gone');
      await waitFor(() => engine.status().newFiles.length === 0);
      await expect(
        engine.setRootChoice(folder, { included: [], skipped: ['pending.md'] }),
      ).resolves.toBeUndefined();
      expect(engine.status().newFiles).toEqual([]);
      expect((await byName(ctx.vault, 'a'))!.sourceRemoved).toBe(false);
    });
  });
});
