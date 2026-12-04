import { existsSync } from 'node:fs';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import git from 'isomorphic-git';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vault, VaultConflictError } from '../../src/main/vault/vault';
import type { FoundSpec } from '../../src/shared/types';
import { makeTmpDir } from '../helpers/tmp';

function spec(n = 0): FoundSpec {
  return {
    id: `id${String(n).padStart(14, '0')}`,
    sourcePath: `/x/${n}/SKILL.md`,
    resolvedPath: `/x/${n}/SKILL.md`,
    rootPath: '/x',
    tool: 'Claude Code',
    type: 'workflow',
    format: 'markdown',
    name: `spec${n}`,
    hooksOnly: false,
    alsoUsedBy: [],
    libraryRel: 'skills/x/SKILL.md',
    skill: true,
  };
}
const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s));
const log = (dir: string) => git.log({ fs, dir });

afterEach(() => {
  vi.restoreAllMocks();
});

/** Makes the next git commit fail, as a full disk or a locked index would. */
function failNextCommit() {
  const real = git.commit.bind(git);
  return vi
    .spyOn(git, 'commit')
    .mockImplementationOnce(async () => {
      throw new Error('disk full');
    })
    .mockImplementation(real);
}

const filesAt = async (dir: string, oid: string) =>
  git.listFiles({ fs, dir, ref: oid });

async function fresh() {
  const dir = path.join(await makeTmpDir(), 'vault');
  return { dir, vault: await Vault.open(dir) };
}

