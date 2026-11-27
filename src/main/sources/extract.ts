import fs from 'node:fs/promises';
import path from 'node:path';
import { isBinaryFile } from 'isbinaryfile';
import type { FoundSpec, SkippedFile } from '../../shared/types';

export type ExtractResult =
  | {
      kind: 'ok';
      content: string;
      files: Record<string, string>;
      skipped: SkippedFile[];
    }
  | { kind: 'absent' }
  | { kind: 'unreadable'; reason: string };

const MAX_FILE_BYTES = 1_048_576;
/** Most supporting files kept for one skill; the rest are listed as skipped. */
export const MAX_SKILL_FILES = 500;
/** Finder litter: never a part of a skill. */
const IGNORED = new Set(['.DS_Store']);
/** Folders that are never part of a skill: a git clone's repository data and installed packages. */
const IGNORED_FOLDERS = new Set(['node_modules']);

function stripTrailingDotsAndSpaces(s: string): string {
  let end = s.length;
  while (end > 0 && (s[end - 1] === '.' || s[end - 1] === ' ')) end--;
  return s.slice(0, end);
}

/**
 * A path segment git (and isomorphic-git) refuses to store: `.git` in any spelling
 * (case, trailing dots or spaces, NTFS short names and streams, HFS+ ignorable characters),
 * names made only of dots and spaces, and names with a backslash.
 */
export function isUnsafeSegment(name: string): boolean {
  const hfsClean = name.replace(
    /[\u200C-\u200F\u202A-\u202E\u206A-\u206F\uFEFF]/g,
    '',
  );
  const ntfsClean = hfsClean.split(':')[0];
  const normalized = stripTrailingDotsAndSpaces(ntfsClean.toLowerCase());
  return (
    name.includes('\\') ||
    name.includes('/') ||
    (normalized === '' && ntfsClean !== '') ||
    normalized === '.git' ||
    /^\.?git~[1-9]$/.test(normalized)
  );
}

/** A folder Spec Vault never reads or watches inside a skill: `.git`, `node_modules`, or an unsafe name. */
export function isIgnoredFolder(name: string): boolean {
  return IGNORED_FOLDERS.has(name) || isUnsafeSegment(name);
}

const byPath = (a: { path: string }, b: { path: string }) =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0;

/**
 * Reads the supporting files of a skill folder (everything but the top-level SKILL.md).
 * Never follows symlinked directories; skips binary and over-large files, ignored folders
 * (listed once each), and every file after the first MAX_SKILL_FILES kept ones.
 */
async function readSkillFiles(
  skillDir: string,
): Promise<{ files: Record<string, string>; skipped: SkippedFile[] }> {
  const files: Record<string, string> = {};
  const skipped: SkippedFile[] = [];
  const candidates: string[] = [];
  const pending: string[] = [''];
  while (pending.length > 0) {
    const relDir = pending.pop()!;
    let entries;
    try {
      entries = await fs.readdir(path.join(skillDir, relDir), {
        withFileTypes: true,
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw e;
    }
    for (const entry of entries) {
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
      if (rel === 'SKILL.md' || IGNORED.has(entry.name)) continue;
      if (entry.isDirectory()) {
        if (isIgnoredFolder(entry.name))
          skipped.push({ path: rel, reason: 'ignored-folder' });
        else pending.push(rel);
        continue;
      }
      // A `.git` file (a submodule's or worktree's pointer) or another name git refuses.
      if (isUnsafeSegment(entry.name)) {
        skipped.push({ path: rel, reason: 'ignored-folder' });
        continue;
      }
      candidates.push(rel);
    }
  }
  candidates.sort();

  let kept = 0;
  for (const rel of candidates) {
    if (kept >= MAX_SKILL_FILES) {
      skipped.push({ path: rel, reason: 'too-many-files' });
      continue;
    }
    const abs = path.join(skillDir, rel);
    let st;
    try {
      st = await fs.stat(abs); // follows a link to a file; a link to a folder is not a file
    } catch {
      continue; // vanished, or a dangling or looping link
    }
    if (!st.isFile()) continue; // symlinked folders, sockets and the like
    if (st.size > MAX_FILE_BYTES) {
      skipped.push({ path: rel, reason: 'too-large' });
      continue;
    }
    let buf: Buffer;
    try {
      buf = await fs.readFile(abs);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw e;
    }
    if (buf.length > MAX_FILE_BYTES) {
      skipped.push({ path: rel, reason: 'too-large' });
    } else if (await isBinaryFile(buf)) {
      skipped.push({ path: rel, reason: 'binary' });
    } else {
      files[rel] = buf.toString('utf8').replace(/\r\n/g, '\n');
      kept++;
    }
  }
  skipped.sort(byPath);
  return { files, skipped };
}

/** Read-only: returns the content to store for a spec, never touches the source file. */
export async function extract(spec: FoundSpec): Promise<ExtractResult> {
  let raw: string;
  try {
    raw = await fs.readFile(spec.resolvedPath, 'utf8');
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') return { kind: 'absent' };
    return { kind: 'unreadable', reason: err.code ?? err.message };
  }

  if (!spec.hooksOnly) {
    const content = raw.replace(/\r\n/g, '\n');
    if (!spec.skill) return { kind: 'ok', content, files: {}, skipped: [] };
    try {
      const { files, skipped } = await readSkillFiles(
        path.dirname(spec.sourcePath),
      );
      return { kind: 'ok', content, files, skipped };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      return { kind: 'unreadable', reason: err.code ?? err.message };
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return {
      kind: 'unreadable',
      reason: `invalid JSON: ${(e as Error).message}`,
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { kind: 'absent' };
  }
  const hooks = (parsed as { hooks?: unknown }).hooks;
  if (hooks === undefined) return { kind: 'absent' };
  return {
    kind: 'ok',
    content: JSON.stringify({ hooks }, null, 2) + '\n',
    files: {},
    skipped: [],
  };
}
