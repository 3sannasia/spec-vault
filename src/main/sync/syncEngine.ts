import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type {
  FoundSpec,
  Root,
  StoredSpec,
  SyncStatus,
} from '../../shared/types';
import { discover, matchSpec } from '../sources/discover';
import { extract, isIgnoredFolder } from '../sources/extract';
import { isRelevantPath } from '../sources/toolPaths';
import type { ReadState } from '../state/readState';
import type { Vault } from '../vault/vault';

export interface SyncEngineOptions {
  vault: Vault;
  readState: ReadState;
  roots: Root[];
  debounceMs?: number;
  /** Delay of the one follow-up rescan after start() and addRoot() (closes the watcher-attach gap). */
  rescanMs?: number;
  now?: () => Date;
}

const watcherProblem = (message: string) =>
  `Spec Vault stopped watching for changes: ${message}. Restart the app to resume.`;
const saveProblem = (message: string) =>
  `Spec Vault couldn't save versions: ${message}`;
const unreadableProblem = (n: number) =>
  n === 1
    ? "Spec Vault couldn't read the saved details of 1 spec in its vault, so it is hidden. Its versions are kept."
    : `Spec Vault couldn't read the saved details of ${n} specs in its vault, so they are hidden. Their versions are kept.`;

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Keeps the vault in step with the spec files: a catch-up scan on start, then a debounced
 * watcher. Reads source files only; writes go to the vault and the read-state file.
 *
 * Events: 'specs-changed' (ids: string[]), 'status' (SyncStatus).
 */
export class SyncEngine extends EventEmitter {
  private readonly vault: Vault;
  private readonly readState: ReadState;
  private readonly roots: Root[];
  private readonly debounceMs: number;
  private readonly rescanMs: number;
  private readonly now: () => Date;

  private state: SyncStatus['state'] = 'starting';
  private unreachable = new Set<string>();
  private watcherError: string | null = null;
  /** The last failed work item's error, until a later save succeeds. */
  private saveError: string | null = null;
  /** Specs whose own save failed during a scan or folder event: id → error, until that spec saves. */
  private specErrors = new Map<string, string>();
  private unreadableCount = 0;
  private lastSavedAt: string | null = null;

  private watcher: FSWatcher | null = null;
  private timers = new Map<string, NodeJS.Timeout>();
  private rescans = new Set<NodeJS.Timeout>();
  /** All vault-changing work runs on this chain, one item at a time. */
  private work: Promise<void> = Promise.resolve();
  private started = false;
  private stopped = false;
  private wakeStart: (() => void) | null = null;

  constructor(opts: SyncEngineOptions) {
    super();
    this.vault = opts.vault;
    this.readState = opts.readState;
    this.roots = [...opts.roots];
    this.debounceMs = opts.debounceMs ?? 500;
    this.rescanMs = opts.rescanMs ?? 1000;
    this.now = opts.now ?? (() => new Date());
  }

  status(): SyncStatus {
    const problems: string[] = [];
    if (this.watcherError !== null)
      problems.push(watcherProblem(this.watcherError));
    const saveErrors = new Set(this.specErrors.values());
    if (this.saveError !== null) saveErrors.add(this.saveError);
    for (const message of saveErrors) problems.push(saveProblem(message));
    if (this.unreadableCount > 0)
      problems.push(unreadableProblem(this.unreadableCount));
    return {
      state: this.state,
      problems,
      unreachable: [...this.unreachable].sort(),
      addedFolders: this.roots.filter((r) => r.userAdded).map((r) => r.path),
      lastSavedAt: this.lastSavedAt,
    };
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.emitStatus();

    // Watch first (events queue behind the scan), so nothing changed during the scan is missed.
    const watched: string[] = [];
    for (const root of this.roots)
      if (await isDir(root.path)) watched.push(root.path);
    this.watcher = chokidar.watch(watched, {
      ignoreInitial: true,
      followSymlinks: true,
      depth: 20,
      ignored: (p: string) => this.isIgnored(p),
    });
    this.watcher.on('add', (p: string) => this.schedule(p));
    this.watcher.on('change', (p: string) => this.schedule(p));
    this.watcher.on('unlink', (p: string) => this.schedule(p));
    this.watcher.on('unlinkDir', (p: string) => this.schedule(p));
    // chokidar reads a new folder before watching it, so a file written in between gets no
    // 'add'; processing the folder itself after the debounce picks such files up.
    this.watcher.on('addDir', (p: string) => this.schedule(p));
    this.watcher.on('error', (err: unknown) => this.onWatcherError(err));
    if (watched.length > 0) {
      // Resolve on ready, on a watcher error, or on stop(), so start() can never hang.
      const w = this.watcher;
      await new Promise<void>((resolve) => {
        this.wakeStart = resolve;
        w.once('ready', () => resolve());
        w.once('error', () => resolve());
      });
      this.wakeStart = null;
    }
    if (this.stopped) return;

    await this.enqueue(async () => {
      this.emitChanged(await this.retireUnwatchedProjects());
      await this.scan([...this.roots]);
      if (this.vault.isNew && !this.stopped) {
        const specs = await this.vault.listSpecs();
        await this.readState.markAllSeen(
          specs.map((s) => ({ id: s.id, contentHash: s.contentHash })),
        );
      }
    });
    if (this.stopped) return;
    if (this.state === 'starting') this.setState('watching');
    this.scheduleRescan([...this.roots]);
  }

