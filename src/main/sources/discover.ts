import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FoundSpec, Root } from '../../shared/types';
import {
  libraryRelFor,
  ruleFor,
  rulesFor,
  segmentMatches,
  skillFileFor,
  specName,
  type SourceRule,
} from './toolPaths';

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

function foundSpec(
  root: Root,
  rule: SourceRule,
  sourcePath: string,
  resolvedPath: string,
): FoundSpec {
  return {
    id: createHash('sha256').update(resolvedPath).digest('hex').slice(0, 16),
    sourcePath,
    resolvedPath,
    rootPath: root.path,
    tool: rule.tool,
    type: rule.type,
    format: rule.format,
    name: specName(rule, sourcePath, root),
    hooksOnly: rule.hooksOnly === true,
    alsoUsedBy: rule.alsoUsedBy ?? [],
    libraryRel: libraryRelFor(rule, root, sourcePath),
    skill: rule.skill === true,
  };
}

export async function discover(
  roots: Root[],
): Promise<{ specs: FoundSpec[]; unreachable: string[] }> {
  const specs = new Map<string, FoundSpec>();
  const unreachable: string[] = [];
  /** earlier rules win when two files in one root map to the same library path */
  const taken = new Set<string>();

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
          const found = foundSpec(root, rule, sourcePath, resolvedPath);
          const key = `${root.path}\0${found.tool}\0${found.libraryRel}`;
          if (taken.has(key)) continue;
          taken.add(key);
          specs.set(resolvedPath, found);
        } catch {
          // ENOENT, EACCES, ELOOP: skip this file
        }
      }
    }

    for (const rel of root.choice?.included ?? []) {
      const sourcePath = path.join(root.path, ...rel.split('/'));
      const rule = ruleFor(root, sourcePath);
      if (!rule || rule.tool !== 'Markdown') continue;
      try {
        const resolvedPath = await fs.realpath(sourcePath);
        if (specs.has(resolvedPath)) continue;
        if (!(await fs.stat(resolvedPath)).isFile()) continue;
        const found = foundSpec(root, rule, sourcePath, resolvedPath);
        const key = `${root.path}\0${found.tool}\0${found.libraryRel}`;
        if (taken.has(key)) continue;
        taken.add(key);
        specs.set(resolvedPath, found);
      } catch {
        // missing or unreadable: skip
      }
    }
  }
  return { specs: [...specs.values()], unreachable };
}

/** True when an earlier rule (same root and tool) has an existing file with the same library path. */
async function loses(
  root: Root,
  rule: SourceRule,
  found: FoundSpec,
): Promise<boolean> {
  for (const earlier of rulesFor(root)) {
    if (earlier === rule) return false;
    if (earlier.tool !== rule.tool) continue;
    for (const candidate of await expand(root.path, earlier.pattern)) {
      if (libraryRelFor(earlier, root, candidate) !== found.libraryRel)
        continue;
      try {
        if ((await fs.stat(candidate)).isFile()) return true;
      } catch {
        // missing: not a winner
      }
    }
  }
  return false;
}

/**
 * The spec at absPath, matched like `discover` does (first root, then first rule in RULES order),
 * or null when absPath matches no rule or is not an existing file.
 */
export async function matchSpec(
  roots: Root[],
  absPath: string,
): Promise<FoundSpec | null> {
  for (const root of roots) {
    let target = absPath;
    let rule = ruleFor(root, target);
    if (!rule) {
      // A supporting file inside a skill folder belongs to that skill's SKILL.md.
      const skillMd = skillFileFor(root, absPath);
      if (!skillMd) continue;
      target = skillMd;
      rule = ruleFor(root, target);
      if (!rule) continue;
    }
    try {
      const resolvedPath = await fs.realpath(target);
      if (!(await fs.stat(resolvedPath)).isFile()) return null;
      const found = foundSpec(root, rule, target, resolvedPath);
      if (await loses(root, rule, found)) continue;
      return found;
    } catch {
      return null;
    }
  }
  return null;
}
