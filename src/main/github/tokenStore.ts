import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface TokenCrypto {
  encrypt(s: string): Promise<Buffer>;
  decrypt(b: Buffer): Promise<string>;
}

/** Keeps the GitHub token encrypted on disk. The caller picks the file and the crypto. */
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
