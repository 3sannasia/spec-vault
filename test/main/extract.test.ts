import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeTmpDir, writeAt } from '../helpers/tmp';
import { extract } from '../../src/main/sources/extract';
import type { FoundSpec } from '../../src/shared/types';

const spec = (p: string, hooksOnly: boolean): FoundSpec => ({
  id: '0123456789abcdef',
  sourcePath: p,
  resolvedPath: p,
  rootPath: path.dirname(p),
  tool: 'Claude Code',
  type: hooksOnly ? 'hooks' : 'instruction',
  format: hooksOnly ? 'json' : 'markdown',
  name: path.basename(p),
  hooksOnly,
  alsoUsedBy: [],
  libraryRel: 'x',
});

describe('extract', () => {
  it('stores only the hooks section of settings.json', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(
      dir,
      'settings.json',
      '{"model":"x","env":{"A":"1"},"hooks":{"PostToolUse":[]}}',
    );
    const r = await extract(spec(p, true));
    expect(r).toEqual({
      kind: 'ok',
      content: '{\n  "hooks": {\n    "PostToolUse": []\n  }\n}\n',
    });
  });

  it('no hooks key is absent', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'settings.json', '{"model":"x"}');
    expect(await extract(spec(p, true))).toEqual({ kind: 'absent' });
  });

  it('non-object JSON for a hooksOnly file is absent', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'settings.json', '[1,2]');
    expect(await extract(spec(p, true))).toEqual({ kind: 'absent' });
    const q = await writeAt(dir, 'null.json', 'null');
    expect(await extract(spec(q, true))).toEqual({ kind: 'absent' });
  });

  it('half-written JSON is unreadable, not absent', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'settings.json', '{"hooks": {');
    expect((await extract(spec(p, true))).kind).toBe('unreadable');
  });

  it('deleted file is absent', async () => {
    const dir = await makeTmpDir();
    expect(await extract(spec(path.join(dir, 'gone.md'), false))).toEqual({ kind: 'absent' });
  });

  it('markdown is kept as-is with LF line endings', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'a.md', 'a\r\nb');
    expect(await extract(spec(p, false))).toEqual({ kind: 'ok', content: 'a\nb' });
  });

  it('other read errors are unreadable', async () => {
    const dir = await makeTmpDir();
    const p = path.join(dir, 'dir.md');
    await fs.mkdir(p);
    expect((await extract(spec(p, false))).kind).toBe('unreadable');
  });
});
