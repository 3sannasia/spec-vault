import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface TokenCrypto {
  encrypt(s: string): Promise<Buffer>;
  decrypt(b: Buffer): Promise<string>;
}

/**
 * The token as plain text in a file only this Mac account can read (the store writes it 600).
 * No Keychain: macOS asked for the Mac's password after every update of the unsigned app.
 * A file an older version locked with the Keychain key starts with "v10" or "v11", which no
 * GitHub token does, so it reads as no token and the user connects once more.
 */
export const plainTokenFile: TokenCrypto = {
  encrypt: async (s) => Buffer.from(s, 'utf8'),
  decrypt: async (b) => {
    if (/^v1[01]/.test(b.subarray(0, 3).toString('latin1')))
      throw new Error('Saved by an older version with the Keychain');
    return b.toString('utf8');
  },
};

/** Keeps the GitHub token on disk. The caller picks the file and how it is written. */
export class TokenStore {
  constructor(
    private readonly file: string,
    private readonly crypto: TokenCrypto,
  ) {}

  async load(): Promise<string | null> {
    let bytes: Buffer;
    try {
      bytes = await readFile(this.file);
    } catch {
      return null;
    }
    try {
      return await this.crypto.decrypt(bytes);
    } catch {
      return null;
    }
  }

  async save(token: string): Promise<void> {
    const bytes = await this.crypto.encrypt(token);
    await mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${randomUUID()}.tmp`;
    await writeFile(tmp, bytes, { mode: 0o600 });
    await rename(tmp, this.file);
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
