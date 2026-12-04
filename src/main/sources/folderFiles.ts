import fs from 'node:fs/promises';
import path from 'node:path';
import type { Root, ToolName } from '../../shared/types';
import {
  isMarkdownName,
  MAX_FILE_BYTES,
  MAX_LISTED,
} from '../../shared/folderFiles';
import { discover } from './discover';
import { ruleFor } from './toolPaths';

const MAX_DEPTH = 20;
const TOOL_ORDER: ToolName[] = ['Claude Code', 'Codex', 'Cursor', 'Devin'];

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * The Markdown files below an added folder, as sorted POSIX paths relative to it.
 * Skips dot-folders, node_modules, symlinks, files over 1 MB, files a known tool
 * finds, and anything inside another added folder. Cut to MAX_LISTED.
 */
export async function listMarkdown(
  root: Root,
  otherAdded: string[],
): Promise<{ files: string[]; truncated: boolean }> {
  const plain: Root = { ...root, choice: undefined };
  const excluded = otherAdded
    .map((p) => path.resolve(p))
    .filter((p) => isInside(root.path, p));
  const found: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return; // missing or unreadable folder: skip
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules')
          continue;
        if (depth >= MAX_DEPTH) continue;
        if (excluded.some((e) => isInside(e, abs))) continue;
        await walk(abs, depth + 1);
      } else if (entry.isFile() && isMarkdownName(entry.name)) {
        if (excluded.some((e) => isInside(e, abs))) continue;
        if (ruleFor(plain, abs)) continue;
        try {
          if ((await fs.stat(abs)).size > MAX_FILE_BYTES) continue;
        } catch {
          continue;
        }
        found.push(path.relative(root.path, abs).split(path.sep).join('/'));
      }
    }
  }

  await walk(root.path, 0);
  found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    files: found.slice(0, MAX_LISTED),
    truncated: found.length > MAX_LISTED,
  };
}

/** How many specs a known tool finds in the folder, and which tools. */
export async function toolSpecsIn(
  root: Root,
): Promise<{ count: number; tools: ToolName[] }> {
  const { specs } = await discover([{ ...root, choice: undefined }]);
  const seen = new Set(specs.map((s) => s.tool));
  return {
    count: specs.length,
    tools: TOOL_ORDER.filter((t) => seen.has(t)),
  };
}
