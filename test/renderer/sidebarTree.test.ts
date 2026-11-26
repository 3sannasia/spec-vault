import { describe, expect, it } from 'vitest';
import { buildTree } from '../../src/renderer/lib/sidebarTree';
import type { SpecSummary } from '../../src/shared/types';

function spec(id: string, over: Partial<SpecSummary> = {}): SpecSummary {
  return {
    id,
    name: id,
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `/home/${id}.md`,
    resolvedPath: `/home/${id}.md`,
    rootPath: '/home',
    sourceRemoved: false,
    updatedAt: '2026-11-20T10:00:00.000Z',
    contentHash: `h-${id}`,
    unread: false,
    scope: 'user',
    syncStatus: 'none',
    removing: false,
    githubUrl: null,
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
    ...over,
  };
}

describe('buildTree', () => {
  it('groups by tool then type', () => {
    const tree = buildTree([
      spec('b', { tool: 'Codex', type: 'instruction' }),
      spec('z-review', { type: 'workflow' }),
      spec('a-review', { type: 'workflow' }),
      spec('rules', { type: 'instruction' }),
      spec('k', { tool: 'Devin' }),
    ]);
    expect(tree.map((f) => f.key)).toEqual(['tool:Claude Code', 'tool:Codex', 'tool:Devin']);
    const cc = tree[0];
    expect(cc.tool).toBe('Claude Code');
    expect(cc.children.map((c) => [c.key, c.label])).toEqual([
      ['type:Claude Code/workflow', 'Slash workflows'],
      ['type:Claude Code/instruction', 'Instructions'],
    ]);
    expect(cc.children[0].specs.map((s) => s.id)).toEqual(['a-review', 'z-review']);
  });

  it('puts project specs under their project folder and removed specs last', () => {
    const tree = buildTree([
      spec('u'),
      spec('p2', { scope: 'project', rootPath: '/work/my-app', name: 'b' }),
      spec('p1', { scope: 'project', rootPath: '/work/my-app', name: 'a', tool: 'Cursor' }),
      spec('q', { scope: 'project', rootPath: '/work/docs-site' }),
      spec('gone', { sourceRemoved: true }),
      spec('gone2', { sourceRemoved: true, scope: 'project', rootPath: '/work/my-app' }),
    ]);
    expect(tree.map((f) => f.key)).toEqual(['tool:Claude Code', 'projects', 'removed']);
    const projects = tree[1];
    expect(projects.tool).toBeNull();
    expect(projects.children.map((c) => [c.key, c.label])).toEqual([
      ['project:/work/docs-site', 'docs-site'],
      ['project:/work/my-app', 'my-app'],
    ]);
    expect(projects.children[1].specs.map((s) => s.id)).toEqual(['p1', 'p2']);
    expect(tree[2].label).toBe('No longer in use');
    expect(tree[2].children).toEqual([]);
    expect(tree[2].specs.map((s) => s.id).sort()).toEqual(['gone', 'gone2']);
    expect(tree[0].children).toHaveLength(1);
  });

  it('hides empty folders', () => {
    expect(buildTree([])).toEqual([]);
    const tree = buildTree([spec('only', { tool: 'Cursor', type: 'hooks' })]);
    expect(tree.map((f) => f.key)).toEqual(['tool:Cursor']);
    expect(tree[0].children.map((c) => c.key)).toEqual(['type:Cursor/hooks']);
  });
});
