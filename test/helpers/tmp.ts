import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function makeTmpDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'spec-vault-test-'));
}

export async function writeAt(
  base: string,
  rel: string,
  content: string,
): Promise<string> {
  const abs = path.join(base, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content);
  return abs;
}
