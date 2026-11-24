import { existsSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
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
  return vi.spyOn(git, 'commit').mockImplementationOnce(async () => {
    throw new Error('disk full');
  }).mockImplementation(real);
}

const filesAt = async (dir: string, oid: string) => git.listFiles({ fs, dir, ref: oid });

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
    expect(await vault.save({ spec: s, content: 'a', secretsHidden: false, at: at(1) })).toBeTruthy();
    const v = await vault.listVersions(s.id);
    expect(v).toHaveLength(1);
    expect(v[0].label).toBe('Added from Claude Code');
    expect(v[0].at).toBe(at(1).toISOString());
  });

  it('unchanged content makes no version', async () => {
    const { dir, vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', secretsHidden: false, at: at(1) });
    const n = (await log(dir)).length;
    expect(await vault.save({ spec: s, content: 'a', secretsHidden: false, at: at(2) })).toBeNull();
    expect((await log(dir)).length).toBe(n);
  });

  it('changed content makes a new version', async () => {
    const { vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'one', secretsHidden: false, at: at(1) });
    await vault.save({ spec: s, content: 'two', secretsHidden: true, at: at(2) });
    const v = await vault.listVersions(s.id);
    expect(v.map((x) => x.label)).toEqual(['Updated in Claude Code', 'Added from Claude Code']);
    expect(await vault.readVersion(s.id, v[0].oid)).toBe('two');
    expect(await vault.readVersion(s.id, v[1].oid)).toBe('one');
    const [stored] = await vault.listSpecs();
    expect(stored.secretsHidden).toBe(true);
    expect(stored.updatedAt).toBe(at(2).toISOString());
  });

  it('source removed is not a version, and save restores it', async () => {
    const { dir, vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', secretsHidden: false, at: at(1) });
    await vault.setSourceRemoved(s.id, true, at(2));
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(true);
    expect(await vault.listVersions(s.id)).toHaveLength(1);
    const n = (await log(dir)).length;
    await vault.setSourceRemoved(s.id, true, at(3));
    await vault.setSourceRemoved('nope', true, at(3));
    expect((await log(dir)).length).toBe(n);
    await vault.save({ spec: s, content: 'b', secretsHidden: false, at: at(4) });
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(false);
    expect(await vault.listVersions(s.id)).toHaveLength(2);
  });

  it('concurrent saves are serialized', async () => {
    const { dir, vault } = await fresh();
    const r = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        vault.save({ spec: spec(i), content: `c${i}`, secretsHidden: false, at: at(i) }),
      ),
    );
    expect(r.every(Boolean)).toBe(true);
    expect(await vault.listSpecs()).toHaveLength(20);
    expect(await log(dir)).toHaveLength(21);
  });

  it('keeps working after a failed operation', async () => {
    const { vault } = await fresh();
    const bad = vault.save({ spec: spec(1), content: 'x', secretsHidden: false, at: new Date('nope') });
    await expect(bad).rejects.toThrow();
    expect(await vault.save({ spec: spec(2), content: 'y', secretsHidden: false, at: at(1) })).toBeTruthy();
  });

  it('a failed commit does not lose that version', async () => {
    const { dir, vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'one', secretsHidden: false, at: at(1) });
    failNextCommit();
    await expect(vault.save({ spec: s, content: 'two', secretsHidden: false, at: at(2) })).rejects.toThrow('disk full');
    // The retry with the same content still makes the version.
    expect(await vault.save({ spec: s, content: 'two', secretsHidden: false, at: at(3) })).toBeTruthy();
    const v = await vault.listVersions(s.id);
    expect(v).toHaveLength(2);
    expect(await vault.readVersion(s.id, v[0].oid)).toBe('two');
    expect((await log(dir)).length).toBe(3);
  });

  it('a failed first save leaves nothing behind for the next commit', async () => {
    const { dir, vault } = await fresh();
    failNextCommit();
    await expect(vault.save({ spec: spec(1), content: 'x', secretsHidden: false, at: at(1) })).rejects.toThrow();
    expect(await vault.listSpecs()).toEqual([]);
    const oid = await vault.save({ spec: spec(2), content: 'y', secretsHidden: false, at: at(2) });
    expect((await filesAt(dir, oid!)).filter((f) => f.startsWith('specs/'))).toEqual([
      `specs/${spec(2).id}/meta.json`,
      `specs/${spec(2).id}/spec.md`,
    ]);
    expect(await vault.save({ spec: spec(1), content: 'x', secretsHidden: false, at: at(3) })).toBeTruthy();
    expect(await vault.listVersions(spec(1).id)).toHaveLength(1);
  });

  it('a failed source-removed commit is retried', async () => {
    const { vault } = await fresh();
    const s = spec();
    await vault.save({ spec: s, content: 'a', secretsHidden: false, at: at(1) });
    failNextCommit();
    await expect(vault.setSourceRemoved(s.id, true, at(2))).rejects.toThrow('disk full');
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(false);
    await vault.setSourceRemoved(s.id, true, at(3));
    expect((await vault.listSpecs())[0].sourceRemoved).toBe(true);
  });

  it('skips a corrupt meta.json and reports it', async () => {
    const { dir, vault } = await fresh();
    await vault.save({ spec: spec(1), content: 'a', secretsHidden: false, at: at(1) });
    await vault.save({ spec: spec(2), content: 'b', secretsHidden: false, at: at(2) });
    await writeFile(path.join(dir, 'specs', spec(1).id, 'meta.json'), '{"id":');
    await writeFile(path.join(dir, 'specs', '.DS_Store'), 'x');
    expect((await vault.listSpecs()).map((s) => s.id)).toEqual([spec(2).id]);
    expect(vault.unreadableSpecs()).toEqual([spec(1).id]);
    // Saving it again repairs the record.
    expect(await vault.save({ spec: spec(1), content: 'a', secretsHidden: false, at: at(3) })).toBeNull();
    expect(await vault.listSpecs()).toHaveLength(2);
    expect(vault.unreadableSpecs()).toEqual([]);
  });

  it('refuses a marked vault whose history is missing', async () => {
    const { dir } = await fresh();
    await rm(path.join(dir, '.git'), { recursive: true, force: true });
    await expect(Vault.open(dir)).rejects.toThrow(`${dir} is a Spec Vault but its history (.git) is missing or damaged`);
  });
});
