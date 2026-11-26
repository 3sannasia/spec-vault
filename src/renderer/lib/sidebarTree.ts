import type { SpecSummary, ToolName } from '../../shared/types';
import { TYPE_LABELS, TYPE_ORDER } from './typeLabels';

export interface FolderNode {
  /** Remembered open/closed state is stored under this key. */
  key: string;
  label: string;
  /** The owning tool, or null for Projects and No longer in use. */
  tool: ToolName | null;
  children: FolderNode[];
  specs: SpecSummary[];
}

export const TOOL_ORDER: ToolName[] = ['Claude Code', 'Codex', 'Cursor', 'Devin'];

const byName = (a: SpecSummary, b: SpecSummary) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
const baseName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

/** Tool folders (by type), then Projects (one folder per project root), then No longer in use. Empty folders are left out. */
export function buildTree(specs: SpecSummary[]): FolderNode[] {
  const live = specs.filter((s) => !s.sourceRemoved);
  const tree: FolderNode[] = [];

  for (const tool of TOOL_ORDER) {
    const children: FolderNode[] = [];
    for (const type of TYPE_ORDER) {
      const items = live.filter((s) => s.scope === 'user' && s.tool === tool && s.type === type).sort(byName);
      if (items.length > 0) {
        children.push({ key: `type:${tool}/${type}`, label: TYPE_LABELS[type], tool, children: [], specs: items });
      }
    }
    if (children.length > 0) tree.push({ key: `tool:${tool}`, label: tool, tool, children, specs: [] });
  }

  const roots = new Map<string, SpecSummary[]>();
  for (const s of live) {
    if (s.scope !== 'project') continue;
    roots.set(s.rootPath, [...(roots.get(s.rootPath) ?? []), s]);
  }
  if (roots.size > 0) {
    const children = [...roots.entries()]
      .map(([rootPath, items]) => ({
        key: `project:${rootPath}`,
        label: baseName(rootPath),
        tool: null,
        children: [],
        specs: items.sort(byName),
      }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
    tree.push({ key: 'projects', label: 'Projects', tool: null, children, specs: [] });
  }

  const removed = specs.filter((s) => s.sourceRemoved).sort(byName);
  if (removed.length > 0) tree.push({ key: 'removed', label: 'No longer in use', tool: null, children: [], specs: removed });
  return tree;
}
