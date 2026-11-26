import fs from 'node:fs/promises';
import path from 'node:path';
import { isBinaryFile } from 'isbinaryfile';
import type { FoundSpec, SkippedFile } from '../../shared/types';

export type ExtractResult =
  | { kind: 'ok'; content: string; files: Record<string, string>; skipped: SkippedFile[] }
  | { kind: 'absent' }
  | { kind: 'unreadable'; reason: string };

const MAX_FILE_BYTES = 1_048_576;
/** Finder litter: never a part of a skill. */
const IGNORED = new Set(['.DS_Store']);

/**
 * Reads the supporting files of a skill folder (everything but the top-level SKILL.md).
 * Never follows symlinked directories; skips binary and over-large files.
 */
async function readSkillFiles(skillDir: string): Promise<{ files: Record<string, string>; skipped: SkippedFile[] }> {
  const files: Record<string, string> = {};
  const skipped: SkippedFile[] = [];
  const pending: string[] = [''];
  while (pending.length > 0) {
    const relDir = pending.pop()!;
    let entries;
    try {
      entries = await fs.readdir(path.join(skillDir, relDir), { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw e;
    }
    for (const entry of entries) {
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
      if (rel === 'SKILL.md' || IGNORED.has(entry.name)) continue;
      const abs = path.join(skillDir, rel);
      if (entry.isDirectory()) {
        pending.push(rel);
        continue;
      }
      let st;
      try {
        st = await (entry.isSymbolicLink() ? fs.stat(abs) : fs.lstat(abs));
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
      }
    }
  }
  skipped.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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
      const { files, skipped } = await readSkillFiles(path.dirname(spec.resolvedPath));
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
    return { kind: 'unreadable', reason: `invalid JSON: ${(e as Error).message}` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { kind: 'absent' };
  }
  const hooks = (parsed as { hooks?: unknown }).hooks;
  if (hooks === undefined) return { kind: 'absent' };
  return { kind: 'ok', content: JSON.stringify({ hooks }, null, 2) + '\n', files: {}, skipped: [] };
}
