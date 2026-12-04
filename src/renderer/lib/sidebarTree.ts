import type { SpecSummary, ToolName } from '../../shared/types';
import { TYPE_LABELS, TYPE_ORDER } from './typeLabels';

export interface FolderNode {
  /** Remembered open/closed state is stored under this key. */
  key: string;
  label: string;
  /** The owning tool, or null for Projects and Deleted. */
  tool: ToolName | null;
  children: FolderNode[];
  specs: SpecSummary[];
}

export const TOOL_ORDER: ToolName[] = [
  'Claude Code',
  'Codex',
  'Cursor',
  'Devin',
];

const byName = (a: SpecSummary, b: SpecSummary) =>
  a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
const baseName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

/** Tool folders (by type), then Projects (one folder per project root), then Deleted (a folder per removed project, then loose specs). Empty folders are left out. */
export function buildTree(specs: SpecSummary[]): FolderNode[] {
  const live = specs.filter((s) => !s.sourceRemoved);
  const tree: FolderNode[] = [];

  for (const tool of TOOL_ORDER) {
    const children: FolderNode[] = [];
    for (const type of TYPE_ORDER) {
      const items = live
        .filter((s) => s.scope === 'user' && s.tool === tool && s.type === type)
        .sort(byName);
      if (items.length > 0) {
        children.push({
          key: `type:${tool}/${type}`,
          label: TYPE_LABELS[type],
          tool,
          children: [],
          specs: items,
        });
      }
    }
    if (children.length > 0)
      tree.push({
        key: `tool:${tool}`,
        label: tool,
        tool,
        children,
        specs: [],
      });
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
      .sort(
        (a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key),
      );
    tree.push({
      key: 'projects',
      label: 'Projects',
      tool: null,
      children,
      specs: [],
    });
  }

  // A spec whose file is gone is "file" unless its project folder was removed.
  const gone = specs.filter((s) => s.sourceRemoved);
  const goneProjects = new Map<string, SpecSummary[]>();
  for (const s of gone) {
    if (s.deleted !== 'project') continue;
    goneProjects.set(s.rootPath, [...(goneProjects.get(s.rootPath) ?? []), s]);
  }
  const loose = gone.filter((s) => s.deleted !== 'project').sort(byName);
  if (gone.length > 0)
    tree.push({
      key: 'removed',
      label: 'Deleted',
      tool: null,
      children: [...goneProjects.entries()]
        .map(([rootPath, items]) => ({
          key: `deleted-project:${rootPath}`,
          label: baseName(rootPath),
          tool: null,
          children: [],
          specs: items.sort(byName),
        }))
        .sort(
          (a, b) =>
            a.label.localeCompare(b.label) || a.key.localeCompare(b.key),
        ),
      specs: loose,
    });
  return tree;
}

export interface BackupToolNode {
  /** Session-only open/closed state is kept under this key. */
  key: string;
  label: string;
  tool: ToolName | null;
  specs: SpecSummary[];
}

export interface BackupGroup {
  key: 'locked' | 'needs' | 'backed';
  label: string;
  tools: BackupToolNode[];
  count: number;
}

const GROUPS: {
  key: BackupGroup['key'];
  label: string;
  test: (s: SpecSummary) => boolean;
}[] = [
  {
    key: 'locked',
    label: 'Locked',
    test: (s) => s.syncStatus === 'local',
  },
  {
    key: 'needs',
    label: 'Needs backing up',
    test: (s) => s.syncStatus === 'pending' || s.syncStatus === 'error',
  },
  { key: 'backed', label: 'Backed up', test: (s) => s.syncStatus === 'ok' },
];

/** The Backup view: Locked, Needs backing up, Backed up (empty ones left out), each split into tool folders then Projects. */
export function buildBackupGroups(specs: SpecSummary[]): BackupGroup[] {
  // A deleted spec shows only in Needs backing up, and only while versions of it are waiting.
  const out: BackupGroup[] = [];
  for (const g of GROUPS) {
    const members = specs.filter(
      (s) => (g.key === 'needs' || !s.sourceRemoved) && g.test(s),
    );
    if (members.length === 0) continue;
    const tools: BackupToolNode[] = [];
    for (const tool of TOOL_ORDER) {
      const items = members
        .filter((s) => s.scope === 'user' && s.tool === tool)
        .sort(byName);
      if (items.length > 0)
        tools.push({
          key: `bt:${g.key}/${tool}`,
          label: tool,
          tool,
          specs: items,
        });
    }
    const projects = members.filter((s) => s.scope === 'project').sort(byName);
    if (projects.length > 0)
      tools.push({
        key: `bt:${g.key}/Projects`,
        label: 'Projects',
        tool: null,
        specs: projects,
      });
    out.push({ key: g.key, label: g.label, tools, count: members.length });
  }
  return out;
}
