import { describe, expect, it } from 'vitest';
import {
  automaticNote,
  isMarkdownName,
  markdownSpecName,
  startsUnticked,
} from '../../src/shared/folderFiles';

describe('folder file rules', () => {
  it('[PICK-02] README, CHANGELOG, LICENSE, CONTRIBUTING and CODE_OF_CONDUCT start unticked at any depth or case', () => {
    for (const p of [
      'README.md',
      'docs/changelog.md',
      'a/b/LICENSE.mdc',
      'Contributing.md',
      'CODE_OF_CONDUCT.MD',
    ])
      expect(startsUnticked(p)).toBe(true);
    for (const p of [
      'daily/news-digest.md',
      'readme-notes.md',
      'weekly/recap.mdc',
    ])
      expect(startsUnticked(p)).toBe(false);
  });

  it('isMarkdownName takes .md and .mdc in any case only', () => {
    expect(['a.md', 'b.MDC', 'c.Md'].every(isMarkdownName)).toBe(true);
    expect(['a.txt', 'a.markdown', 'md', 'a.md.bak'].some(isMarkdownName)).toBe(
      false,
    );
  });

  it('[PICK-15] markdownSpecName drops the extension and keeps the folder part', () => {
    expect(markdownSpecName('daily/news-digest.md')).toBe('daily/news-digest');
  });

  it('[PICK-13] automaticNote counts and names the tools', () => {
    expect(automaticNote(2, ['Claude Code'])).toBe(
      '2 specs from Claude Code are added automatically.',
    );
    expect(automaticNote(1, ['Cursor'])).toBe(
      '1 spec from Cursor is added automatically.',
    );
    expect(automaticNote(3, ['Claude Code', 'Cursor'])).toBe(
      '3 specs from Claude Code, Cursor are added automatically.',
    );
  });
});
