import os from 'node:os';
import path from 'node:path';
import type { Root, SpecFormat, SpecType, ToolName } from '../../shared/types';

export interface SourceRule {
  tool: ToolName;
  type: SpecType;
  format: SpecFormat;
  /** relative to the root; `*` inside a segment matches within that one segment */
  pattern: string;
  scope: 'user' | 'project' | 'both';
  hooksOnly?: boolean;
}

export const RULES: SourceRule[] = [
  { tool: 'Claude Code', type: 'workflow', format: 'markdown', pattern: '.claude/skills/*/SKILL.md', scope: 'both' },
  { tool: 'Claude Code', type: 'workflow', format: 'markdown', pattern: '.claude/commands/*.md', scope: 'both' },
  { tool: 'Claude Code', type: 'subagent', format: 'markdown', pattern: '.claude/agents/*.md', scope: 'both' },
  { tool: 'Claude Code', type: 'instruction', format: 'markdown', pattern: '.claude/CLAUDE.md', scope: 'both' },
  { tool: 'Claude Code', type: 'instruction', format: 'markdown', pattern: 'CLAUDE.md', scope: 'project' },
  { tool: 'Claude Code', type: 'hooks', format: 'json', pattern: '.claude/settings.json', scope: 'both', hooksOnly: true },
  { tool: 'Cursor', type: 'workflow', format: 'markdown', pattern: '.cursor/skills/*/SKILL.md', scope: 'both' },
  // unverified path, see spec
  { tool: 'Cursor', type: 'workflow', format: 'markdown', pattern: '.cursor/commands/*.md', scope: 'both' },
  { tool: 'Cursor', type: 'subagent', format: 'markdown', pattern: '.cursor/agents/*.md', scope: 'both' },
  { tool: 'Cursor', type: 'instruction', format: 'markdown', pattern: '.cursor/rules/*.mdc', scope: 'both' },
  { tool: 'Cursor', type: 'hooks', format: 'json', pattern: '.cursor/hooks.json', scope: 'both', hooksOnly: true },
  { tool: 'Codex', type: 'workflow', format: 'markdown', pattern: '.agents/skills/*/SKILL.md', scope: 'both' },
  { tool: 'Codex', type: 'subagent', format: 'toml', pattern: '.codex/agents/*.toml', scope: 'both' },
  { tool: 'Codex', type: 'instruction', format: 'markdown', pattern: '.codex/AGENTS.md', scope: 'user' },
  { tool: 'Codex', type: 'instruction', format: 'markdown', pattern: 'AGENTS.md', scope: 'project' },
  { tool: 'Codex', type: 'hooks', format: 'json', pattern: '.codex/hooks.json', scope: 'both', hooksOnly: true },
];

/** The user-level root: SPEC_VAULT_HOME (dev/test override) or the real home. */
export function userRoot(): Root {
  return { path: process.env.SPEC_VAULT_HOME ?? os.homedir(), scope: 'user', userAdded: false };
}

export function rulesFor(root: Root): SourceRule[] {
  return RULES.filter((r) => r.scope === 'both' || r.scope === root.scope);
}

export function segmentMatches(patternSeg: string, seg: string): boolean {
  if (!patternSeg.includes('*')) return patternSeg === seg;
  const re = new RegExp('^' + patternSeg.split('*').map(escapeRe).join('[^/]*') + '$');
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

/** True when absPath matches a rule or is an ancestor directory of a rule's pattern. */
export function isRelevantPath(root: Root, absPath: string): boolean {
  const segs = relSegments(root, absPath);
  if (!segs) return false;
  return rulesFor(root).some((rule) => {
    const pat = rule.pattern.split('/');
    return segs.length <= pat.length && segs.every((s, i) => segmentMatches(pat[i], s));
  });
}

/** The first rule (in RULES order) whose full pattern matches absPath below root, or null. */
export function ruleFor(root: Root, absPath: string): SourceRule | null {
  const segs = relSegments(root, absPath);
  if (!segs || segs.length === 0) return null;
  for (const rule of rulesFor(root)) {
    const pat = rule.pattern.split('/');
    if (segs.length === pat.length && segs.every((s, i) => segmentMatches(pat[i], s))) return rule;
  }
  return null;
}

export function specName(rule: SourceRule, absPath: string, root: Root): string {
  const where = root.scope === 'user' ? '~' : path.basename(root.path);
  if (rule.hooksOnly) return `Hooks (${where})`;
  const base = path.basename(absPath);
  if (base === 'SKILL.md') return path.basename(path.dirname(absPath));
  if (base === 'CLAUDE.md' || base === 'AGENTS.md') return `${base} (${where})`;
  return path.basename(base, path.extname(base));
}