describe('Vault', () => {
  it('creates a vault in an empty folder', async () => {
    const { dir, vault } = await fresh();
    expect(vault.isNew).toBe(true);
    expect(existsSync(path.join(dir, '.specvault'))).toBe(true);
    const commits = await log(dir);
    expect(commits).toHaveLength(1);
    expect(commits[0].commit.message.split('\n')[0]).toBe('Create vault');
  });

  it('refuses a folder that is not a vault', async () => {
    const dir = await makeTmpDir();
    await writeFile(path.join(dir, 'notes.txt'), 'hi');
    await expect(Vault.open(dir)).rejects.toBeInstanceOf(VaultConflictError);
    expect(await readdir(dir)).toEqual(['notes.txt']);
  });

  it('reopens an existing vault', async () => {
    const { dir } = await fresh();
    expect((await Vault.open(dir)).isNew).toBe(false);
  });

  it('first save is a version labeled Added from', async () => {
    const { vault } = await fresh();
    const s = spec();
    expect(await vault.save({ spec: s, content: 'a', at: at(1) })).toBeTruthy();
    const v = await vault.listVersions(s.id);
    expect(v).toHaveLength(1);
    expect(v[0].label).toBe('Added from Claude Code');
    expect(v[0].at).toBe(at(1).toISOString());
  });

  it('unchanged content makes no version', async () => {
    const { dir, vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', at: at(1) });
    const n = (await log(dir)).length;
    expect(await vault.save({ spec: s, content: 'a', at: at(2) })).toBeNull();
    expect((await log(dir)).length).toBe(n);
  });

  it('changed content makes a new version', async () => {
    const { vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'one', at: at(1) });
    await vault.save({ spec: s, content: 'two', at: at(2) });
    const v = await vault.listVersions(s.id);
    expect(v.map((x) => x.label)).toEqual([
      'Updated in Claude Code',
      'Added from Claude Code',
    ]);
    expect(await vault.readVersion(s.id, v[0].oid)).toBe('two');
    expect(await vault.readVersion(s.id, v[1].oid)).toBe('one');
    const [stored] = await vault.listSpecs();
    expect(stored.updatedAt).toBe(at(2).toISOString());
  });

  it('source removed is not a version, and save restores it', async () => {
    const { dir, vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', at: at(1) });
    await vault.setSourceRemoved(s.id, true, at(2));
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(true);
    expect(await vault.listVersions(s.id)).toHaveLength(1);
    const n = (await log(dir)).length;
    await vault.setSourceRemoved(s.id, true, at(3));
    await vault.setSourceRemoved('nope', true, at(3));
    expect((await log(dir)).length).toBe(n);
    await vault.save({ spec: s, content: 'b', at: at(4) });
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(false);
    expect(await vault.listVersions(s.id)).toHaveLength(2);
  });

  it('concurrent saves are serialized', async () => {
    const { dir, vault } = await fresh();
    const r = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        vault.save({ spec: spec(i), content: `c${i}`, at: at(i) }),
      ),
    );
    expect(r.every(Boolean)).toBe(true);
    expect(await vault.listSpecs()).toHaveLength(20);
    expect(await log(dir)).toHaveLength(21);
  });

  it('keeps working after a failed operation', async () => {
    const { vault } = await fresh();
    const bad = vault.save({
      spec: spec(1),
      content: 'x',
      at: new Date('nope'),
    });
    await expect(bad).rejects.toThrow();
    expect(
      await vault.save({ spec: spec(2), content: 'y', at: at(1) }),
    ).toBeTruthy();
  });

  it('a failed commit does not lose that version', async () => {
    const { dir, vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'one', at: at(1) });
    failNextCommit();
    await expect(
      vault.save({ spec: s, content: 'two', at: at(2) }),
    ).rejects.toThrow('disk full');
    // The retry with the same content still makes the version.
    expect(
      await vault.save({ spec: s, content: 'two', at: at(3) }),
    ).toBeTruthy();
    const v = await vault.listVersions(s.id);
    expect(v).toHaveLength(2);
    expect(await vault.readVersion(s.id, v[0].oid)).toBe('two');
    expect((await log(dir)).length).toBe(3);
  });

  it('a failed first save leaves nothing behind for the next commit', async () => {
    const { dir, vault } = await fresh();
    failNextCommit();
    await expect(
      vault.save({ spec: spec(1), content: 'x', at: at(1) }),
    ).rejects.toThrow();
    expect(await vault.listSpecs()).toEqual([]);
    const oid = await vault.save({ spec: spec(2), content: 'y', at: at(2) });
    expect(
      (await filesAt(dir, oid!)).filter((f) => f.startsWith('specs/')),
    ).toEqual([`specs/${spec(2).id}/meta.json`, `specs/${spec(2).id}/spec.md`]);
    expect(
      await vault.save({ spec: spec(1), content: 'x', at: at(3) }),
    ).toBeTruthy();
    expect(await vault.listVersions(spec(1).id)).toHaveLength(1);
  });

  it('setSourceRemoved and deleteSpec refuse an invalid date and write nothing', async () => {
    const { vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', at: at(1) });
    const head = await vault.headOid();
    const bad = new Date(Number.NaN);
    await expect(vault.setSourceRemoved(s.id, true, bad)).rejects.toThrow(
      'Invalid date',
    );
    await expect(vault.deleteSpec(s.id, bad)).rejects.toThrow('Invalid date');
    expect(await vault.headOid()).toBe(head);
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(false);
  });

  it('a failed source-removed commit is retried', async () => {
    const { vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', at: at(1) });
    failNextCommit();
    await expect(vault.setSourceRemoved(s.id, true, at(2))).rejects.toThrow(
      'disk full',
    );
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(false);
    await vault.setSourceRemoved(s.id, true, at(3));
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(true);
  });

  it('skips a corrupt meta.json and reports it', async () => {
    const { dir, vault } = await fresh();
    await vault.save({ spec: spec(1), content: 'a', at: at(1) });
    await vault.save({ spec: spec(2), content: 'b', at: at(2) });
    await writeFile(path.join(dir, 'specs', spec(1).id, 'meta.json'), '{"id":');
    await writeFile(path.join(dir, 'specs', '.DS_Store'), 'x');
    expect((await vault.listSpecs()).map((s) => s.id)).toEqual([spec(2).id]);
    expect(vault.unreadableSpecs()).toEqual([spec(1).id]);
    // Saving it again repairs the record.
    expect(
      await vault.save({ spec: spec(1), content: 'a', at: at(3) }),
    ).toBeNull();
    expect(await vault.listSpecs()).toHaveLength(2);
    expect(vault.unreadableSpecs()).toEqual([]);
  });

  it('refuses a marked vault whose history is missing', async () => {
    const { dir } = await fresh();
    await rm(path.join(dir, '.git'), { recursive: true, force: true });
    await expect(Vault.open(dir)).rejects.toThrow(
      `${dir} is a Spec Vault but its history (.git) is missing or damaged`,
    );
  });

  it('stores skill files and deletes removed ones', async () => {
    const { dir, vault } = await fresh();
    const s = spec(1);
    await vault.save({
      spec: s,
      content: 'x',
      files: { 'a.md': '1' },
      at: at(1),
    });
    const oid2 = await vault.save({
      spec: s,
      content: 'x',
      files: { 'b.md': '2' },
      at: at(2),
    });
    expect(oid2).not.toBeNull();
    const files = await filesAt(dir, oid2!);
    expect(files).toContain(`specs/${s.id}/files/b.md`);
    expect(files).not.toContain(`specs/${s.id}/files/a.md`);
    expect(existsSync(path.join(dir, 'specs', s.id, 'files', 'a.md'))).toBe(
      false,
    );
    const [meta] = await vault.listSpecs();
    expect(meta.files).toEqual(['b.md']);
    expect(
      await vault.save({
        spec: s,
        content: 'x',
        files: { 'b.md': '2' },
        at: at(3),
      }),
    ).toBeNull();
    const versions = await vault.listVersions(s.id);
    expect(versions).toHaveLength(2);
  });

  it('a supporting-file-only change is a version, a source-removed commit is not', async () => {
    const { vault } = await fresh();
    const s = spec(2);
    await vault.save({ spec: s, content: 'x', at: at(1) });
    await vault.save({
      spec: s,
      content: 'x',
      files: { 'a.md': '1' },
      at: at(2),
    });
    await vault.setSourceRemoved(s.id, true, at(3));
    expect((await vault.listVersions(s.id)).map((v) => v.label)).toEqual([
      'Updated in Claude Code',
      'Added from Claude Code',
    ]);
  });

  it('records skipped files', async () => {
    const { vault } = await fresh();
    const s = spec(3);
    await vault.save({
      spec: s,
      content: 'x',
      skipped: [{ path: 'logo.png', reason: 'binary' }],
      at: at(1),
    });
    expect((await vault.listSpecs())[0].skipped).toEqual([
      { path: 'logo.png', reason: 'binary' },
    ]);
  });

  it('failed commit restores deleted skill files', async () => {
    const { dir, vault } = await fresh();
    const s = spec(4);
    await vault.save({
      spec: s,
      content: 'x',
      files: { 'a.md': '1' },
      at: at(1),
    });
    failNextCommit();
    await expect(
      vault.save({ spec: s, content: 'x', files: {}, at: at(2) }),
    ).rejects.toThrow('disk full');
    expect(existsSync(path.join(dir, 'specs', s.id, 'files', 'a.md'))).toBe(
      true,
    );
    expect(
      await vault.save({ spec: s, content: 'x', files: {}, at: at(3) }),
    ).not.toBeNull();
    expect(existsSync(path.join(dir, 'specs', s.id, 'files', 'a.md'))).toBe(
      false,
    );
  });

  it('v1 meta without files reads as empty', async () => {
    const { dir, vault } = await fresh();
    const s = spec(5);
    await vault.save({ spec: s, content: 'x', at: at(1) });
    const metaPath = path.join(dir, 'specs', s.id, 'meta.json');
    const meta = JSON.parse(await readFile(metaPath, 'utf8'));
    delete meta.files;
    delete meta.skipped;
    delete meta.alsoUsedBy;
    delete meta.libraryRel;
    await writeFile(metaPath, JSON.stringify(meta));
    const [listed] = await vault.listSpecs();
    expect(listed.files).toEqual([]);
    expect(listed.skipped).toEqual([]);
    expect(listed.alsoUsedBy).toEqual([]);
  });

  it('hashes like v1 when there are no files and nothing skipped', async () => {
    const { vault } = await fresh();
    const plain = { ...spec(6), skill: false };
    await vault.save({ spec: plain, content: 'hello', at: at(1) });
    const sha = (s: string) => createHash('sha256').update(s).digest('hex');
    expect((await vault.listSpecs())[0].contentHash).toBe(sha('hello'));
    // a skill with no supporting files hashes the same way
    await vault.save({
      spec: spec(7),
      content: 'hello',
      files: {},
      skipped: [],
      at: at(2),
    });
    const skill = (await vault.listSpecs()).find((m) => m.id === spec(7).id)!;
    expect(skill.contentHash).toBe(sha('hello'));
    // one file changes the hash
    await vault.save({
      spec: spec(8),
      content: 'hello',
      files: { 'a.md': '1' },
      at: at(3),
    });
    const withFile = (await vault.listSpecs()).find(
      (m) => m.id === spec(8).id,
    )!;
    expect(withFile.contentHash).not.toBe(sha('hello'));
  });

  it('a v1 record causes no new commit on re-save', async () => {
    const { dir, vault } = await fresh();
    const s = { ...spec(9), skill: false };
    await vault.save({ spec: s, content: 'hello', at: at(1) });
    const metaPath = path.join(dir, 'specs', s.id, 'meta.json');
    const meta = JSON.parse(await readFile(metaPath, 'utf8'));
    delete meta.files;
    delete meta.skipped;
    await writeFile(metaPath, JSON.stringify(meta));
    await git.add({ fs, dir, filepath: `specs/${s.id}/meta.json` });
    await git.commit({
      fs,
      dir,
      message: 'v1 meta',
      author: { name: 'x', email: 'x@x' },
    });
    const before = (await log(dir)).length;
    expect(
      await vault.save({
        spec: s,
        content: 'hello',
        files: {},
        skipped: [],
        at: at(2),
      }),
    ).toBeNull();
    expect((await log(dir)).length).toBe(before);
  });
  it('[DISC-13] a v1 skill gets its supporting files in its next version and earlier versions stay as they were', async () => {
    const { dir, vault } = await fresh();
    const s = spec(10);
    const v1 = (await vault.save({ spec: s, content: '# skill', at: at(1) }))!;
    const metaPath = path.join(dir, 'specs', s.id, 'meta.json');
    const meta = JSON.parse(await readFile(metaPath, 'utf8'));
    delete meta.files;
    delete meta.skipped;
    delete meta.alsoUsedBy;
    delete meta.libraryRel;
    await writeFile(metaPath, JSON.stringify(meta));
    await git.add({ fs, dir, filepath: `specs/${s.id}/meta.json` });
    const v1Head = await git.commit({
      fs,
      dir,
      message: 'v1 meta',
      author: { name: 'x', email: 'x@x' },
    });
    const oldTree = await filesAt(dir, v1Head);

    const v2 = await vault.save({
      spec: s,
      content: '# skill',
      files: { 'scripts/run.sh': 'echo hi' },
      at: at(2),
    });
    expect(v2).not.toBeNull();
    const versions = await vault.listVersions(s.id); // newest first; the middle one is the v1-style record commit
    expect(versions[0].oid).toBe(v2);
    expect(versions.at(-1)!.oid).toBe(v1);
    expect(await filesAt(dir, v2!)).toContain(
      `specs/${s.id}/files/scripts/run.sh`,
    );
    expect(await filesAt(dir, v1Head)).toEqual(oldTree);
    expect(oldTree.some((f) => f.includes('/files/'))).toBe(false);
    expect(await vault.readVersion(s.id, v1)).toBe('# skill');
    const [cur] = await vault.currentVersions();
    expect(cur.files).toEqual({ 'scripts/run.sh': 'echo hi' });
  });

  describe('history for replay', () => {
    async function seeded() {
      const { dir, vault } = await fresh();
      const a = spec(1);
      const b = spec(2);
      await vault.save({
        spec: a,
        content: 'a1',
        files: { 'ref/x.md': 'x1' },
        at: at(1),
      });
      await vault.save({ spec: b, content: 'b1', at: at(2) });
      await vault.save({ spec: a, content: 'a2', at: at(3) });
      return { dir, vault, a, b };
    }

    it('changesSince(null) lists every version oldest first', async () => {
      const { vault, a, b } = await seeded();
      const changes = await vault.changesSince(null);
      expect(changes.map((c) => [c.meta.id, c.content])).toEqual([
        [a.id, 'a1'],
        [b.id, 'b1'],
        [a.id, 'a2'],
      ]);
      expect(changes[0].files).toEqual({ 'ref/x.md': 'x1' });
      expect(changes[1].files).toEqual({});
      expect(changes[2].files).toEqual({});
      expect(changes[0].at).toBe(at(1).toISOString());
      expect(changes[0].meta.files).toEqual(['ref/x.md']);
      expect(changes[2].oid).toBe(await vault.headOid());
    });

    it('changesSince(oid) lists only later versions', async () => {
      const { vault, a, b } = await seeded();
      const all = await vault.changesSince(null);
      const later = await vault.changesSince(all[0].oid);
      expect(later.map((c) => c.meta.id)).toEqual([b.id, a.id]);
      expect(await vault.changesSince(await vault.headOid())).toEqual([]);
    });

    it('a source-removed commit yields meta.sourceRemoved true with the same content', async () => {
      const { vault, a } = await seeded();
      await vault.setSourceRemoved(a.id, true, at(4));
      const changes = await vault.changesSince(null);
      const last = changes[changes.length - 1];
      expect(last.meta.sourceRemoved).toBe(true);
      expect(last.content).toBe('a2');
    });

    it('currentVersions lists each stored spec as of the head (or a given oid)', async () => {
      const { vault, a, b } = await seeded();
      const head = await vault.headOid();
      const cur = await vault.currentVersions();
      const byId = Object.fromEntries(cur.map((c) => [c.meta.id, c]));
      expect(Object.keys(byId).sort()).toEqual([a.id, b.id].sort());
      expect(byId[a.id].content).toBe('a2');
      expect(byId[a.id].files).toEqual({});
      expect(byId[a.id].oid).toBe(head);
      expect(byId[a.id].at).toBe(byId[a.id].meta.updatedAt);
      expect(byId[b.id].content).toBe('b1');
      const first = (await vault.changesSince(null))[0].oid;
      const old = await vault.currentVersions(first);
      expect(old.map((c) => [c.meta.id, c.content, c.files])).toEqual([
        [a.id, 'a1', { 'ref/x.md': 'x1' }],
      ]);
      expect(old[0].oid).toBe(first);
    });

    it('currentVersions is empty for a new vault', async () => {
      const { vault } = await fresh();
      expect(await vault.currentVersions()).toEqual([]);
    });

    it("[DEL-03] deleteSpec removes the spec's files in one commit and listSpecs no longer has it", async () => {
      const { dir, vault, a, b } = await seeded();
      const before = await vault.headOid();
      await vault.deleteSpec(a.id, at(5));
      const commits = await log(dir);
      expect(commits[1].oid).toBe(before);
      expect(commits[0].commit.message).toBe(
        `Deleted from Spec Vault\n\nspec: ${a.id}\n`,
      );
      expect(commits[0].commit.committer.timestamp).toBe(
        at(5).getTime() / 1000,
      );
      const files = await filesAt(dir, commits[0].oid);
      expect(files.filter((f) => f.startsWith(`specs/${a.id}/`))).toEqual([]);
      expect(files.some((f) => f.startsWith(`specs/${b.id}/`))).toBe(true);
      expect(existsSync(path.join(dir, 'specs', a.id))).toBe(false);
      expect((await vault.listSpecs()).map((s) => s.id)).toEqual([b.id]);
      expect(await vault.listVersions(a.id)).toEqual([]);
      expect(await vault.changesSince(before)).toEqual([]);
      expect((await vault.changesSince(null)).map((c) => c.content)).toEqual([
        'a1',
        'b1',
        'a2',
      ]);
      expect((await vault.currentVersions()).map((c) => c.meta.id)).toEqual([
        b.id,
      ]);
      await vault.deleteSpec(a.id, at(6)); // already gone: no commit
      expect((await log(dir))[0].oid).toBe(commits[0].oid);
    });

    it('[DEL-06] saving the same id after a delete shows the earlier versions and the new one', async () => {
      const { vault, a } = await seeded();
      await vault.deleteSpec(a.id, at(5));
      await vault.save({ spec: a, content: 'a3', at: at(6) });
      const v = await vault.listVersions(a.id);
      expect(v.map((x) => x.label)).toEqual([
        'Added from Claude Code',
        'Updated in Claude Code',
        'Added from Claude Code',
      ]);
      expect(await vault.readVersion(a.id, v[0].oid)).toBe('a3');
      expect(await vault.readVersion(a.id, v[2].oid)).toBe('a1');
      expect((await vault.listSpecs()).map((s) => s.id)).toContain(a.id);
    });

    it('unknown oid throws', async () => {
      const { vault } = await seeded();
      const oid = 'a'.repeat(40);
      await expect(vault.changesSince(oid)).rejects.toThrow(
        `vault history does not contain ${oid}`,
      );
    });
  });
});