  /**
   * Adds a folder, scans it, then watches it. Resolves with the number of specs found in it;
   * rejects when that scan failed (the failure is also in the status, and the rescan retries).
   */
  async addRoot(root: Root): Promise<number> {
    if (this.stopped) return 0;
    if (!this.roots.some((r) => r.path === root.path)) {
      this.roots.push(root);
      this.emitStatus(); // the sidebar lists added folders from the status
    }
    if (this.watcher && (await isDir(root.path))) this.watcher.add(root.path);
    let found = 0;
    let failure: unknown = null;
    await this.enqueue(async () => {
      try {
        found = await this.scan([root]);
      } catch (e) {
        failure = e;
        throw e;
      }
    });
    this.scheduleRescan([root]);
    if (failure !== null) throw failure;
    return found;
  }

  /**
   * Stops watching a folder and moves its specs to "No longer in use" (history kept). Specs
   * still reachable through another remaining folder are left alone. Never touches the folder.
   */
  async removeRoot(rootPath: string): Promise<void> {
    if (this.stopped) return;
    const i = this.roots.findIndex((r) => r.path === rootPath);
    if (i >= 0) this.roots.splice(i, 1);
    this.unreachable.delete(rootPath);
    if (this.watcher) await this.watcher.unwatch(rootPath);
    await this.enqueue(async () => {
      const changed: string[] = [];
      // A spec's resolved path has every link followed, so compare it with the folders' real paths too.
      const realRoots = await Promise.all(
        this.roots.map(async (r) => ({
          ...r,
          path: await fs.realpath(r.path).catch(() => r.path),
        })),
      );
      for (const s of await this.vault.listSpecs()) {
        if (s.rootPath !== rootPath || s.sourceRemoved) continue;
        const again =
          (await matchSpec(this.roots, s.resolvedPath)) ??
          (await matchSpec(realRoots, s.resolvedPath));
        if (again && again.id === s.id) continue;
        await this.vault.setSourceRemoved(s.id, true, this.now());
        changed.push(s.id);
      }
      this.emitChanged(changed);
    });
    this.emitStatus();
  }

