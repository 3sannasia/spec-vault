import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TokenStore } from '../../src/main/github/tokenStore';
import { makeTmpDir } from '../helpers/tmp';

const crypto = {
  encrypt: async (s: string) => Buffer.from(s.split('').reverse().join('')),
  decrypt: async (b: Buffer) => b.toString().split('').reverse().join(''),
};

describe('TokenStore', () => {
  it('returns null when nothing is saved', async () => {
    const f = path.join(await makeTmpDir(), 'github-token.bin');
    expect(await new TokenStore(f, crypto).load()).toBeNull();
  });

  it('[SAFE-01] round-trips through the crypto stub and clear deletes the file', async () => {
    const f = path.join(await makeTmpDir(), 'github-token.bin');
    const s = new TokenStore(f, crypto);
    await s.save('ghu_secret');
    expect((await readFile(f)).toString()).not.toContain('ghu_secret');
    expect(await new TokenStore(f, crypto).load()).toBe('ghu_secret');
    await s.clear();
    expect(existsSync(f)).toBe(false);
    expect(await s.load()).toBeNull();
    await s.clear();
  });

  it('treats an undecryptable file as no token', async () => {
    const f = path.join(await makeTmpDir(), 'github-token.bin');
    await new TokenStore(f, crypto).save('x');
    const bad = {
      ...crypto,
      decrypt: async () => {
        throw new Error('nope');
      },
    };
    expect(await new TokenStore(f, bad).load()).toBeNull();
  });
});
