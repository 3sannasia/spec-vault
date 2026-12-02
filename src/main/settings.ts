import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FolderChoice } from '../shared/types';

export interface GithubSettings {
  repo: string;
  cloneUrl: string;
  htmlUrl: string;
  auth: 'app' | 'token';
  lastPushedVaultOid: string | null;
  lastPushedRemoteOid: string | null;
  lastPushAt: string | null;
}

interface SettingsData {
  addedFolders: string[];
  macId: string;
  lockedSpecs: string[];
  /** Specs unlocked since the last push: their latest version goes up as one commit. */
  unlockedSpecs: string[];
  /** spec id → vault oid its versions were pushed up to by a one-spec backup (ahead of lastPushedVaultOid). */
  aheadSpecs: Record<string, string>;
  closedFolders: string[] | null;
  github: GithubSettings | null;
  sidebarWidth: number;
  historyOpen: boolean;
  historyWidth: number;
  /** folder → which of its Markdown files are specs (included) and which were turned down (skipped). */
  folderFiles: Record<string, FolderChoice>;
}

const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 200;
const MAX_WIDTH = 420;
const DEFAULT_HISTORY_WIDTH = 200;
const MIN_HISTORY_WIDTH = 120;

function strings(v: unknown): string[] | null {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string')
    : null;
}

function stringMap(v: unknown): Record<string, string> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) if (typeof x === 'string') out[k] = x;
  return out;
}

function nullableString(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** Sorted, without duplicates. */
function sortedUnique(paths: Iterable<string>): string[] {
  return [...new Set(paths)].sort();
}

/** Drops entries that are not objects with a string `included` list. Non-string items are filtered out. */
function folderChoices(v: unknown): Record<string, FolderChoice> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: Record<string, FolderChoice> = {};
  for (const [folder, x] of Object.entries(v)) {
    if (typeof x !== 'object' || x === null || Array.isArray(x)) continue;
    const c = x as Record<string, unknown>;
    const included = strings(c.included);
    if (included === null) continue;
    out[folder] = {
      included: sortedUnique(included),
      skipped: sortedUnique(strings(c.skipped) ?? []),
    };
  }
  return out;
}

function parseGithub(v: unknown): GithubSettings | null {
  if (typeof v !== 'object' || v === null) return null;
  const g = v as Record<string, unknown>;
  if (
    typeof g.repo !== 'string' ||
    typeof g.cloneUrl !== 'string' ||
    typeof g.htmlUrl !== 'string'
  )
    return null;
  if (g.auth !== 'app' && g.auth !== 'token') return null;
  return {
    repo: g.repo,
    cloneUrl: g.cloneUrl,
    htmlUrl: g.htmlUrl,
    auth: g.auth,
    lastPushedVaultOid: nullableString(g.lastPushedVaultOid),
    lastPushedRemoteOid: nullableString(g.lastPushedRemoteOid),
    lastPushAt: nullableString(g.lastPushAt),
  };
}

function clampWidth(px: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(px)));
}

function clampHistoryWidth(px: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_HISTORY_WIDTH, Math.round(px)));
}

function defaults(): SettingsData {
  return {
    addedFolders: [],
    macId: randomUUID(),
    lockedSpecs: [],
    unlockedSpecs: [],
    aheadSpecs: {},
    closedFolders: null,
    github: null,
    sidebarWidth: DEFAULT_WIDTH,
    historyOpen: true,
    historyWidth: DEFAULT_HISTORY_WIDTH,
    folderFiles: {},
  };
}

function parse(raw: string): SettingsData {
  const base = defaults();
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return base;
    const d = data as Record<string, unknown>;
    const width = d.sidebarWidth;
    const hw = d.historyWidth;
    return {
      addedFolders: strings(d.addedFolders) ?? [],
      macId:
        typeof d.macId === 'string' && d.macId !== '' ? d.macId : base.macId,
      lockedSpecs: strings(d.lockedSpecs) ?? [],
      unlockedSpecs: strings(d.unlockedSpecs) ?? [],
      aheadSpecs: stringMap(d.aheadSpecs),
      closedFolders: strings(d.closedFolders),
      github: parseGithub(d.github),
      sidebarWidth:
        typeof width === 'number' && Number.isFinite(width)
          ? clampWidth(width)
          : DEFAULT_WIDTH,
      historyOpen: typeof d.historyOpen === 'boolean' ? d.historyOpen : true,
      historyWidth:
        typeof hw === 'number' && Number.isFinite(hw)
          ? clampHistoryWidth(hw)
          : DEFAULT_HISTORY_WIDTH,
      folderFiles: folderChoices(d.folderFiles),
    };
  } catch {
    return base;
  }
}

/** App settings stored as JSON in userData/settings.json. */
export class Settings {
  private queue: Promise<void> = Promise.resolve();
  private counter = 0;

