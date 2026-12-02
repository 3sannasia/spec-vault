import path from 'node:path';
import type { SpecType, StoredSpec, ToolName } from '../../shared/types';
import { libraryRelForStored } from '../sources/toolPaths';

/** README type labels; the same words as the renderer's TYPE_LABELS (main must not import renderer code). */
export const TYPE_LABELS: Record<SpecType, string> = {
  workflow: 'Slash workflows',
  instruction: 'Instructions',
  subagent: 'Subagents',
  hooks: 'Hooks',
};

const SLUGS: Record<ToolName, string> = {
  'Claude Code': 'claude-code',
  Codex: 'codex',
  Cursor: 'cursor',
  Devin: 'devin',
  Markdown: 'markdown',
};

export function toolSlug(tool: ToolName): string {
  return SLUGS[tool];
}

/** The path below the tool slug; older vault metas lack it, so derive it from the source path. */
export function libraryRelOf(meta: StoredSpec, userRootPath: string): string {
  return meta.libraryRel
    ? meta.libraryRel
    : libraryRelForStored(meta, userRootPath);
}

/** A skill lives in the library as its folder: SKILL.md plus its supporting files. */
export function isSkillRel(libraryRel: string): boolean {
  return (
    path.posix.basename(libraryRel) === 'SKILL.md' && libraryRel.includes('/')
  );
}

/**
 * The project folder's name in the library: its basename, or `<name>-2`, `<name>-3`… when another
 * root already has that name (ignoring case). Saved into projectNames so the answer never changes.
 */
export function projectName(
  rootPath: string,
  projectNames: Record<string, string>,
): string {
  const saved = projectNames[rootPath];
  if (saved) return saved;
  const base = path.basename(rootPath) || 'project';
  // Compared without case: on a Mac (APFS) MyApp and myapp are the same folder.
  const used = new Set(
    Object.entries(projectNames)
      .filter(([r]) => r !== rootPath)
      .map(([, n]) => n.toLowerCase()),
  );
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}`;
  projectNames[rootPath] = name;
  return name;
}

/**
 * Where a spec belongs in the library, before collision suffixes. For a skill this is its folder.
 * A project root not yet in projectNames is given a name there (see projectName).
 */
export function basePath(
  meta: StoredSpec,
  userRootPath: string,
  projectNames: Record<string, string>,
): string {
  let rel = libraryRelOf(meta, userRootPath);
  if (isSkillRel(rel)) rel = path.posix.dirname(rel);
  let out = `${toolSlug(meta.tool)}/${rel}`;
  if (meta.rootPath !== userRootPath)
    out = `projects/${projectName(meta.rootPath, projectNames)}/${out}`;
  if (meta.sourceRemoved) out = `deleted/${out}`;
  return out;
}

/** base with `-n` added to its last segment's name, before the extension. */
function suffixed(base: string, n: number): string {
  const dir = path.posix.dirname(base);
  const ext = path.posix.extname(base);
  const name = path.posix.basename(base, ext);
  const last = `${name}-${n}${ext}`;
  return dir === '.' ? last : `${dir}/${last}`;
}

function sameBase(p: string, base: string): boolean {
  if (p === base) return true;
  const m = /^(.*)-(\d+)(\.[^./]*)?$/.exec(p);
  if (!m) return false;
  const n = Number(m[2]);
  return n >= 2 && suffixed(base, n) === p;
}

/**
 * The library path for spec `id`: its existing path when that came from the same base, otherwise
 * base, or the first of base-2, base-3… that no other id uses and `occupied` doesn't hold (files
 * Spec Vault no longer manages, which it never overwrites).
 */
export function assignPath(
  id: string,
  base: string,
  taken: Record<string, string>,
  occupied: (p: string) => boolean = () => false,
): string {
  const mine = taken[id];
  if (mine && sameBase(mine, base)) return mine;
  // Compared without case: a clone on a Mac (APFS) would put Review.md and review.md in one file.
  const used = new Set(
    Object.entries(taken)
      .filter(([k]) => k !== id)
      .map(([, p]) => p.toLowerCase()),
  );
  const free = (p: string) => !used.has(p.toLowerCase()) && !occupied(p);
  if (free(base)) return base;
  for (let n = 2; ; n++) {
    const p = suffixed(base, n);
    if (free(p)) return p;
  }
}
