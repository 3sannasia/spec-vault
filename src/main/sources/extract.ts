import fs from 'node:fs/promises';
import type { FoundSpec } from '../../shared/types';

export type ExtractResult =
  | { kind: 'ok'; content: string }
  | { kind: 'absent' }
  | { kind: 'unreadable'; reason: string };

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

  if (!spec.hooksOnly) return { kind: 'ok', content: raw.replace(/\r\n/g, '\n') };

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
  return { kind: 'ok', content: JSON.stringify({ hooks }, null, 2) + '\n' };
}