  private constructor(
    private readonly file: string,
    private data: SettingsData,
  ) {}

  static async load(file: string): Promise<Settings> {
    let raw: string | null = null;
    try {
      raw = await readFile(file, 'utf8');
    } catch {
      raw = null;
    }
    const data = raw === null ? defaults() : parse(raw);
    const settings = new Settings(file, data);
    let hasId = false;
    try {
      hasId =
        raw !== null &&
        typeof (JSON.parse(raw) as { macId?: unknown } | null)?.macId ===
          'string';
    } catch {
      hasId = false;
    }
    if (!hasId) {
      // Save the new Mac ID so it stays the same next time. If the save fails, keep it for this run.
      await settings.write(data).catch(() => undefined);
    }
    return settings;
  }

  get macId(): string {
    return this.data.macId;
  }

  get addedFolders(): string[] {
    return [...this.data.addedFolders];
  }

  get lockedSpecs(): string[] {
    return [...this.data.lockedSpecs];
  }

  get unlockedSpecs(): string[] {
    return [...this.data.unlockedSpecs];
  }

  get aheadSpecs(): Record<string, string> {
    return { ...this.data.aheadSpecs };
  }

  /** `null` means the open/closed state was never set; the caller applies its default. */
  get closedFolders(): string[] | null {
    return this.data.closedFolders === null
      ? null
      : [...this.data.closedFolders];
  }

  get github(): GithubSettings | null {
    return this.data.github ? { ...this.data.github } : null;
  }

  get sidebarWidth(): number {
    return this.data.sidebarWidth;
  }

  get historyOpen(): boolean {
    return this.data.historyOpen;
  }

  get historyWidth(): number {
    return this.data.historyWidth;
  }

  /** Each folder's file choice, as a copy. */
  get folderChoices(): Record<string, FolderChoice> {
    return Object.fromEntries(
      Object.entries(this.data.folderFiles).map(([folder, c]) => [
        folder,
        { included: [...c.included], skipped: [...c.skipped] },
      ]),
    );
  }

  /** Adds a folder (once) and saves. The folder is kept only once the file is written. */
  addFolder(folder: string): Promise<void> {
    return this.change((d) =>
      d.addedFolders.includes(folder)
        ? null
        : { ...d, addedFolders: [...d.addedFolders, folder] },
    );
  }

  /** Forgets an added folder and its file choice, and saves. Does nothing when neither was set. */
  removeFolder(folder: string): Promise<void> {
    return this.change((d) => {
      const added = d.addedFolders.includes(folder);
      const hasChoice = folder in d.folderFiles;
      if (!added && !hasChoice) return null;
      const folderFiles = { ...d.folderFiles };
      delete folderFiles[folder];
      return {
        ...d,
        addedFolders: d.addedFolders.filter((f) => f !== folder),
        folderFiles,
      };
    });
  }

  /** Saves a folder's file choice, replacing any earlier one. */
  setFolderChoice(folder: string, choice: FolderChoice): Promise<void> {
    return this.change((d) => ({
      ...d,
      folderFiles: {
        ...d.folderFiles,
        [folder]: {
          included: sortedUnique(choice.included),
          skipped: sortedUnique(choice.skipped),
        },
      },
    }));
  }

  /**
   * Ticked paths move to `included` and unticked ones to `skipped`, creating the choice when there
   * is none. Saves and returns the result.
   */
  async chooseFiles(
    folder: string,
    ticked: string[],
    unticked: string[],
  ): Promise<FolderChoice> {
    const out: { choice?: FolderChoice } = {};
    await this.change((d) => {
      const prev = d.folderFiles[folder] ?? { included: [], skipped: [] };
      const tickSet = new Set(ticked);
      const untickSet = new Set(unticked.filter((p) => !tickSet.has(p)));
      const choice: FolderChoice = {
        included: sortedUnique([
          ...prev.included.filter((p) => !tickSet.has(p) && !untickSet.has(p)),
          ...tickSet,
        ]),
        skipped: sortedUnique([
          ...prev.skipped.filter((p) => !tickSet.has(p) && !untickSet.has(p)),
          ...untickSet,
        ]),
      };
      out.choice = choice;
      return { ...d, folderFiles: { ...d.folderFiles, [folder]: choice } };
    });
    return { ...out.choice! };
  }

  /** Locks or unlocks; an unlock is remembered in unlockedSpecs (until clearUnlocked), a lock forgets it. */
  setLocked(id: string, locked: boolean): Promise<void> {
    return this.change((d) => {
      if (d.lockedSpecs.includes(id) === locked) return null;
      const lockedSpecs = locked
        ? [...d.lockedSpecs, id]
        : d.lockedSpecs.filter((x) => x !== id);
      const others = d.unlockedSpecs.filter((x) => x !== id);
      const unlockedSpecs = locked ? others : [...others, id];
      return { ...d, lockedSpecs, unlockedSpecs };
    });
  }

