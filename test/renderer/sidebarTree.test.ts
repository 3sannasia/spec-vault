import { describe, expect, it } from 'vitest';
import {
  buildBackupGroups,
  buildTree,
} from '../../src/renderer/lib/sidebarTree';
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
    deleted: null,
    scope: 'user',
    syncStatus: 'none',
    onGithub: false,
    githubUrl: null,
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
    ...over,
  };
}

describe('buildTree', () => {
  it('[SB-01] groups by tool then type', () => {
    const tree = buildTree([
      spec('b', { tool: 'Codex', type: 'instruction' }),
      spec('z-review', { type: 'workflow' }),
      spec('a-review', { type: 'workflow' }),
      spec('rules', { type: 'instruction' }),
      spec('k', { tool: 'Devin' }),
    ]);
    expect(tree.map((f) => f.key)).toEqual([
      'tool:Claude Code',
      'tool:Codex',
      'tool:Devin',
    ]);
    const cc = tree[0];
    expect(cc.tool).toBe('Claude Code');
    expect(cc.children.map((c) => [c.key, c.label])).toEqual([
      ['type:Claude Code/workflow', 'Slash workflows'],
      ['type:Claude Code/instruction', 'Instructions'],
    ]);
    expect(cc.children[0].specs.map((s) => s.id)).toEqual([
      'a-review',
      'z-review',
    ]);
  });

  it('[SB-01] puts project specs under their project folder and removed specs last', () => {
    const tree = buildTree([
      spec('u'),
      spec('p2', { scope: 'project', rootPath: '/work/my-app', name: 'b' }),
      spec('p1', {
        scope: 'project',
        rootPath: '/work/my-app',
        name: 'a',
        tool: 'Cursor',
      }),
      spec('q', { scope: 'project', rootPath: '/work/docs-site' }),
      spec('gone', { sourceRemoved: true }),
      spec('gone2', {
        sourceRemoved: true,
        scope: 'project',
        rootPath: '/work/my-app',
      }),
    ]);
    expect(tree.map((f) => f.key)).toEqual([
      'tool:Claude Code',
      'projects',
      'removed',
    ]);
    const projects = tree[1];
    expect(projects.tool).toBeNull();
    expect(projects.children.map((c) => [c.key, c.label])).toEqual([
      ['project:/work/docs-site', 'docs-site'],
      ['project:/work/my-app', 'my-app'],
    ]);
    expect(projects.children[1].specs.map((s) => s.id)).toEqual(['p1', 'p2']);
    expect(tree[2].label).toBe('Deleted');
    expect(tree[2].children).toEqual([]);
    expect(tree[2].specs.map((s) => s.id).sort()).toEqual(['gone', 'gone2']);
    expect(tree[0].children).toHaveLength(1);
  });

  it('[SB-04] hides empty folders', () => {
    expect(buildTree([])).toEqual([]);
    const tree = buildTree([spec('only', { tool: 'Cursor', type: 'hooks' })]);
    expect(tree.map((f) => f.key)).toEqual(['tool:Cursor']);
    expect(tree[0].children.map((c) => c.key)).toEqual(['type:Cursor/hooks']);
  });
});

describe('buildBackupGroups', () => {
  it('[ONE-04] orders Locked, Needs backing up (pending + error), Backed up; hides empty ones', () => {
    const groups = buildBackupGroups([
      spec('ok1', { syncStatus: 'ok' }),
      spec('p', { syncStatus: 'pending' }),
      spec('e', { syncStatus: 'error' }),
      spec('l', { syncStatus: 'local' }),
      spec('n', { syncStatus: 'none' }),
      spec('gone', { syncStatus: 'ok', sourceRemoved: true }),
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      'Locked',
      'Needs backing up',
      'Backed up',
    ]);
    expect(groups.map((g) => g.key)).toEqual(['locked', 'needs', 'backed']);
    expect(groups[1].tools[0].specs.map((s) => s.id)).toEqual(['e', 'p']);
    expect(
      buildBackupGroups([spec('ok1', { syncStatus: 'ok' })]).map((g) => g.key),
    ).toEqual(['backed']);
    expect(buildBackupGroups([])).toEqual([]);
  });

  it('[ONE-04] a deleted spec shows only in Needs backing up, and only while it waits', () => {
    const del = (id: string, st: SpecSummary['syncStatus']) =>
      spec(id, { sourceRemoved: true, deleted: 'file', syncStatus: st });
    const groups = buildBackupGroups([
      del('waits', 'pending'),
      del('fails', 'error'),
      del('done', 'ok'),
      del('lk', 'local'),
    ]);
    expect(groups.map((g) => g.key)).toEqual(['needs']);
    expect(groups[0].tools[0].specs.map((s) => s.id)).toEqual([
      'fails',
      'waits',
    ]);
  });

  it('[ONE-04] splits each group into tool folders in tool order, then Projects', () => {
    const groups = buildBackupGroups([
      spec('proj', { syncStatus: 'ok', scope: 'project', rootPath: '/w/p' }),
      spec('dev', { syncStatus: 'ok', tool: 'Devin' }),
      spec('cc', { syncStatus: 'ok' }),
      spec('cx', { syncStatus: 'ok', tool: 'Codex' }),
    ]);
    expect(groups[0].tools.map((t) => t.label)).toEqual([
      'Claude Code',
      'Codex',
      'Devin',
      'Projects',
    ]);
    expect(groups[0].tools.map((t) => t.key)).toEqual([
      'bt:backed/Claude Code',
      'bt:backed/Codex',
      'bt:backed/Devin',
      'bt:backed/Projects',
    ]);
    expect(groups[0].tools[3].tool).toBeNull();
  });
});

describe('buildTree Deleted group', () => {
  it('[DEL-01] lists one folder per removed project (by name) before the loose specs', () => {
    const gone = (id: string, over: Partial<SpecSummary> = {}) =>
      spec(id, { sourceRemoved: true, ...over });
    const tree = buildTree([
      spec('live'),
      gone('z-file', { deleted: 'file' }),
      gone('a-file', { deleted: 'file' }),
      gone('p2', {
        deleted: 'project',
        scope: 'project',
        rootPath: '/w/beta',
        name: 'b',
      }),
      gone('p1', {
        deleted: 'project',
        scope: 'project',
        rootPath: '/w/beta',
        name: 'a',
      }),
      gone('q', { deleted: 'project', scope: 'project', rootPath: '/w/alpha' }),
    ]);
    const del = tree[tree.length - 1];
    expect(del.key).toBe('removed');
    expect(del.label).toBe('Deleted');
    expect(del.children.map((c) => [c.key, c.label])).toEqual([
      ['deleted-project:/w/alpha', 'alpha'],
      ['deleted-project:/w/beta', 'beta'],
    ]);
    expect(del.children[1].specs.map((s) => s.id)).toEqual(['p1', 'p2']);
    expect(del.specs.map((s) => s.id)).toEqual(['a-file', 'z-file']);
  });
});
