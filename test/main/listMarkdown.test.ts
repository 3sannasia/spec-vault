import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeTmpDir, writeAt } from '../helpers/tmp';
import { listMarkdown, toolSpecsIn } from '../../src/main/sources/folderFiles';
import type { Root } from '../../src/shared/types';

const projectRoot = (p: string): Root => ({
  path: p,
  scope: 'project',
  userAdded: true,
});

describe('listMarkdown', () => {
  it('[PICK-01] lists .md and .mdc below the folder and skips dot-folders, node_modules and files over 1 MB', async () => {
    const dir = await makeTmpDir();
    await writeAt(dir, 'daily/news-digest.md', 'x');
    await writeAt(dir, 'weekly/recap.mdc', 'x');
    await writeAt(dir, 'README.md', 'x');
    await writeAt(dir, '.notes/x.md', 'x');
    await writeAt(dir, 'node_modules/a/b.md', 'x');
    await writeAt(dir, 'big.md', 'a'.repeat(1_048_577));
    await writeAt(dir, 'exact.md', 'a'.repeat(1_048_576));
    await writeAt(dir, 'notes.txt', 'x');
    const { files, truncated } = await listMarkdown(projectRoot(dir), []);
    expect(files).toEqual([
      'README.md',
      'daily/news-digest.md',
      'exact.md',
      'weekly/recap.mdc',
    ]);
    expect(truncated).toBe(false);
  });

  it('[PICK-06] leaves out files a known tool finds', async () => {
    const dir = await makeTmpDir();
    await writeAt(dir, 'CLAUDE.md', 'x');
    await writeAt(dir, '.claude/commands/review.md', 'x');
    await writeAt(dir, 'docs/plan.md', 'x');
    const root = projectRoot(dir);
    expect((await listMarkdown(root, [])).files).toEqual(['docs/plan.md']);
    expect(await toolSpecsIn(root)).toEqual({
      count: 2,
      tools: ['Claude Code'],
    });
  });

  it('[PICK-20] leaves out files inside another added folder, and lists at most 500', async () => {
    const dir = await makeTmpDir();
    await writeAt(dir, 'notes/grok/a.md', 'x');
    await writeAt(dir, 'notes/b.md', 'x');
    const notes = path.join(dir, 'notes');
    const r = await listMarkdown(projectRoot(notes), [
      path.join(notes, 'grok'),
    ]);
    expect(r.files).toEqual(['b.md']);

    const big = await makeTmpDir();
    for (let i = 0; i < 600; i++)
      await writeAt(big, `f${String(i).padStart(3, '0')}.md`, 'x');
    const cut = await listMarkdown(projectRoot(big), []);
    expect(cut.files).toHaveLength(500);
    expect(cut.files[499]).toBe('f499.md');
    expect(cut.truncated).toBe(true);
  });

  it('stops on a symlink loop and does not follow linked folders', async () => {
    const dir = await makeTmpDir();
    const elsewhere = await makeTmpDir();
    await writeAt(elsewhere, 'x.md', 'x');
    await writeAt(dir, 'a/keep.md', 'x');
    await fs.symlink('..', path.join(dir, 'a', 'loop'));
    await fs.symlink(elsewhere, path.join(dir, 'b'));
    const { files } = await listMarkdown(projectRoot(dir), []);
    expect(files).toEqual(['a/keep.md']);
    expect(files.some((f) => f.includes('loop/') || f.startsWith('b/'))).toBe(
      false,
    );
  });

  it.skipIf(process.getuid?.() === 0)(
    'skips an unreadable folder and keeps listing',
    async () => {
      const dir = await makeTmpDir();
      await writeAt(dir, 'ok.md', 'x');
      await writeAt(dir, 'locked/hidden.md', 'x');
      const locked = path.join(dir, 'locked');
      await fs.chmod(locked, 0o000);
      try {
        expect((await listMarkdown(projectRoot(dir), [])).files).toEqual([
          'ok.md',
        ]);
      } finally {
        await fs.chmod(locked, 0o755);
      }
    },
  );
});