  /** Forgets that these specs were unlocked (a push carried their latest version). */
  clearUnlocked(ids: Iterable<string>): Promise<void> {
    const gone = new Set(ids);
    return this.change((d) =>
      d.unlockedSpecs.some((x) => gone.has(x))
        ? { ...d, unlockedSpecs: d.unlockedSpecs.filter((x) => !gone.has(x)) }
        : null,
    );
  }

  /** A one-spec backup pushed this spec's versions up to vault oid `oid`. */
  setAhead(id: string, oid: string): Promise<void> {
    return this.change((d) =>
      d.aheadSpecs[id] === oid
        ? null
        : { ...d, aheadSpecs: { ...d.aheadSpecs, [id]: oid } },
    );
  }

  /** A full backup caught up with these specs' one-spec backups. */
  clearAhead(ids: string[]): Promise<void> {
    return this.change((d) => {
      if (!ids.some((id) => id in d.aheadSpecs)) return null;
      const aheadSpecs = { ...d.aheadSpecs };
      for (const id of ids) delete aheadSpecs[id];
      return { ...d, aheadSpecs };
    });
  }

  /** The spec was deleted from Spec Vault: its lock setting is forgotten. */
  forgetSpec(id: string): Promise<void> {
    return this.change((d) =>
      d.lockedSpecs.includes(id) || d.unlockedSpecs.includes(id)
        ? {
            ...d,
            lockedSpecs: d.lockedSpecs.filter((x) => x !== id),
            unlockedSpecs: d.unlockedSpecs.filter((x) => x !== id),
          }
        : null,
    );
  }

  setFolderOpen(key: string, open: boolean): Promise<void> {
    return this.change((d) => {
      const closed = d.closedFolders ?? [];
      if (d.closedFolders !== null && closed.includes(key) === !open)
        return null;
      const next = open
        ? closed.filter((x) => x !== key)
        : closed.includes(key)
          ? closed
          : [...closed, key];
      return { ...d, closedFolders: next };
    });
  }

  /**
   * Saves the connection. With no vault bookmark (or no connection) the one-spec backups are
   * forgotten too, since they were about a library that is gone, unless `keepAhead` (resuming
   * the same repo).
   */
  setGithub(
    g: GithubSettings | null,
    opts: { keepAhead?: boolean } = {},
  ): Promise<void> {
    return this.change((d) => ({
      ...d,
      github: g ? { ...g } : null,
      aheadSpecs:
        (g === null || g.lastPushedVaultOid === null) && !opts.keepAhead
          ? {}
          : d.aheadSpecs,
    }));
  }

  /**
   * Changes some GitHub fields, and marks `ahead.ids` as pushed up to vault oid `ahead.oid`, in one
   * change. Setting lastPushedVaultOid to null forgets the earlier one-spec backups. Does nothing
   * when GitHub is not set up.
   */
  updateGithub(
    p: Partial<GithubSettings>,
    ahead?: { ids: Iterable<string>; oid: string },
  ): Promise<void> {
    return this.change((d) => {
      if (!d.github) return null;
      const aheadSpecs =
        'lastPushedVaultOid' in p && p.lastPushedVaultOid === null
          ? {}
          : { ...d.aheadSpecs };
      if (ahead) for (const id of ahead.ids) aheadSpecs[id] = ahead.oid;
      return { ...d, github: { ...d.github, ...p }, aheadSpecs };
    });
  }

  setSidebarWidth(px: number): Promise<void> {
    return this.change((d) => {
      const sidebarWidth = clampWidth(px);
      return sidebarWidth === d.sidebarWidth ? null : { ...d, sidebarWidth };
    });
  }

  setHistoryPanel(p: { open?: boolean; width?: number }): Promise<void> {
    return this.change((d) => {
      const historyOpen = p.open ?? d.historyOpen;
      const historyWidth =
        p.width === undefined ? d.historyWidth : clampHistoryWidth(p.width);
      return historyOpen === d.historyOpen && historyWidth === d.historyWidth
        ? null
        : { ...d, historyOpen, historyWidth };
    });
  }

  /** Queues a change. `fn` returns the new data, or null for no change. Memory updates only after the write. */
  private change(fn: (d: SettingsData) => SettingsData | null): Promise<void> {
    const run = this.queue.then(async () => {
      const next = fn(this.data);
      if (next === null) return;
      await this.write(next);
      this.data = next;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(data: SettingsData): Promise<void> {
    const dir = path.dirname(this.file);
    await mkdir(dir, { recursive: true });
    const tmp = path.join(
      dir,
      `.${path.basename(this.file)}.${process.pid}.${this.counter++}.tmp`,
    );
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n');
    await rename(tmp, this.file);
  }
}
