import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { FoundSpec, Root, StoredSpec, SyncStatus } from '../../shared/types';
import { mask } from '../mask/mask';
import { discover, matchSpec } from '../sources/discover';
import { extract } from '../sources/extract';
import { isRelevantPath } from '../sources/toolPaths';
import type { ReadState } from '../state/readState';
import type { Vault } from '../vault/vault';

export interface SyncEngineOptions {
  vault: Vault;
  readState: ReadState;
  roots: Root[];
  debounceMs?: number;
  now?: () => Date;
}

const unreachableProblem = (p: string) => `Can't reach ${p}. Versions saved so far are kept.`;
const watcherProblem = (message: string) =>
  `Spec Vault stopped watching for changes: ${message}. Restart the app to resume.`;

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
  private readonly now: () => Date;

  private state: SyncStatus['state'] = 'starting';
  private unreachable = new Set<string>();
  private watcherError: string | null = null;
  private lastSavedAt: string | null = null;

  private watcher: FSWatcher | null = null;
  private timers = new Map<string, NodeJS.Timeout>();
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
    this.now = opts.now ?? (() => new Date());
  }

  status(): SyncStatus {
    const problems = [...this.unreachable].map(unreachableProblem);
    if (this.watcherError !== null) problems.push(watcherProblem(this.watcherError));
    return { state: this.state, problems, lastSavedAt: this.lastSavedAt };
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.emitStatus();

    // Watch first (events queue behind the scan), so nothing changed during the scan is missed.
    const watched: string[] = [];
    for (const root of this.roots) if (await isDir(root.path)) watched.push(root.path);
    this.watcher = chokidar.watch(watched, {
      ignoreInitial: true,
      followSymlinks: true,
      depth: 4,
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
      await this.scan(this.roots);
      if (this.vault.isNew && !this.stopped) {
        const specs = await this.vault.listSpecs();
        await this.readState.markAllSeen(specs.map((s) => ({ id: s.id, contentHash: s.contentHash })));
      }
    });
    if (this.stopped) return;
    if (this.state === 'starting') this.setState('watching');
  }

  async addRoot(root: Root): Promise<void> {
    if (this.stopped) return;
    if (!this.roots.some((r) => r.path === root.path)) this.roots.push(root);
    if (this.watcher && (await isDir(root.path))) this.watcher.add(root.path);
    await this.enqueue(() => this.scan([root]));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.wakeStart?.();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    const w = this.watcher;
    this.watcher = null;
    if (w) await w.close();
    await this.work;
  }

  // --- watching ---------------------------------------------------------------------------

  /** R3: ignore p only when no root containing it finds it relevant; never ignore a root. */
  private isIgnored(p: string): boolean {
    const abs = path.resolve(p);
    return !this.roots.some((r) => path.resolve(r.path) === abs || isRelevantPath(r, abs));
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

  private onWatcherError(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.watcherError = message;
    this.setState('error');
  }

  /** Runs fn after earlier work. The returned promise never rejects: a failed item is skipped and retried on the next event. */
  private enqueue(fn: () => Promise<void>): Promise<void> {
    const run = this.work.then(async () => {
      try {
        await fn();
      } catch {
        // unexpected vault/fs failure for this item: leave it, the next event or launch retries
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
      const { specs } = await discover(this.roots.filter((r) => r.path === p || isRelevantPath(r, p)));
      for (const spec of specs) {
        if (!spec.sourcePath.startsWith(prefix)) continue;
        if (await this.processSpec(spec, byId.get(spec.id))) changed.push(spec.id);
      }
      this.emitChanged(changed);
      return;
    }

    const found = await matchSpec(this.roots, p);
    if (found && (await this.processSpec(found, byId.get(found.id)))) changed.push(found.id);

    // Stored specs at (or, for a removed folder, below) this path that were not just found.
    for (const s of stored) {
      if (s.id === found?.id) continue;
      if (s.sourcePath !== p && s.resolvedPath !== p && !s.sourcePath.startsWith(prefix)) continue;
      // Still reachable through its resolved path (p was only an alias of it)?
      const again = await matchSpec(this.roots, s.resolvedPath);
      if (again && again.id === s.id) {
        if (await this.processSpec(again, s)) changed.push(s.id);
        continue;
      }
      if (s.sourceRemoved) continue;
      if (!(await isDir(s.rootPath))) {
        // The whole folder is gone (unmounted drive, removed project): keep its specs as they are.
        if (this.roots.some((r) => r.path === s.rootPath && r.userAdded) && !this.unreachable.has(s.rootPath)) {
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

  /** Catch-up scan of the given roots; only specs of these (reachable) roots can be marked removed. */
  private async scan(roots: Root[]): Promise<void> {
    const { specs, unreachable } = await discover(roots);
    const stored = await this.vault.listSpecs();
    const byId = new Map(stored.map((s) => [s.id, s]));
    const changed: string[] = [];

    for (const spec of specs) {
      if (this.stopped) return;
      if (await this.processSpec(spec, byId.get(spec.id))) changed.push(spec.id);
    }

    const foundPaths = new Set(specs.map((s) => s.resolvedPath));
    const scanned = new Set(roots.map((r) => r.path));
    const unreachableNow = new Set(unreachable);
    for (const s of stored) {
      if (this.stopped) return;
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
  }

  /** extract → mask → save. Returns true when the spec got a new version or its removed flag changed. */
  private async processSpec(spec: FoundSpec, stored: StoredSpec | undefined): Promise<boolean> {
    const result = await extract(spec);
    if (result.kind === 'unreadable') return false; // half-written or permission denied: retry on next event

    if (result.kind === 'absent') {
      if (!stored || stored.sourceRemoved) return false;
      await this.vault.setSourceRemoved(spec.id, true, this.now());
      return true;
    }

    const masked = mask(result.content, spec.format);
    const at = this.now();
    const oid = await this.vault.save({ spec, content: masked.content, secretsHidden: masked.masked, at });
    if (oid) {
      this.lastSavedAt = at.toISOString();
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
