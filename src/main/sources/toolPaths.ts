import os from 'node:os';
import path from 'node:path';
import type {
  Root,
  SpecFormat,
  SpecType,
  StoredSpec,
  ToolName,
} from '../../shared/types';
import { isMarkdownName, markdownSpecName } from '../../shared/folderFiles';

export interface SourceRule {
  tool: ToolName;
  type: SpecType;
  format: SpecFormat;
  /** relative to the root; `*` inside a segment matches within that one segment */
  pattern: string;
  scope: 'user' | 'project' | 'both';
  hooksOnly?: boolean;
  /** other tools that also read files matching this rule */
  alsoUsedBy?: ToolName[];
  /** pattern ends in /SKILL.md */
  skill?: true;
  /** library path below the tool slug, with the same `*` segments as `pattern` */
  library: string;
}

export const RULES: SourceRule[] = [
  {
    tool: 'Claude Code',
    type: 'workflow',
    format: 'markdown',
    pattern: '.claude/skills/*/SKILL.md',
    scope: 'both',
    library: 'skills/*/SKILL.md',
    skill: true,
  },
  {
    tool: 'Claude Code',
    type: 'workflow',
    format: 'markdown',
    pattern: '.claude/commands/*.md',
    scope: 'both',
    library: 'commands/*.md',
  },
  {
    tool: 'Claude Code',
    type: 'subagent',
    format: 'markdown',
    pattern: '.claude/agents/*.md',
    scope: 'both',
    library: 'agents/*.md',
  },
  {
    tool: 'Claude Code',
    type: 'instruction',
    format: 'markdown',
    pattern: '.claude/CLAUDE.md',
    scope: 'both',
    library: 'CLAUDE.md',
    alsoUsedBy: ['Devin'],
  },
  {
    tool: 'Claude Code',
    type: 'instruction',
    format: 'markdown',
    pattern: 'CLAUDE.md',
    scope: 'project',
    library: 'CLAUDE.md',
    alsoUsedBy: ['Devin'],
  },
  {
    tool: 'Claude Code',
    type: 'hooks',
    format: 'json',
    pattern: '.claude/settings.json',
    scope: 'both',
    library: 'hooks.json',
    hooksOnly: true,
  },
  {
    tool: 'Cursor',
    type: 'workflow',
    format: 'markdown',
    pattern: '.cursor/skills/*/SKILL.md',
    scope: 'both',
    library: 'skills/*/SKILL.md',
    skill: true,
  },
  // unverified path, see spec
  {
    tool: 'Cursor',
    type: 'workflow',
    format: 'markdown',
    pattern: '.cursor/commands/*.md',
    scope: 'both',
    library: 'commands/*.md',
  },
  {
    tool: 'Cursor',
    type: 'subagent',
    format: 'markdown',
    pattern: '.cursor/agents/*.md',
    scope: 'both',
    library: 'agents/*.md',
  },
  {
    tool: 'Cursor',
    type: 'instruction',
    format: 'markdown',
    pattern: '.cursor/rules/*.mdc',
    scope: 'both',
    library: 'rules/*.mdc',
  },
  {
    tool: 'Cursor',
    type: 'hooks',
    format: 'json',
    pattern: '.cursor/hooks.json',
    scope: 'both',
    library: 'hooks.json',
    hooksOnly: true,
  },
  {
    tool: 'Codex',
    type: 'workflow',
    format: 'markdown',
    pattern: '.agents/skills/*/SKILL.md',
    scope: 'both',
    library: 'skills/*/SKILL.md',
    skill: true,
    alsoUsedBy: ['Devin'],
  },
  {
    tool: 'Codex',
    type: 'subagent',
    format: 'toml',
    pattern: '.codex/agents/*.toml',
    scope: 'both',
    library: 'agents/*.toml',
  },
  {
    tool: 'Codex',
    type: 'instruction',
    format: 'markdown',
    pattern: '.codex/AGENTS.md',
    scope: 'user',
    library: 'AGENTS.md',
  },
  {
    tool: 'Codex',
    type: 'instruction',
    format: 'markdown',
    pattern: 'AGENTS.md',
    scope: 'project',
    library: 'AGENTS.md',
    alsoUsedBy: ['Devin'],
  },
  {
    tool: 'Codex',
    type: 'hooks',
    format: 'json',
    pattern: '.codex/hooks.json',
    scope: 'both',
    library: 'hooks.json',
    hooksOnly: true,
  },
  {
    tool: 'Devin',
    type: 'workflow',
    format: 'markdown',
    pattern: '.config/devin/skills/*/SKILL.md',
    scope: 'user',
    library: 'skills/*/SKILL.md',
    skill: true,
  },
  {
    tool: 'Devin',
    type: 'instruction',
    format: 'markdown',
    pattern: '.devin/global_rules.md',
    scope: 'both',
    library: 'global_rules.md',
  },
  {
    tool: 'Devin',
    type: 'instruction',
    format: 'markdown',
    pattern: '.devin/rules/*.md',
    scope: 'both',
    library: 'rules/*.md',
  },
  {
    tool: 'Devin',
    type: 'workflow',
    format: 'markdown',
    pattern: '.codeium/windsurf/global_workflows/*.md',
    scope: 'user',
    library: 'workflows/*.md',
  },
  {
    tool: 'Devin',
    type: 'hooks',
    format: 'json',
    pattern: '.config/devin/config.json',
    scope: 'user',
    library: 'hooks.json',
    hooksOnly: true,
  },
  {
    tool: 'Devin',
    type: 'workflow',
    format: 'markdown',
    pattern: '.devin/skills/*/SKILL.md',
    scope: 'project',
    library: 'skills/*/SKILL.md',
    skill: true,
  },
  {
    tool: 'Devin',
    type: 'workflow',
    format: 'markdown',
    pattern: '.windsurf/skills/*/SKILL.md',
    scope: 'project',
    library: 'skills/*/SKILL.md',
    skill: true,
  },
  {
    tool: 'Devin',
    type: 'workflow',
    format: 'markdown',
    pattern: '.devin/workflows/*.md',
    scope: 'project',
    library: 'workflows/*.md',
  },
  {
    tool: 'Devin',
    type: 'workflow',
    format: 'markdown',
    pattern: '.windsurf/workflows/*.md',
    scope: 'project',
    library: 'workflows/*.md',
  },
  {
    tool: 'Devin',
    type: 'instruction',
    format: 'markdown',
    pattern: '.windsurf/rules/*.md',
    scope: 'project',
    library: 'rules/*.md',
  },
  {
    tool: 'Devin',
    type: 'instruction',
    format: 'markdown',
    pattern: '.windsurfrules',
    scope: 'project',
    library: '.windsurfrules',
  },
  {
    tool: 'Devin',
    type: 'instruction',
    format: 'markdown',
    pattern: '.windsurf/global_rules.md',
    scope: 'project',
    library: 'global_rules.md',
  },
  {
    tool: 'Devin',
    type: 'hooks',
    format: 'json',
    pattern: '.devin/hooks.v1.json',
    scope: 'project',
    library: 'hooks.json',
  },
  {
    tool: 'Devin',
    type: 'hooks',
    format: 'json',
    pattern: '.devin/config.json',
    scope: 'project',
    library: 'config-hooks.json',
    hooksOnly: true,
  },
];

