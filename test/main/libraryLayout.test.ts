import { describe, expect, it } from 'vitest';
import { assignPath, basePath, toolSlug } from '../../src/main/library/layout';
import type { StoredSpec } from '../../src/shared/types';

const USER = '/Users/me';

function meta(over: Partial<StoredSpec>): StoredSpec {
  return {
    id: 'a',
    name: 'review',
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `${USER}/.claude/commands/review.md`,
    resolvedPath: `${USER}/.claude/commands/review.md`,
    rootPath: USER,
    sourceRemoved: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    contentHash: 'h',
    alsoUsedBy: [],
    libraryRel: 'commands/review.md',
    files: [],
    skipped: [],
    ...over,
  };
}

describe('toolSlug', () => {
  it('lowercases and hyphenates tool names', () => {
    expect(toolSlug('Claude Code')).toBe('claude-code');
    expect(toolSlug('Codex')).toBe('codex');
    expect(toolSlug('Cursor')).toBe('cursor');
    expect(toolSlug('Devin')).toBe('devin');
  });
});

describe('basePath', () => {
  it('puts a user command under its tool', () => {
    expect(basePath(meta({}), USER, {})).toBe('claude-code/commands/review.md');
  });

  it('puts a project CLAUDE.md under projects/<folder>', () => {
    const m = meta({
      rootPath: '/x/my-app',
      sourcePath: '/x/my-app/CLAUDE.md',
      libraryRel: 'CLAUDE.md',
      type: 'instruction',
    });
    expect(basePath(m, USER, {})).toBe('projects/my-app/claude-code/CLAUDE.md');
  });

  it('puts a removed skill folder under no-longer-in-use', () => {
    const m = meta({
      tool: 'Codex',
      sourcePath: `${USER}/.agents/skills/deploy/SKILL.md`,
      libraryRel: 'skills/deploy/SKILL.md',
      sourceRemoved: true,
    });
    expect(basePath(m, USER, {})).toBe('no-longer-in-use/codex/skills/deploy');
  });

  it('derives libraryRel for older metas that lack it', () => {
    const m = meta({ libraryRel: '' });
    expect(basePath(m, USER, {})).toBe('claude-code/commands/review.md');
  });

  it('collision suffix is stable', () => {
    const names: Record<string, string> = {};
    const a = meta({
      id: 'a',
      rootPath: '/one/my-app',
      sourcePath: '/one/my-app/CLAUDE.md',
      libraryRel: 'CLAUDE.md',
    });
    const b = meta({
      id: 'b',
      rootPath: '/two/my-app',
      sourcePath: '/two/my-app/CLAUDE.md',
      libraryRel: 'CLAUDE.md',
    });
    expect(basePath(a, USER, names)).toBe(
      'projects/my-app/claude-code/CLAUDE.md',
    );
    expect(basePath(b, USER, names)).toBe(
      'projects/my-app-2/claude-code/CLAUDE.md',
    );
    // saved in the marker and read back: same answers, in either order
    const saved = JSON.parse(JSON.stringify(names)) as Record<string, string>;
    expect(basePath(b, USER, saved)).toBe(
      'projects/my-app-2/claude-code/CLAUDE.md',
    );
    expect(basePath(a, USER, saved)).toBe(
      'projects/my-app/claude-code/CLAUDE.md',
    );
  });
});

describe('assignPath', () => {
  it('uses the base when free', () => {
    expect(assignPath('a', 'claude-code/commands/review.md', {})).toBe(
      'claude-code/commands/review.md',
    );
  });

  it('suffixes the name before the extension on collision', () => {
    const taken = {
      b: 'claude-code/commands/review.md',
      c: 'claude-code/commands/review-2.md',
    };
    expect(assignPath('a', 'claude-code/commands/review.md', taken)).toBe(
      'claude-code/commands/review-3.md',
    );
    expect(
      assignPath('a', 'codex/skills/deploy', { b: 'codex/skills/deploy' }),
    ).toBe('codex/skills/deploy-2');
  });

  it('keeps an id’s existing path for the same base, and recomputes for a new base', () => {
    const taken = {
      b: 'claude-code/commands/review.md',
      a: 'claude-code/commands/review-2.md',
    };
    expect(assignPath('a', 'claude-code/commands/review.md', taken)).toBe(
      'claude-code/commands/review-2.md',
    );
    expect(
      assignPath('a', 'no-longer-in-use/claude-code/commands/review.md', taken),
    ).toBe('no-longer-in-use/claude-code/commands/review.md');
  });
  it('[LIB-02] treats names that differ only in case as the same (APFS)', () => {
    const names: Record<string, string> = {};
    const a = basePath(
      meta({
        id: 'a',
        rootPath: '/a/MyApp',
        sourcePath: '/a/MyApp/CLAUDE.md',
        libraryRel: 'CLAUDE.md',
      }),
      USER,
      names,
    );
    const b = basePath(
      meta({
        id: 'b',
        rootPath: '/b/myapp',
        sourcePath: '/b/myapp/CLAUDE.md',
        libraryRel: 'CLAUDE.md',
      }),
      USER,
      names,
    );
    expect(a).toBe('projects/MyApp/claude-code/CLAUDE.md');
    expect(b).toBe('projects/myapp-2/claude-code/CLAUDE.md');
    expect(
      assignPath('x', 'claude-code/commands/review.md', {
        y: 'claude-code/commands/Review.md',
      }),
    ).toBe('claude-code/commands/review-2.md');
  });
});
