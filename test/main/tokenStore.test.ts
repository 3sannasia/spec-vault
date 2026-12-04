import { existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { plainTokenFile, TokenStore } from '../../src/main/github/tokenStore';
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

  it('[SAFE-01] keeps the token in a file only this Mac account can read, with no Keychain', async () => {
    const f = path.join(await makeTmpDir(), 'github-token.bin');
    await new TokenStore(f, plainTokenFile).save('github_pat_secret');
    expect((await stat(f)).mode & 0o777).toBe(0o600);
    expect(await new TokenStore(f, plainTokenFile).load()).toBe(
      'github_pat_secret',
    );
  });

  it('[SAFE-01] treats a token locked with the old Keychain key as no token', async () => {
    const f = path.join(await makeTmpDir(), 'github-token.bin');
    await writeFile(
      f,
      Buffer.concat([Buffer.from('v10'), Buffer.from([0x8f, 0x01, 0xfe])]),
    );
    expect(await new TokenStore(f, plainTokenFile).load()).toBeNull();
  });
});