/** The user-level root: SPEC_VAULT_HOME (dev/test override) or the real home. */
export function userRoot(): Root {
  return {
    path: process.env.SPEC_VAULT_HOME ?? os.homedir(),
    scope: 'user',
    userAdded: false,
  };
}

export function rulesFor(root: Root): SourceRule[] {
  return RULES.filter((r) => r.scope === 'both' || r.scope === root.scope);
}

export function segmentMatches(patternSeg: string, seg: string): boolean {
  if (!patternSeg.includes('*')) return patternSeg === seg;
  const re = new RegExp(
    '^' + patternSeg.split('*').map(escapeRe).join('[^/]*') + '$',
  );
  return re.test(seg);
}

function escapeRe(s: string): string {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/** Path segments of absPath below root, or null when absPath is outside root. */
function relSegments(root: Root, absPath: string): string[] | null {
  const rel = path.relative(root.path, absPath);
  if (rel === '') return [];
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep);
}

/** True when absPath matches a rule, is an ancestor directory of a rule's pattern, or is inside a skill folder. */
export function isRelevantPath(root: Root, absPath: string): boolean {
  const segs = relSegments(root, absPath);
  if (!segs) return false;
  if (root.choice && segs.length > 0 && inChoiceArea(segs)) return true;
  return rulesFor(root).some((rule) => {
    const pat = rule.pattern.split('/');
    if (rule.skill && segs.length >= pat.length) {
      return pat.slice(0, -1).every((p, i) => segmentMatches(p, segs[i]));
    }
    return (
      segs.length <= pat.length &&
      segs.every((s, i) => segmentMatches(pat[i], s))
    );
  });
}

