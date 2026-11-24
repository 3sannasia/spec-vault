import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import git from 'isomorphic-git';
import { describe, expect, it } from 'vitest';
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
});
