import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReadState } from '../../src/main/state/readState';
import { makeTmpDir } from '../helpers/tmp';

async function file() {
  return path.join(await makeTmpDir(), 'read-state.json');
}

describe('ReadState', () => {
  it('a spec never seen is unread', async () => {
    const rs = await ReadState.load(await file());
    expect(rs.isUnread('a', 'h1')).toBe(true);
  });

  it('markSeen clears the dot until the content changes', async () => {
    const rs = await ReadState.load(await file());
    await rs.markSeen('a', 'h1');
    expect(rs.isUnread('a', 'h1')).toBe(false);
    expect(rs.isUnread('a', 'h2')).toBe(true);
  });

  it('persists across load', async () => {
    const f = await file();
    const rs = await ReadState.load(f);
    await rs.markSeen('a', 'h1');
    const again = await ReadState.load(f);
    expect(again.isUnread('a', 'h1')).toBe(false);
    expect(JSON.parse(await readFile(f, 'utf8'))).toEqual({
      seen: { a: 'h1' },
    });
  });

  it('a corrupt file loads as empty', async () => {
    const f = await file();
    await writeFile(f, '{"seen":');
    const rs = await ReadState.load(f);
    expect(rs.isUnread('a', 'h1')).toBe(true);
  });

  it('a wrong-shaped file loads as empty', async () => {
    for (const body of ['{"seen": 5}', '[]', 'null', '{"seen":{"a":3}}']) {
      const f = await file();
      await writeFile(f, body);
      const rs = await ReadState.load(f);
      expect(rs.isUnread('a', 'h1')).toBe(true);
    }
  });

  it('markAllSeen records every entry', async () => {
    const f = await file();
    const rs = await ReadState.load(f);
    await rs.markAllSeen([
      { id: 'a', contentHash: '1' },
      { id: 'b', contentHash: '2' },
    ]);
    const again = await ReadState.load(f);
    expect(again.isUnread('a', '1')).toBe(false);
    expect(again.isUnread('b', '2')).toBe(false);
  });

  it('concurrent markSeen calls lose nothing and leave no temp files', async () => {
    const f = await file();
    const rs = await ReadState.load(f);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => rs.markSeen(`id${i}`, `h${i}`)),
    );
    const again = await ReadState.load(f);
    for (let i = 0; i < 20; i++)
      expect(again.isUnread(`id${i}`, `h${i}`)).toBe(false);
    expect(await readdir(path.dirname(f))).toEqual(['read-state.json']);
  });
});