  /**
   * On start, moves specs of project folders that are no longer added to "No longer in use"
   * (history kept). A spec still reachable through an added folder, or whose folder is added
   * but unreachable, is kept. Returns the IDs it moved.
   */
  private async retireUnwatchedProjects(): Promise<string[]> {
    const trim = (p: string) => p.replace(/\/+$/, '');
    // A spec's scope isn't stored: it is "user" when found under the user's own root.
    const spots = async (scope: Root['scope']) => {
      const set = new Set<string>();
      for (const r of this.roots.filter((x) => x.scope === scope)) {
        set.add(trim(r.path));
        set.add(trim(await fs.realpath(r.path).catch(() => r.path)));
      }
      return set;
    };
    const added = await spots('project');
    const userRoots = await spots('user');
    const realRoots = await Promise.all(
      this.roots.map(async (r) => ({
        ...r,
        path: await fs.realpath(r.path).catch(() => r.path),
      })),
    );
    const retired: string[] = [];
    for (const s of await this.vault.listSpecs()) {
      const rootPath = trim(s.rootPath);
      if (s.sourceRemoved) continue;
      // The folder may have been added by one spelling and is now given by another (a link, a trailing slash).
      const spellings = [
        rootPath,
        trim(await fs.realpath(s.rootPath).catch(() => s.rootPath)),
      ];
      if (spellings.some((p) => userRoots.has(p) || added.has(p))) continue;
      const again =
        (await matchSpec(this.roots, s.resolvedPath)) ??
        (await matchSpec(realRoots, s.resolvedPath));
      if (again && again.id === s.id) continue;
      await this.vault.setSourceRemoved(s.id, true, this.now());
      retired.push(s.id);
    }
    return retired;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.wakeStart?.();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const t of this.rescans) clearTimeout(t);
    this.rescans.clear();
    const w = this.watcher;
    this.watcher = null;
    if (w) await w.close();
    await this.work;
  }

  // --- watching ---------------------------------------------------------------------------

  /** R3: ignore p only when no root containing it finds it relevant; never ignore a root. */
  private isIgnored(p: string): boolean {
    const abs = path.resolve(p);
    return !this.roots.some((r) => {
      const rootAbs = path.resolve(r.path);
      if (rootAbs === abs) return true;
      if (!isRelevantPath(r, abs)) return false;
      // Never watch inside a `.git` or `node_modules` folder (a git-cloned skill, say).
      const rel = path.relative(rootAbs, abs);
      return !rel.split(path.sep).some(isIgnoredFolder);
    });
  }

  private schedule(p: string): void {
    if (this.stopped) return;
    const abs = path.resolve(p);
    const prev = this.timers.get(abs);
    if (prev) clearTimeout(prev);
    this.timers.set(
      abs,
      setTimeout(() => {
        this.timers.delete(abs);
        if (this.stopped) return;
        void this.enqueue(() => this.processPath(abs));
      }, this.debounceMs),
    );
  }

  /**
   * One idempotent rescan of these roots a little later: a file written while a new watch is
   * still attaching (macOS starts FSEvents streams asynchronously) gets no event otherwise.
   */
  private scheduleRescan(roots: Root[]): void {
    if (this.stopped) return;
    const t = setTimeout(() => {
      this.rescans.delete(t);
      if (this.stopped) return;
      void this.enqueue(async () => {
        // A folder removed since this was scheduled is no longer watched: don't scan it.
        const current = roots.filter((r) =>
          this.roots.some((c) => c.path === r.path),
        );
        if (current.length > 0) await this.scan(current);
      });
    }, this.rescanMs);
    this.rescans.add(t);
  }

  private onWatcherError(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.watcherError = message;
    this.setState('error');
  }

  /**
   * Runs fn after earlier work. The returned promise never rejects: a failed item is skipped
   * and retried on the next event, and its error is shown in the status until a save succeeds.
   */
  private enqueue(fn: () => Promise<void>): Promise<void> {
    const run = this.work.then(async () => {
      try {
        await fn();
      } catch (err) {
        this.saveError = err instanceof Error ? err.message : String(err);
        this.emitStatus();
      }
      const unreadable = this.vault.unreadableSpecs().length;
      if (unreadable !== this.unreadableCount) {
        this.unreadableCount = unreadable;
        this.emitStatus();
      }
    });
    this.work = run;
    return run;
  }

  /** One settled watcher event: save, restore or mark removed the spec(s) at this path. */
  private async processPath(p: string): Promise<void> {
    const changed: string[] = [];
    const stored = await this.vault.listSpecs();
    const byId = new Map(stored.map((s) => [s.id, s]));

    const prefix = p + path.sep;
    if (await isDir(p)) {
      // A new folder: spec files below it (discover walks only rule patterns, so this is cheap).
      const { specs } = await discover(
        this.roots.filter((r) => r.path === p || isRelevantPath(r, p)),
      );
      for (const spec of specs) {
        if (!spec.sourcePath.startsWith(prefix)) continue;
        if (await this.processSpecSafely(spec, byId.get(spec.id)))
          changed.push(spec.id);
      }
      // A folder inside a skill folder: the skill itself changed.
      const inner = await matchSpec(this.roots, p);
      if (
        inner &&
        !changed.includes(inner.id) &&
        (await this.processSpec(inner, byId.get(inner.id)))
      ) {
        changed.push(inner.id);
      }
      this.emitChanged(changed);
      return;
    }

    const found = await matchSpec(this.roots, p);
    if (found && (await this.processSpec(found, byId.get(found.id))))
      changed.push(found.id);

    // Stored specs at (or, for a removed folder, below) this path that were not just found.
    for (const s of stored) {
      if (s.id === found?.id) continue;
      if (
        s.sourcePath !== p &&
        s.resolvedPath !== p &&
        !s.sourcePath.startsWith(prefix)
      )
        continue;
      // Still reachable through its resolved path (p was only an alias of it)?
      const again = await matchSpec(this.roots, s.resolvedPath);
      if (again && again.id === s.id) {
        if (await this.processSpec(again, s)) changed.push(s.id);
        continue;
      }
      if (s.sourceRemoved) continue;
      if (!(await isDir(s.rootPath))) {
        // The whole folder is gone (unmounted drive, removed project): keep its specs as they are.
        if (
          this.roots.some((r) => r.path === s.rootPath && r.userAdded) &&
          !this.unreachable.has(s.rootPath)
        ) {
          this.unreachable.add(s.rootPath);
          this.emitStatus();
        }
        continue;
      }
      await this.vault.setSourceRemoved(s.id, true, this.now());
      changed.push(s.id);
    }
    this.emitChanged(changed);
  }

  // --- scanning ---------------------------------------------------------------------------

  /**
   * Catch-up scan of the given roots; only specs of these (reachable) roots can be marked
   * removed. Returns how many specs were found in them.
   */
  private async scan(roots: Root[]): Promise<number> {
    const { specs, unreachable } = await discover(roots);
    const stored = await this.vault.listSpecs();
    const byId = new Map(stored.map((s) => [s.id, s]));
    const changed: string[] = [];

    for (const spec of specs) {
      if (this.stopped) return specs.length;
      if (await this.processSpecSafely(spec, byId.get(spec.id)))
        changed.push(spec.id);
    }

    const foundPaths = new Set(specs.map((s) => s.resolvedPath));
    const scanned = new Set(roots.map((r) => r.path));
    const unreachableNow = new Set(unreachable);
    for (const s of stored) {
      if (this.stopped) return specs.length;
      if (s.sourceRemoved || foundPaths.has(s.resolvedPath)) continue;
      if (!scanned.has(s.rootPath) || unreachableNow.has(s.rootPath)) continue;
      if (!(await isDir(s.rootPath))) continue;
      await this.vault.setSourceRemoved(s.id, true, this.now());
      changed.push(s.id);
    }

    let statusChanged = false;
    for (const r of roots) {
      const isUnreachable = unreachableNow.has(r.path);
      if (isUnreachable !== this.unreachable.has(r.path)) {
        if (isUnreachable) this.unreachable.add(r.path);
        else this.unreachable.delete(r.path);
        statusChanged = true;
      }
    }
    if (statusChanged) this.emitStatus();
    this.emitChanged(changed);
    return specs.length;
  }

  /**
   * processSpec for one of many specs: a failure is recorded as a problem for this spec only,
   * so the specs after it are still saved.
   */
  private async processSpecSafely(
    spec: FoundSpec,
    stored: StoredSpec | undefined,
  ): Promise<boolean> {
    try {
      const changed = await this.processSpec(spec, stored);
      if (this.specErrors.delete(spec.id)) this.emitStatus();
      return changed;
    } catch (err) {
      this.specErrors.set(
        spec.id,
        err instanceof Error ? err.message : String(err),
      );
      this.emitStatus();
      return false;
    }
  }

  /** extract → save. Returns true when the spec got a new version or its removed flag changed. */
  private async processSpec(
    spec: FoundSpec,
    stored: StoredSpec | undefined,
  ): Promise<boolean> {
    const result = await extract(spec);
    if (result.kind === 'unreadable') return false; // half-written or permission denied: retry on next event

    if (result.kind === 'absent') {
      if (!stored || stored.sourceRemoved) return false;
      await this.vault.setSourceRemoved(spec.id, true, this.now());
      return true;
    }

    const at = this.now();
    const oid = await this.vault.save({
      spec,
      content: result.content,
      files: result.files,
      skipped: result.skipped,
      at,
    });
    if (oid) {
      this.lastSavedAt = at.toISOString();
      this.saveError = null;
      this.emitStatus();
      return true;
    }
    // Unchanged content: save leaves the flag alone, so a spec that came back must be restored here.
    if (stored?.sourceRemoved) {
      await this.vault.setSourceRemoved(spec.id, false, this.now());
      return true;
    }
    return false;
  }

  // --- events -----------------------------------------------------------------------------

  private setState(state: SyncStatus['state']): void {
    if (this.state === state) return;
    this.state = state;
    this.emitStatus();
  }

  private emitStatus(): void {
    this.emit('status', this.status());
  }

  private emitChanged(ids: string[]): void {
    if (ids.length > 0) this.emit('specs-changed', [...new Set(ids)]);
  }
}
