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
    expect((await Settings.load(f)).addedFolders).toEqual(['/fake/a', '/fake/b']);
    expect(JSON.parse(await readFile(f, 'utf8'))).toEqual({ addedFolders: ['/fake/a', '/fake/b'] });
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
});
