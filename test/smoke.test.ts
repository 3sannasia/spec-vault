import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { makeTmpDir, writeAt } from './helpers/tmp';

test('arithmetic works', () => {
  expect(1 + 1).toBe(2);
});

test('writeAt creates parent dirs and a readable file', async () => {
  const file = await writeAt(await makeTmpDir(), 'a/b.txt', 'x');
  expect(await readFile(file, 'utf8')).toBe('x');
});
