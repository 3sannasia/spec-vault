import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Settings } from '../../src/main/settings';
import { makeTmpDir } from '../helpers/tmp';

async function file() {
  return path.join(await makeTmpDir(), 'settings.json');
}

describe('Settings', () => {
  it('starts empty when there is no file', async () => {
    expect((await Settings.load(await file())).addedFolders).toEqual([]);
  });

  it('adds folders once and persists them', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.addFolder('/fake/a');
    await s.addFolder('/fake/b');
    await s.addFolder('/fake/a');
    expect(s.addedFolders).toEqual(['/fake/a', '/fake/b']);
    expect((await Settings.load(f)).addedFolders).toEqual([
      '/fake/a',
      '/fake/b',
    ]);
    expect(JSON.parse(await readFile(f, 'utf8')).addedFolders).toEqual([
      '/fake/a',
      '/fake/b',
    ]);
  });

  it('removes a folder and persists it; removing an absent one does nothing', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.addFolder('/fake/a');
    await s.addFolder('/fake/b');
    await s.removeFolder('/fake/a');
    await s.removeFolder('/fake/zzz');
    expect(s.addedFolders).toEqual(['/fake/b']);
    expect((await Settings.load(f)).addedFolders).toEqual(['/fake/b']);
  });

  it('a corrupt or wrong-shaped file loads as empty', async () => {
    for (const body of ['{"addedFolders":', 'null', '{"addedFolders":5}']) {
      const f = await file();
      await writeFile(f, body);
      expect((await Settings.load(f)).addedFolders).toEqual([]);
    }
  });

  it('a failed write leaves the folder out, so a retry adds it', async () => {
    const dir = await makeTmpDir();
    const blocker = path.join(dir, 'blocker');
    await writeFile(blocker, 'a file where the settings folder should be');
    const f = path.join(blocker, 'settings.json');
    const s = await Settings.load(f);
    await expect(s.addFolder('/fake/a')).rejects.toThrow();
    expect(s.addedFolders).toEqual([]);
    await rm(blocker);
    await s.addFolder('/fake/a');
    expect(s.addedFolders).toEqual(['/fake/a']);
    expect((await Settings.load(f)).addedFolders).toEqual(['/fake/a']);
  });

  it('adding the same folder twice at once saves it once', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await Promise.all([s.addFolder('/fake/a'), s.addFolder('/fake/a')]);
    expect(s.addedFolders).toEqual(['/fake/a']);
    expect((await Settings.load(f)).addedFolders).toEqual(['/fake/a']);
  });

  it('macId persists across loads', async () => {
    const f = await file();
    const a = await Settings.load(f);
    expect(a.macId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await Settings.load(f)).macId).toBe(a.macId);
  });

  it('setLocked adds and removes once', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.setLocked('a', true);
    await s.setLocked('a', true);
    await s.setLocked('b', true);
    expect(s.lockedSpecs).toEqual(['a', 'b']);
    await s.setLocked('a', false);
    await s.setLocked('a', false);
    expect(s.lockedSpecs).toEqual(['b']);
    expect((await Settings.load(f)).lockedSpecs).toEqual(['b']);
  });

  it('[LOCK-15] unlocking a locked spec remembers it until clearUnlocked, and locking forgets it', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.unlockedSpecs).toEqual([]);
    await s.setLocked('a', false); // never locked: not an unlock
    expect(s.unlockedSpecs).toEqual([]);
    await s.setLocked('a', true);
    await s.setLocked('b', true);
    await s.setLocked('a', false);
    await s.setLocked('b', false);
    expect(s.unlockedSpecs).toEqual(['a', 'b']);
    expect((await Settings.load(f)).unlockedSpecs).toEqual(['a', 'b']);
    await s.setLocked('b', true);
    expect(s.unlockedSpecs).toEqual(['a']);
    await s.clearUnlocked(['a', 'z']);
    expect(s.unlockedSpecs).toEqual([]);
    expect((await Settings.load(f)).unlockedSpecs).toEqual([]);
    await writeFile(f, JSON.stringify({ unlockedSpecs: 3 }));
    expect((await Settings.load(f)).unlockedSpecs).toEqual([]);
  });

  it('aheadSpecs: missing is {}, setAhead and clearAhead persist', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.aheadSpecs).toEqual({});
    await s.setAhead('a', 'o1');
    await s.setAhead('b', 'o2');
    await s.setAhead('a', 'o3');
    expect((await Settings.load(f)).aheadSpecs).toEqual({ a: 'o3', b: 'o2' });
    await s.clearAhead(['a', 'zzz']);
    expect((await Settings.load(f)).aheadSpecs).toEqual({ b: 'o2' });
    await writeFile(f, JSON.stringify({ aheadSpecs: ['x'] }));
    expect((await Settings.load(f)).aheadSpecs).toEqual({});
    await writeFile(f, JSON.stringify({ aheadSpecs: { a: 1, b: 'o' } }));
    expect((await Settings.load(f)).aheadSpecs).toEqual({ b: 'o' });
  });

  it('setting lastPushedVaultOid to null forgets one-spec backups, unless asked to keep them', async () => {
    const f = await file();
    const s = await Settings.load(f);
    const g = {
      repo: 'o/r',
      cloneUrl: 'c',
      htmlUrl: 'h',
      auth: 'app' as const,
      lastPushedVaultOid: 'v1',
      lastPushedRemoteOid: 'r1',
      lastPushAt: null,
    };
    await s.setGithub(g);
    await s.setAhead('a', 'o1');
    await s.updateGithub({ lastPushedRemoteOid: 'r2' });
    expect(s.aheadSpecs).toEqual({ a: 'o1' });
    await s.updateGithub({ lastPushedVaultOid: null });
    expect((await Settings.load(f)).aheadSpecs).toEqual({});
    await s.setAhead('a', 'o1');
    await s.setGithub({ ...g, lastPushedVaultOid: null }, { keepAhead: true });
    expect(s.aheadSpecs).toEqual({ a: 'o1' });
    await s.setGithub({ ...g, lastPushedVaultOid: null });
    expect((await Settings.load(f)).aheadSpecs).toEqual({});
    await s.setAhead('a', 'o1');
    await s.setGithub(null);
    expect(s.aheadSpecs).toEqual({});
  });

  it('updateGithub can mark specs ahead in the same change', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.setGithub({
      repo: 'o/r',
      cloneUrl: 'c',
      htmlUrl: 'h',
      auth: 'app',
      lastPushedVaultOid: 'v1',
      lastPushedRemoteOid: 'r1',
      lastPushAt: null,
    });
    await s.setAhead('b', 'o0');
    await s.updateGithub(
      { lastPushedRemoteOid: 'r2' },
      { ids: ['a'], oid: 'o1' },
    );
    let saved = await Settings.load(f);
    expect(saved.github?.lastPushedRemoteOid).toBe('r2');
    expect(saved.aheadSpecs).toEqual({ a: 'o1', b: 'o0' });
    // A reset vault bookmark drops the earlier entries and keeps the new ones.
    await s.updateGithub(
      { lastPushedRemoteOid: 'r3', lastPushedVaultOid: null },
      { ids: ['a'], oid: 'o2' },
    );
    saved = await Settings.load(f);
    expect(saved.github?.lastPushedVaultOid).toBeNull();
    expect(saved.aheadSpecs).toEqual({ a: 'o2' });
  });

  it('[DEL-03] forgetSpec forgets a lock and an unlock', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.setLocked('a', true);
    await s.setLocked('b', true);
    await s.setLocked('b', false);
    await s.forgetSpec('a');
    await s.forgetSpec('b');
    const again = await Settings.load(f);
    expect(again.lockedSpecs).toEqual([]);
    expect(again.unlockedSpecs).toEqual([]);
  });

  it('closedFolders is null until first set', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.closedFolders).toBeNull();
    await s.setFolderOpen('removed', true);
    expect(s.closedFolders).toEqual([]);
  });

  it('setFolderOpen records closed keys', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.setFolderOpen('projects', false);
    await s.setFolderOpen('projects', false);
    await s.setFolderOpen('tool:Claude', false);
    expect(s.closedFolders).toEqual(['projects', 'tool:Claude']);
    await s.setFolderOpen('projects', true);
    expect(s.closedFolders).toEqual(['tool:Claude']);
    expect((await Settings.load(f)).closedFolders).toEqual(['tool:Claude']);
  });

  it('github round-trips and clears', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.github).toBeNull();
    const g = {
      repo: 'o/r',
      cloneUrl: 'https://github.com/o/r.git',
      htmlUrl: 'https://github.com/o/r',
      auth: 'app' as const,
      lastPushedVaultOid: null,
      lastPushedRemoteOid: null,
      lastPushAt: null,
    };
    await s.setGithub(g);
    expect((await Settings.load(f)).github).toEqual(g);
    await s.updateGithub({ lastPushAt: 'now', lastPushedVaultOid: 'abc' });
    expect((await Settings.load(f)).github).toEqual({
      ...g,
      lastPushAt: 'now',
      lastPushedVaultOid: 'abc',
    });
    await s.updateGithub({ auth: 'token' });
    expect(s.github?.auth).toBe('token');
    await s.setGithub(null);
    expect(s.github).toBeNull();
    expect((await Settings.load(f)).github).toBeNull();
    await s.updateGithub({ auth: 'app' });
    expect(s.github).toBeNull();
  });

  it('[VIEW-06] historyOpen defaults to true and is remembered', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.historyOpen).toBe(true);
    await s.setHistoryPanel({ open: false });
    expect(s.historyOpen).toBe(false);
    expect((await Settings.load(f)).historyOpen).toBe(false);
  });

  it('[VIEW-10] historyWidth defaults to 200, is clamped and remembered', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.historyWidth).toBe(200);
    await s.setHistoryPanel({ width: 50 });
    expect(s.historyWidth).toBe(120);
    await s.setHistoryPanel({ width: 999 });
    expect(s.historyWidth).toBe(420);
    await s.setHistoryPanel({ width: 250.6 });
    expect(s.historyWidth).toBe(251);
    expect(s.historyOpen).toBe(true);
    expect((await Settings.load(f)).historyWidth).toBe(251);
  });

  it('sidebarWidth defaults to 260 and clamps to 200-420', async () => {
    const f = await file();
    const s = await Settings.load(f);
    expect(s.sidebarWidth).toBe(260);
    await s.setSidebarWidth(100);
    expect(s.sidebarWidth).toBe(200);
    await s.setSidebarWidth(999);
    expect(s.sidebarWidth).toBe(420);
    await s.setSidebarWidth(300.6);
    expect(s.sidebarWidth).toBe(301);
    expect((await Settings.load(f)).sidebarWidth).toBe(301);
  });

  it('v1 settings file loads with defaults', async () => {
    const f = await file();
    await writeFile(f, '{"addedFolders":["/p"]}');
    const s = await Settings.load(f);
    expect(s.addedFolders).toEqual(['/p']);
    expect(s.lockedSpecs).toEqual([]);
    expect(s.closedFolders).toBeNull();
    expect(s.github).toBeNull();
    expect(s.sidebarWidth).toBe(260);
    expect(s.macId).toBeTruthy();
  });

  it('chooseFiles merges ticks and skips and survives a reload', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.setFolderChoice('/fake/a', {
      included: ['a.md'],
      skipped: ['README.md'],
    });
    const result = await s.chooseFiles('/fake/a', ['README.md'], ['a.md']);
    expect(result).toEqual({ included: ['README.md'], skipped: ['a.md'] });
    expect(s.folderChoices['/fake/a']).toEqual(result);
    expect((await Settings.load(f)).folderChoices['/fake/a']).toEqual({
      included: ['README.md'],
      skipped: ['a.md'],
    });
  });

  it('chooseFiles creates a choice when there is none, sorted and unique', async () => {
    const f = await file();
    const s = await Settings.load(f);
    const result = await s.chooseFiles(
      '/fake/a',
      ['z.md', 'a.md', 'z.md'],
      ['m.md'],
    );
    expect(result).toEqual({ included: ['a.md', 'z.md'], skipped: ['m.md'] });
  });

  it('[PICK-19] removing a folder forgets its choice', async () => {
    const f = await file();
    const s = await Settings.load(f);
    await s.addFolder('/fake/a');
    await s.chooseFiles('/fake/a', [], ['README.md']);
    await s.removeFolder('/fake/a');
    expect(s.folderChoices['/fake/a']).toBeUndefined();
    expect((await Settings.load(f)).folderChoices['/fake/a']).toBeUndefined();
  });

  it('ignores a malformed folderFiles entry', async () => {
    const f = await file();
    await writeFile(
      f,
      JSON.stringify({
        folderFiles: { '/x': 3, '/y': { included: ['a.md', 4] } },
      }),
    );
    expect((await Settings.load(f)).folderChoices).toEqual({
      '/y': { included: ['a.md'], skipped: [] },
    });
  });

  it('wrong-typed fields fall back to defaults', async () => {
    const f = await file();
    await writeFile(
      f,
      JSON.stringify({
        lockedSpecs: 5,
        closedFolders: 'x',
        github: { repo: 1 },
        sidebarWidth: 'wide',
        macId: 7,
      }),
    );
    const s = await Settings.load(f);
    expect(s.lockedSpecs).toEqual([]);
    expect(s.closedFolders).toBeNull();
    expect(s.github).toBeNull();
    expect(s.sidebarWidth).toBe(260);
    expect(typeof s.macId).toBe('string');
  });
});
