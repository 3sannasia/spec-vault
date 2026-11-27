import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeTmpDir, writeAt } from '../helpers/tmp';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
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
  skill: false,
});

describe('extract', () => {
  it('[LIB-05] stores only the hooks section of settings.json', async () => {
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
      files: {},
      skipped: [],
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
    expect(await extract(spec(path.join(dir, 'gone.md'), false))).toEqual({
      kind: 'absent',
    });
  });

  it('markdown is kept as-is with LF line endings', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'a.md', 'a\r\nb');
    expect(await extract(spec(p, false))).toEqual({
      kind: 'ok',
      content: 'a\nb',
      files: {},
      skipped: [],
    });
  });

  it('other read errors are unreadable', async () => {
    const dir = await makeTmpDir();
    const p = path.join(dir, 'dir.md');
    await fs.mkdir(p);
    expect((await extract(spec(p, false))).kind).toBe('unreadable');
  });
});

const skillSpec = (p: string): FoundSpec => ({
  ...spec(p, false),
  type: 'workflow',
  skill: true,
});

describe('skill folder files', () => {
  it('[DISC-09] keeps text files, skips binary and large ones', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'skills/s/SKILL.md', '# s\r\n');
    await writeAt(dir, 'skills/s/scripts/check.sh', 'echo hi\r\n');
    await writeAt(dir, 'skills/s/templates/a.md', 'A');
    await writeFile(
      path.join(dir, 'skills/s/logo.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]),
    );
    await writeFile(path.join(dir, 'skills/s/big.txt'), 'a'.repeat(1_048_577));
    const r = await extract(skillSpec(p));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.content).toBe('# s\n');
    expect(Object.keys(r.files).sort()).toEqual([
      'scripts/check.sh',
      'templates/a.md',
    ]);
    expect(r.files['scripts/check.sh']).toBe('echo hi\n');
    expect(r.skipped).toEqual([
      { path: 'big.txt', reason: 'too-large' },
      { path: 'logo.png', reason: 'binary' },
    ]);
  });

  it('non-skills have no files', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'agents/a.md', 'x');
    await writeAt(dir, 'agents/b.md', 'y');
    expect(await extract(spec(p, false))).toEqual({
      kind: 'ok',
      content: 'x',
      files: {},
      skipped: [],
    });
  });
});

describe('skill folder edge cases', () => {
  it('does not follow symlink loops and handles deep folders', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'skills/s/SKILL.md', '# s');
    await symlink('.', path.join(dir, 'skills/s/loop'));
    let rel = 'skills/s';
    for (let i = 0; i < 40; i++) rel += `/d${i}`;
    await writeAt(dir, `${rel}/deep.txt`, 'deep');
    const start = Date.now();
    const r = await extract(skillSpec(p));
    expect(Date.now() - start).toBeLessThan(2000);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const keys = Object.keys(r.files);
    expect(keys).toHaveLength(1);
    expect(keys[0].endsWith('/deep.txt')).toBe(true);
    expect(keys.some((k) => k.startsWith('loop'))).toBe(false);
  });
});

describe('skill folder with a symlinked SKILL.md', () => {
  it('stores only the files of the skill folder itself', async () => {
    const dir = await makeTmpDir();
    const target = await writeAt(dir, 'elsewhere/real.md', '# real');
    await writeAt(dir, 'elsewhere/unrelated.txt', 'nope');
    await writeAt(dir, 'skills/s/notes.md', 'mine');
    const link = path.join(dir, 'skills/s/SKILL.md');
    await symlink(target, link);
    const r = await extract({ ...skillSpec(target), sourcePath: link });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.content).toBe('# real');
    expect(Object.keys(r.files)).toEqual(['notes.md']);
  });
});

describe('skill folders with repository data and packages', () => {
  it('[DISC-10] skips .git and node_modules and lists them as ignored folders', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'skills/s/SKILL.md', '# s');
    await writeAt(dir, 'skills/s/notes.md', 'mine');
    await writeAt(dir, 'skills/s/.git/HEAD', 'ref: refs/heads/main\n');
    await writeAt(dir, 'skills/s/.git/config', '[core]\n');
    await writeAt(dir, 'skills/s/node_modules/x/index.js', 'x');
    await writeAt(dir, 'skills/s/sub/.git', 'gitdir: ../.git/modules/sub\n');
    await writeAt(dir, 'skills/s/sub/a.md', 'a');
    const r = await extract(skillSpec(p));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(Object.keys(r.files).sort()).toEqual(['notes.md', 'sub/a.md']);
    expect(r.skipped).toEqual([
      { path: '.git', reason: 'ignored-folder' },
      { path: 'node_modules', reason: 'ignored-folder' },
      { path: 'sub/.git', reason: 'ignored-folder' },
    ]);
  });

  it('skips other spellings git refuses', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'skills/s/SKILL.md', '# s');
    await writeAt(dir, 'skills/s/.GIT. /HEAD', 'x');
    await writeAt(dir, 'skills/s/git~1/HEAD', 'x');
    const r = await extract(skillSpec(p));
    if (r.kind !== 'ok') throw new Error('not ok');
    expect(r.files).toEqual({});
    expect(r.skipped.map((f) => f.reason)).toEqual([
      'ignored-folder',
      'ignored-folder',
    ]);
  });

  it('[DISC-11] keeps at most 500 files and lists the rest as too many', async () => {
    const dir = await makeTmpDir();
    const p = await writeAt(dir, 'skills/s/SKILL.md', '# s');
    await mkdir(path.join(dir, 'skills/s/f'), { recursive: true });
    for (let i = 0; i < 501; i++) {
      await writeFile(
        path.join(dir, 'skills/s/f', `${String(i).padStart(3, '0')}.md`),
        `${i}`,
      );
    }
    const r = await extract(skillSpec(p));
    if (r.kind !== 'ok') throw new Error('not ok');
    expect(Object.keys(r.files)).toHaveLength(500);
    expect(r.skipped).toEqual([{ path: 'f/500.md', reason: 'too-many-files' }]);
  });
});
