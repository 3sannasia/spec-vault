import { describe, it, expect } from 'vitest';
import path from 'node:path';
import {
  isRelevantPath,
  ruleFor,
  libraryRelFor,
  libraryRelForStored,
} from '../../src/main/sources/toolPaths';
import type {
  Root,
  StoredSpec,
  ToolName,
  SpecType,
} from '../../src/shared/types';

const H = '/home/u';
const P = '/work/proj';
const user: Root = { path: H, scope: 'user', userAdded: false };
const project: Root = { path: P, scope: 'project', userAdded: false };

type Row = [
  string,
  'user' | 'project' | 'both',
  ToolName,
  SpecType,
  string,
  ToolName[],
  boolean?,
];
const ROWS: Row[] = [
  [
    '.config/devin/skills/triage/SKILL.md',
    'user',
    'Devin',
    'workflow',
    'skills/triage/SKILL.md',
    [],
  ],
  [
    '.devin/global_rules.md',
    'user',
    'Devin',
    'instruction',
    'global_rules.md',
    [],
  ],
  [
    '.devin/rules/style.md',
    'both',
    'Devin',
    'instruction',
    'rules/style.md',
    [],
  ],
  [
    '.codeium/windsurf/global_workflows/ship.md',
    'user',
    'Devin',
    'workflow',
    'workflows/ship.md',
    [],
  ],
  [
    '.config/devin/config.json',
    'user',
    'Devin',
    'hooks',
    'hooks.json',
    [],
    true,
  ],
  [
    '.devin/skills/x/SKILL.md',
    'project',
    'Devin',
    'workflow',
    'skills/x/SKILL.md',
    [],
  ],
  [
    '.windsurf/skills/x/SKILL.md',
    'project',
    'Devin',
    'workflow',
    'skills/x/SKILL.md',
    [],
  ],
  [
    '.devin/workflows/w.md',
    'project',
    'Devin',
    'workflow',
    'workflows/w.md',
    [],
  ],
  [
    '.windsurf/workflows/w.md',
    'project',
    'Devin',
    'workflow',
    'workflows/w.md',
    [],
  ],
  ['.windsurf/rules/r.md', 'project', 'Devin', 'instruction', 'rules/r.md', []],
  ['.windsurfrules', 'project', 'Devin', 'instruction', '.windsurfrules', []],
  [
    '.windsurf/global_rules.md',
    'project',
    'Devin',
    'instruction',
    'global_rules.md',
    [],
  ],
  [
    '.devin/global_rules.md',
    'project',
    'Devin',
    'instruction',
    'global_rules.md',
    [],
  ],
  [
    '.devin/hooks.v1.json',
    'project',
    'Devin',
    'hooks',
    'hooks.json',
    [],
    false,
  ],
  [
    '.devin/config.json',
    'project',
    'Devin',
    'hooks',
    'config-hooks.json',
    [],
    true,
  ],
  [
    '.agents/skills/deploy/SKILL.md',
    'both',
    'Codex',
    'workflow',
    'skills/deploy/SKILL.md',
    ['Devin'],
  ],
  [
    '.claude/CLAUDE.md',
    'user',
    'Claude Code',
    'instruction',
    'CLAUDE.md',
    ['Devin'],
  ],
  [
    'CLAUDE.md',
    'project',
    'Claude Code',
    'instruction',
    'CLAUDE.md',
    ['Devin'],
  ],
  ['AGENTS.md', 'project', 'Codex', 'instruction', 'AGENTS.md', ['Devin']],
  ['.claude/settings.json', 'both', 'Claude Code', 'hooks', 'hooks.json', []],
  [
    '.claude/commands/review.md',
    'both',
    'Claude Code',
    'workflow',
    'commands/review.md',
    [],
  ],
];

describe('rules and library paths', () => {
  for (const [rel, scope, tool, type, lib, also, hooksOnly] of ROWS) {
    const roots =
      scope === 'both' ? [user, project] : [scope === 'user' ? user : project];
    for (const root of roots) {
      it(`${rel} (${root.scope})`, () => {
        const abs = path.join(root.path, rel);
        const rule = ruleFor(root, abs)!;
        expect(rule).toBeTruthy();
        expect(rule.tool).toBe(tool);
        expect(rule.type).toBe(type);
        expect(libraryRelFor(rule, root, abs)).toBe(lib);
        expect(rule.alsoUsedBy ?? []).toEqual(also);
        if (hooksOnly !== undefined)
          expect(rule.hooksOnly === true).toBe(hooksOnly);
        if (rel.endsWith('/SKILL.md')) expect(rule.skill).toBe(true);
      });
    }
  }

  it('devin project hooks.v1.json is stored whole as json', () => {
    const rule = ruleFor(project, path.join(P, '.devin/hooks.v1.json'))!;
    expect(rule.format).toBe('json');
  });

  describe('libraryRelForStored', () => {
    const base = {
      id: 'a',
      name: 'n',
      type: 'workflow',
      tool: 'Devin',
      format: 'markdown',
      resolvedPath: '',
      sourceRemoved: false,
      updatedAt: '',
      contentHash: '',
    } as const;
    it('rebuilds the root and finds the rule', () => {
      const meta: StoredSpec = {
        ...base,
        sourcePath: path.join(H, '.config/devin/skills/triage/SKILL.md'),
        rootPath: H,
      } as StoredSpec;
      expect(libraryRelForStored(meta, H)).toBe('skills/triage/SKILL.md');
      const pm: StoredSpec = {
        ...base,
        sourcePath: path.join(P, '.windsurf/workflows/w.md'),
        rootPath: P,
      } as StoredSpec;
      expect(libraryRelForStored(pm, H)).toBe('workflows/w.md');
    });
    it('falls back to the basename', () => {
      const meta: StoredSpec = {
        ...base,
        sourcePath: path.join(P, 'random/thing.md'),
        rootPath: P,
      } as StoredSpec;
      expect(libraryRelForStored(meta, H)).toBe('thing.md');
    });
  });
});

describe('isRelevantPath in skill folders', () => {
  const home: Root = { path: H, scope: 'user', userAdded: false };
  it('is true for any file inside a skill folder, including top-level ones', () => {
    expect(
      isRelevantPath(home, path.join(H, '.claude/skills/foo/reference.md')),
    ).toBe(true);
    expect(
      isRelevantPath(home, path.join(H, '.claude/skills/foo/scripts/a/b.sh')),
    ).toBe(true);
    expect(
      isRelevantPath(home, path.join(H, '.claude/other/foo/reference.md')),
    ).toBe(false);
  });
});