/**
 * A folder or Markdown file below a root with a choice: no dot or node_modules segment, and
 * a last segment that is a Markdown name or has no extension (a folder, or a file being made).
 */
function inChoiceArea(segs: string[]): boolean {
  if (!segs.every((s) => !s.startsWith('.') && s !== 'node_modules'))
    return false;
  const last = segs[segs.length - 1];
  return !last.includes('.', 1) || isMarkdownName(last);
}

/** For a path strictly inside a skill folder (not its SKILL.md): the absolute path of that skill's SKILL.md. */
export function skillFileFor(root: Root, absPath: string): string | null {
  const segs = relSegments(root, absPath);
  if (!segs) return null;
  for (const rule of rulesFor(root)) {
    if (!rule.skill) continue;
    const pat = rule.pattern.split('/');
    if (segs.length < pat.length) continue;
    if (!pat.slice(0, -1).every((p, i) => segmentMatches(p, segs[i]))) continue;
    return path.join(
      root.path,
      ...segs.slice(0, pat.length - 1),
      pat[pat.length - 1],
    );
  }
  return null;
}

/** The first rule (in RULES order) whose full pattern matches absPath below root, or null. */
export function ruleFor(root: Root, absPath: string): SourceRule | null {
  const segs = relSegments(root, absPath);
  if (!segs || segs.length === 0) return null;
  for (const rule of rulesFor(root)) {
    const pat = rule.pattern.split('/');
    if (
      segs.length === pat.length &&
      segs.every((s, i) => segmentMatches(pat[i], s))
    )
      return rule;
  }
  if (root.choice && isMarkdownName(segs[segs.length - 1])) {
    const rel = segs.join('/');
    if (root.choice.included.includes(rel))
      return {
        tool: 'Markdown',
        type: 'instruction',
        format: 'markdown',
        pattern: rel,
        scope: 'project',
        library: rel,
      };
  }
  return null;
}

export function specName(
  rule: SourceRule,
  absPath: string,
  root: Root,
): string {
  if (rule.tool === 'Markdown') {
    return markdownSpecName(
      path.relative(root.path, absPath).split(path.sep).join('/'),
    );
  }
  const where = root.scope === 'user' ? '~' : path.basename(root.path);
  if (rule.hooksOnly) return `Hooks (${where})`;
  const base = path.basename(absPath);
  if (base === 'SKILL.md') return path.basename(path.dirname(absPath));
  if (base === 'CLAUDE.md' || base === 'AGENTS.md') return `${base} (${where})`;
  return path.basename(base, path.extname(base));
}

/** The library path below the tool slug: rule.library with each `*` filled from the matching path segment. */
export function libraryRelFor(
  rule: SourceRule,
  root: Root,
  absPath: string,
): string {
  const segs = relSegments(root, absPath) ?? [];
  const fills: string[] = [];
  rule.pattern.split('/').forEach((patSeg, i) => {
    if (!patSeg.includes('*') || segs[i] === undefined) return;
    const re = new RegExp(
      '^' + patSeg.split('*').map(escapeRe).join('([^/]*)') + '$',
    );
    const m = re.exec(segs[i]);
    if (m) fills.push(...m.slice(1));
  });
  let n = 0;
  return rule.library.replace(/\*/g, () => fills[n++] ?? '*');
}

/** Library path for a stored spec (v1 vaults have none saved). Falls back to the file's basename. */
export function libraryRelForStored(
  meta: StoredSpec,
  userRootPath: string,
): string {
  const root: Root = {
    path: meta.rootPath,
    scope: meta.rootPath === userRootPath ? 'user' : 'project',
    userAdded: false,
  };
  const rule = ruleFor(root, meta.sourcePath);
  return rule
    ? libraryRelFor(rule, root, meta.sourcePath)
    : path.basename(meta.sourcePath);
}
