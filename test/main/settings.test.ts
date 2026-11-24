import { readFile, writeFile } from 'node:fs/promises';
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
});
