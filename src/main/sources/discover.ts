import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FoundSpec, Root } from '../../shared/types';
import { rulesFor, segmentMatches, specName } from './toolPaths';

/** Expand a rule pattern below root into existing file paths, walking only pattern segments. */
async function expand(root: string, pattern: string): Promise<string[]> {
  let current = [root];
  for (const seg of pattern.split('/')) {
    const next: string[] = [];
    for (const dir of current) {
      if (!seg.includes('*')) {
        next.push(path.join(dir, seg));
        continue;
      }
      try {
        for (const name of await fs.readdir(dir)) {
          if (segmentMatches(seg, name)) next.push(path.join(dir, name));
        }
      } catch {
        // missing or unreadable folder: skip
      }
    }
    current = next;
  }
  return current;
}

export async function discover(roots: Root[]): Promise<{ specs: FoundSpec[]; unreachable: string[] }> {
  const specs = new Map<string, FoundSpec>();
  const unreachable: string[] = [];

  for (const root of roots) {
    try {
      const st = await fs.stat(root.path);
      if (!st.isDirectory()) throw new Error('not a directory');
    } catch {
      if (root.userAdded) unreachable.push(root.path);
      continue;
    }

    for (const rule of rulesFor(root)) {
      for (const sourcePath of await expand(root.path, rule.pattern)) {
        try {
          const resolvedPath = await fs.realpath(sourcePath);
          if (specs.has(resolvedPath)) continue;
          if (!(await fs.stat(resolvedPath)).isFile()) continue;
          specs.set(resolvedPath, {
            id: createHash('sha256').update(resolvedPath).digest('hex').slice(0, 16),
            sourcePath,
            resolvedPath,
            rootPath: root.path,
            tool: rule.tool,
            type: rule.type,
            format: rule.format,
            name: specName(rule, sourcePath, root),
            hooksOnly: rule.hooksOnly === true,
          });
        } catch {
          // ENOENT, EACCES, ELOOP: skip this file
        }
      }
    }
  }
  return { specs: [...specs.values()], unreachable };
}
