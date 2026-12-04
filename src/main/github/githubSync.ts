import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import git from 'isomorphic-git';
import type {
  GithubState,
  SpecSyncStatus,
  StoredSpec,
  VersionInfo,
} from '../../shared/types';
import type { Library } from '../library/library';
import type { Settings } from '../settings';
import type { Vault } from '../vault/vault';
import { GithubApi, type RepoInfo, startDeviceSignIn } from './account';
import { deviceSignInAvailable, installUrl } from './config';
import { adopt, checkRepo, type RepoCheck, REFUSAL_COPY } from './connector';
import {
  CycleCancelledError,
  entriesAt,
  libraryTextAt,
  type PushAttempt,
  pushedAhead,
  RepoMissingError,
  runCycle,
  versionsAt,
  withTimeout,
} from './pushCycle';
import {
  GithubAuthError,
  GithubNetworkError,
  ProtectedBranchError,
  PushRejectedError,
} from './remote';
import {
  AUTH_MESSAGE,
  batchCounts,
  blobUrl,
  connectError,
  failedMessage,
  missingMessage,
  networkMessage,
  PROTECTED_MESSAGE,
  type PushView,
  refreshMessage,
  statusesFor,
} from './syncStatus';
import type { TokenStore } from './tokenStore';

/** The GitHub API calls GithubSync uses (GithubApi in production, a stub in tests). */
export type RepoApi = Pick<
  GithubApi,
  'getRepo' | 'listReachableRepos' | 'hasInstallation' | 'parseRepoUrl'
>;

export interface GithubSyncOptions {
  vault: Vault;
  settings: Settings;
  library: Library;
  tokens: TokenStore;
  now?: () => Date;
  /** Batch countdown, 60 s. */
  batchMs?: number;
  /** Network retry schedule; the last value repeats. */
  retryMs?: number[];
  /** Limit for each GitHub request, 60 s. */
  timeoutMs?: number;
  api?: (token: string, kind: 'app' | 'token') => RepoApi;
  deviceSignIn?: typeof startDeviceSignIn;
  deviceSignInAvailable?: () => boolean;
  installUrl?: () => string;
  /** Name written into a new library's marker; defaults to the host name. */
  macName?: string;
}

type SyncKind =
  | 'uploading'
  | 'idle'
  | 'waiting'
  | 'pushing'
  | 'error'
  | 'paused';
type SyncState = Extract<GithubState, { kind: SyncKind }>;

interface PendingConnect {
  token: string;
  auth: 'app' | 'token';
  repos: RepoInfo[];
  repo?: RepoInfo;
  check?: RepoCheck;
}

/**
 * Backs the vault up to the connected GitHub library repo: batches changes for batchMs, pushes one
 * cycle at a time, keeps locked specs out, pauses on unsafe repo states and retries network failures.
 * Events: 'state' (GithubState) and 'statuses' (per-spec statuses may have changed).
 */
export class GithubSync extends EventEmitter {
  private readonly vault: Vault;
  private readonly settings: Settings;
  private readonly library: Library;
  private readonly tokens: TokenStore;
  private readonly now: () => Date;
  private readonly batchMs: number;
  private readonly retryMs: number[];
  private readonly timeoutMs: number;
  private readonly makeApi: (token: string, kind: 'app' | 'token') => RepoApi;
  private readonly deviceSignIn: typeof startDeviceSignIn;
  private readonly hasDeviceSignIn: () => boolean;
  private readonly installUrl: () => string;
  private readonly macName: string;

  private current: GithubState;
  /** The last sync state, shown again when a connect flow is cancelled. */
  private syncState: SyncState | null = null;
  private token: string | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  /** Bumped on connect and disconnect so a cycle from an older connection stops. */
  private session = 0;
  /** Bumped when a connect flow starts or is cancelled. */
  private connectGen = 0;
  private pending: PendingConnect | null = null;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryIndex = 0;
  /** The last refresh failed; the error state shown is about that, not a push. */
  private refreshFailing = false;
  private uploading = false;
  private stopped = false;
  private conflictOid: string | null = null;
  private attempt: PushAttempt | null = null;

  /** Specs with vault versions after lastPushedVaultOid. */
  private changedIds = new Set<string>();
  /** Every spec id in the vault, as of the last refresh. */
  private specIds: string[] = [];
  /** spec id → entry file on GitHub, from the marker at lastPushedRemoteOid. */
  private entries = new Map<string, string>();
  /** Lock changes not yet saved to settings. */
  private lockOverrides = new Map<string, boolean>();
  private lockEpoch = 0;

  constructor(opts: GithubSyncOptions) {
    super();
    this.vault = opts.vault;
    this.settings = opts.settings;
    this.library = opts.library;
    this.tokens = opts.tokens;
    this.now = opts.now ?? (() => new Date());
    this.batchMs = opts.batchMs ?? 60_000;
    this.retryMs =
      opts.retryMs && opts.retryMs.length > 0
        ? opts.retryMs
        : [30_000, 60_000, 300_000];
    this.timeoutMs = opts.timeoutMs ?? 60_000;
    this.makeApi =
      opts.api ?? ((token, kind) => new GithubApi(token, undefined, kind));
    this.deviceSignIn = opts.deviceSignIn ?? startDeviceSignIn;
    this.hasDeviceSignIn = opts.deviceSignInAvailable ?? deviceSignInAvailable;
    this.installUrl = opts.installUrl ?? installUrl;
    this.macName = opts.macName ?? os.hostname();
    this.current = {
      kind: 'disconnected',
      deviceSignIn: this.hasDeviceSignIn(),
    };
  }

  // --- state -------------------------------------------------------------------------------

  state(): GithubState {
    return this.current;
  }

  private connected(): boolean {
    return this.token !== null && this.settings.github !== null;
  }

  private repoName(): string {
    return this.settings.github?.repo ?? '';
  }

  private lastPushAt(): string | null {
    return this.settings.github?.lastPushAt ?? null;
  }

  private setState(s: GithubState): void {
    this.current = s;
    if (
      s.kind === 'uploading' ||
      s.kind === 'idle' ||
      s.kind === 'waiting' ||
      s.kind === 'pushing' ||
      s.kind === 'error' ||
      s.kind === 'paused'
    ) {
      this.syncState = s;
    }
    this.emit('state', s);
    this.emit('statuses');
  }

  private disconnectedState(): GithubState {
    return { kind: 'disconnected', deviceSignIn: this.hasDeviceSignIn() };
  }

  private restingState(): GithubState {
    if (!this.connected()) return this.disconnectedState();
    return (
      this.syncState ?? {
        kind: 'idle',
        repo: this.repoName(),
        lastPushAt: this.lastPushAt(),
      }
    );
  }

  private inConnectFlow(): boolean {
    const k = this.current.kind;
    return (
      k === 'signing-in' ||
      k === 'needs-install' ||
      k === 'choose-repo' ||
      k === 'confirm-takeover'
    );
  }

  /** Shows a sync state, unless a connect flow is on screen (then it is shown when that ends). */
  private setSyncState(s: SyncState): void {
    if (this.inConnectFlow()) {
      this.syncState = s;
      this.emit('statuses');
    } else {
      this.setState(s);
    }
  }

  // --- statuses ----------------------------------------------------------------------------

  private lockedSet(): Set<string> {
    const out = new Set(this.settings.lockedSpecs);
    for (const [id, locked] of this.lockOverrides) {
      if (locked) out.add(id);
      else out.delete(id);
    }
    return out;
  }

  /**
   * Specs unlocked since the last push (saved in settings, plus unlocks not yet saved): they wait
   * for the next push even when GitHub still has a copy. A failed save drops the override, so the
   * saved state comes back.
   */
  private unlockedSet(): Set<string> {
    const saved = this.settings.lockedSpecs;
    const out = new Set(this.settings.unlockedSpecs);
    for (const [id, locked] of this.lockOverrides) {
      if (locked) out.delete(id);
      else if (saved.includes(id)) out.add(id);
    }
    return out;
  }

  private view(): PushView {
    return {
      connected: this.connected(),
      locked: this.lockedSet(),
      changed: new Set([...this.changedIds, ...this.unlockedSet()]),
      entries: this.entries,
      failing:
        this.syncState?.kind === 'error' || this.syncState?.kind === 'paused',
    };
  }

  syncStatusFor(specs: StoredSpec[]): Map<string, SpecSyncStatus> {
    return statusesFor(specs, this.view());
  }

  /** A copy of this spec is in the last pushed library; false when not connected. */
  onGithub(id: string): boolean {
    return this.connected() && this.entries.has(id);
  }

  githubUrlFor(meta: StoredSpec): string | null {
    const g = this.settings.github;
    if (!g || !this.connected() || this.lockedSet().has(meta.id)) return null;
    const entry = this.entries.get(meta.id);
    if (!entry) return null;
    return blobUrl(g.htmlUrl, entry);
  }

  /** What the library holds at lastPushedRemoteOid, read once per push. */
  private pushedCache: {
    oid: string;
    versions: Set<string>;
    entries: Map<string, string>;
  } | null = null;

  /**
   * Sets `pushed` on a spec's versions (newest first). A version is pushed when the last pushed
   * library state on GitHub has a commit carrying it, or when it is the newest version whose text
   * is the spec's copy there (an unlocked spec's latest goes up in the index commit). Versions
   * recorded while the spec was locked, or still waiting, never have either. All false while
   * GitHub isn't connected.
   */
  async markPushed(
    id: string,
    versions: VersionInfo[],
  ): Promise<VersionInfo[]> {
    const out = versions.map((v) => ({ ...v, pushed: false }));
    const oid = this.connected()
      ? (this.settings.github?.lastPushedRemoteOid ?? null)
      : null;
    if (oid === null) return out;
    const dir = this.library.directory;
    if (this.pushedCache?.oid !== oid) {
      this.pushedCache = {
        oid,
        versions: await versionsAt(dir, oid),
        entries: await entriesAt(dir, oid),
      };
    }
    const { versions: sent, entries } = this.pushedCache;
    for (const v of out) v.pushed = sent.has(`${id}:${v.oid}`);
    const entry = entries.get(id);
    const copy = entry ? await libraryTextAt(dir, oid, entry) : null;
    if (!entry || copy === null) return out;
    // A skill's supporting files are part of a version: the whole file set must match.
    const base = entry.endsWith('/SKILL.md') ? entry.slice(0, -8) : null;
    const held: Record<string, string> = {};
    if (base !== null) {
      for (const f of await git.listFiles({ fs, dir, ref: oid })) {
        if (f.startsWith(base) && f !== entry)
          held[f.slice(base.length)] = (await libraryTextAt(dir, oid, f)) ?? '';
      }
    }
    const sameFiles = (a: Record<string, string>) => {
      const k = Object.keys(a);
      return (
        k.length === Object.keys(held).length &&
        k.every((n) => a[n] === held[n])
      );
    };
    for (const v of out) {
      if (v.pushed) break; // a newer version went up as its own commit
      const got = await this.vault
        .readVersionFiles(id, v.oid)
        .catch(() => null);
      if (got && got.content === copy && sameFiles(got.files)) {
        v.pushed = true;
        break;
      }
    }
    return out;
  }

  /** Re-reads what is pushed and what is waiting. Runs in the chain. */
  private async refresh(): Promise<void> {
    const g = this.settings.github;
    if (!g) {
      this.changedIds = new Set();
      this.entries = new Map();
      return;
    }
    let changes;
    try {
      changes = await this.vault.changesSince(g.lastPushedVaultOid);
    } catch {
      changes = await this.vault.changesSince(null);
    }
    // Versions a one-spec backup already sent aren't waiting.
    const already = await pushedAhead(this.vault, this.settings.aheadSpecs);
    this.changedIds = new Set(
      changes.filter((c) => !already(c)).map((c) => c.meta.id),
    );
    this.specIds = (await this.vault.listSpecs()).map((s) => s.id);
    this.entries = await entriesAt(
      this.library.directory,
      g.lastPushedRemoteOid,
    );
    this.emit('statuses');
  }

  // --- the chain and timers ----------------------------------------------------------------

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Resolves once every queued operation (pushes, refreshes, connects) has finished. */
  async settled(): Promise<void> {
    let c: Promise<unknown>;
    do {
      c = this.chain;
      await c;
    } while (c !== this.chain);
  }

  private clearTimers(): void {
    if (this.batchTimer) clearTimeout(this.batchTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.batchTimer = null;
    this.retryTimer = null;
  }

  /** Loads the saved sign-in and picks up versions recorded while the app was closed. */
  async start(): Promise<void> {
    this.stopped = false;
    const g = this.settings.github;
    const token = g ? await this.tokens.load() : null;
    if (!g || !token) {
      this.setState(this.disconnectedState());
      return;
    }
    this.token = token;
    this.setState({ kind: 'idle', repo: g.repo, lastPushAt: g.lastPushAt });
    await this.refreshThenBatch(this.now());
  }

  /**
   * Re-reads what is waiting, then starts or updates the batch. If reading fails, shows an error
   * and tries again on the retry schedule, so a waiting version is never shown as backed up.
   */
  private async refreshThenBatch(t: Date): Promise<void> {
    const session = this.session;
    try {
      await this.enqueue(() => this.refresh());
    } catch {
      if (session !== this.session || !this.connected() || this.stopped) return;
      this.clearTimers();
      const ms =
        this.retryMs[Math.min(this.retryIndex, this.retryMs.length - 1)];
      this.retryIndex++;
      this.refreshFailing = true;
      this.setSyncState({
        kind: 'error',
        repo: this.repoName(),
        message: refreshMessage(Math.round(ms / 1000)),
        signInAgain: false,
        retryAt: new Date(this.now().getTime() + ms).toISOString(),
        lastPushAt: this.lastPushAt(),
      });
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.refreshThenBatch(t);
      }, ms);
      return;
    }
    if (session !== this.session) return;
    if (this.refreshFailing) {
      this.refreshFailing = false;
      this.retryIndex = 0;
      if (this.syncState?.kind === 'error') {
        this.setSyncState({
          kind: 'idle',
          repo: this.repoName(),
          lastPushAt: this.lastPushAt(),
        });
      }
    }
    this.maybeBatch(t);
  }

  /** Stops timers (app quit). A running push finishes. */
  stop(): void {
    this.stopped = true;
    this.clearTimers();
  }

  /** Starts (from idle) or updates (while waiting) the batch countdown; t is when the change came in. */
  private maybeBatch(t: Date): void {
    if (!this.connected() || this.stopped) return;
    const s = this.syncState;
    const { count, locked, needed } = batchCounts(this.specIds, this.view());
    if (s?.kind === 'waiting') {
      if (!needed) {
        this.clearTimers();
        this.setSyncState({
          kind: 'idle',
          repo: this.repoName(),
          lastPushAt: this.lastPushAt(),
        });
      } else {
        this.setSyncState({ ...s, count, locked });
      }
      return;
    }
    if (s?.kind !== 'idle' || !needed) {
      this.emit('statuses');
      return;
    }
    const pushAt = new Date(t.getTime() + this.batchMs);
    this.clearTimers();
    this.batchTimer = setTimeout(
      () => {
        this.batchTimer = null;
        void this.runPush().catch(() => undefined);
      },
      Math.max(0, pushAt.getTime() - this.now().getTime()),
    );
    this.setSyncState({
      kind: 'waiting',
      repo: this.repoName(),
      pushAt: pushAt.toISOString(),
      count,
      locked,
      lastPushAt: this.lastPushAt(),
    });
  }

  notifyVaultChanged(): void {
    if (!this.connected()) return;
    void this.refreshThenBatch(this.now());
  }

  pushNow(): Promise<void> {
    if (!this.connected()) return Promise.resolve();
    this.clearTimers();
    return this.runPush();
  }

  /**
   * Backs up one spec right away, in a push of its own after any running one. The other waiting
   * specs keep their batch timer. While paused or failing it does what pushNow does.
   */
  pushSpec(id: string): Promise<void> {
    if (!this.connected() || this.lockedSet().has(id)) return Promise.resolve();
    return this.enqueue(() => this.cycle(new Set([id])));
  }

  private runPush(): Promise<void> {
    return this.enqueue(() => this.cycle());
  }

  // --- the push cycle ----------------------------------------------------------------------

  private async cycle(onlyIds: Set<string> | null = null): Promise<void> {
    const token = this.token;
    const g = this.settings.github;
    if (!token || !g) return;
    const session = this.session;
    const before = this.syncState;
    let only = onlyIds;
    if (only && (before?.kind === 'error' || before?.kind === 'paused'))
      only = null; // the same as Back up all now in that state
    if (only && [...only].every((id) => this.lockedSet().has(id))) return;
    if (!only) this.clearTimers();
    this.refreshFailing = false;
    const kind = this.uploading ? 'uploading' : 'pushing';
    this.setSyncState({ kind, repo: g.repo, lastPushAt: g.lastPushAt });
    const api = this.makeApi(token, g.auth);
    const deps = {
      vault: this.vault,
      library: this.library,
      settings: this.settings,
      getRepo: (n: string) => api.getRepo(n),
      token,
      macName: this.macName,
      now: this.now,
      timeoutMs: this.timeoutMs,
      locked: () => this.lockedSet(),
      lockEpoch: () => this.lockEpoch,
      unlocked: () => this.unlockedSet(),
      pushedUnlocked: (ids: Set<string>) => this.settings.clearUnlocked(ids),
      alive: () => this.session === session,
      attempt: () => this.attempt,
      setAttempt: (a: PushAttempt | null) => {
        this.attempt = a;
      },
      only,
    };
    let outcome;
    try {
      try {
        outcome = await runCycle(deps);
      } catch (e) {
        if (!(e instanceof PushRejectedError)) throw e;
        // GitHub moved on between fetch and push: fetch again and rebuild, once.
        try {
          outcome = await runCycle(deps);
        } catch (e2) {
          throw e2 instanceof PushRejectedError
            ? new ProtectedBranchError('rejected twice')
            : e2;
        }
      }
    } catch (e) {
      if (session !== this.session) return;
      this.clearTimers(); // the retry schedule covers everything waiting
      await this.refresh().catch(() => undefined);
      this.fail(e);
      return;
    }
    if (session !== this.session) return;
    await this.refresh().catch(() => undefined);
    if (outcome.kind === 'paused') {
      this.clearTimers();
      this.conflictOid =
        outcome.reason === 'conflict' ? outcome.fetchedOid : null;
      this.setSyncState({
        kind: 'paused',
        repo: g.repo,
        reason: outcome.reason,
        message: outcome.message,
        conflict: outcome.conflict,
        lastPushAt: this.lastPushAt(),
      });
      // A public repo may be made private again, and an unsafe link removed: look again now and then.
      if (outcome.reason === 'public' || outcome.reason === 'unsafe')
        this.scheduleRetry(this.retryMs[this.retryMs.length - 1]);
      return;
    }
    this.retryIndex = 0;
    this.uploading = false;
    this.conflictOid = null;
    if (only && before?.kind === 'waiting' && this.batchTimer) {
      // The batch carries on with its original timer.
      this.setSyncState({ ...before, lastPushAt: this.lastPushAt() });
    } else {
      this.setSyncState({
        kind: 'idle',
        repo: g.repo,
        lastPushAt: this.lastPushAt(),
      });
    }
    this.maybeBatch(this.now());
  }

  private scheduleRetry(ms: number): void {
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.runPush().catch(() => undefined);
    }, ms);
  }

  private fail(e: unknown): void {
    const base = {
      kind: 'error' as const,
      repo: this.repoName(),
      lastPushAt: this.lastPushAt(),
    };
    if (e instanceof CycleCancelledError) return;
    if (e instanceof GithubAuthError) {
      this.setSyncState({
        ...base,
        message: AUTH_MESSAGE,
        signInAgain: true,
        retryAt: null,
      });
      return;
    }
    if (e instanceof ProtectedBranchError) {
      this.setSyncState({
        ...base,
        message: PROTECTED_MESSAGE,
        signInAgain: false,
        retryAt: null,
      });
      return;
    }
    const ms = this.retryMs[Math.min(this.retryIndex, this.retryMs.length - 1)];
    this.retryIndex++;
    const s = Math.round(ms / 1000);
    const message =
      e instanceof GithubNetworkError
        ? networkMessage(s)
        : e instanceof RepoMissingError
          ? missingMessage(this.repoName(), s)
          : failedMessage(s);
    this.setSyncState({
      ...base,
      message,
      signInAgain: false,
      retryAt: new Date(this.now().getTime() + ms).toISOString(),
    });
    this.scheduleRetry(ms);
  }

  // --- locks and conflicts -----------------------------------------------------------------

  /** Locks or unlocks a spec. Takes effect for pushes at once, before the setting is saved. */
  async setLocked(id: string, locked: boolean): Promise<void> {
    this.lockOverrides.set(id, locked);
    this.lockEpoch++;
    this.maybeBatch(this.now());
    try {
      await this.settings.setLocked(id, locked);
    } catch (e) {
      if (this.lockOverrides.get(id) === locked) this.lockOverrides.delete(id);
      this.lockEpoch++;
      this.maybeBatch(this.now());
      this.emit('statuses');
      throw e;
    }
    if (this.lockOverrides.get(id) === locked) this.lockOverrides.delete(id);
    // Connected or not, the spec's status (local or not) changed.
    this.emit('statuses');
  }

  /** Accepts GitHub's outside commits as the base and puts this Mac's versions on top. */
  async useMacVersion(): Promise<void> {
    const s = this.syncState;
    if (
      !this.connected() ||
      s?.kind !== 'paused' ||
      s.reason !== 'conflict' ||
      !this.conflictOid
    )
      return;
    const oid = this.conflictOid;
    this.conflictOid = null;
    await this.enqueue(() =>
      this.settings.updateGithub({ lastPushedRemoteOid: oid }),
    );
    await this.pushNow();
  }

  // --- connecting --------------------------------------------------------------------------

  private chooseState(error: string | null): void {
    const repos = (this.pending?.repos ?? []).map((r) => ({
      fullName: r.fullName,
      private: r.private,
    }));
    this.setState({ kind: 'choose-repo', repos, error });
  }

  /** GitHub App device flow. Rejects (and returns to the previous state) if sign-in fails. */
  async beginDeviceSignIn(): Promise<void> {
    const gen = ++this.connectGen;
    this.pending = null;
    let token: string;
    try {
      token = await this.deviceSignIn((c) => {
        if (gen === this.connectGen)
          this.setState({
            kind: 'signing-in',
            userCode: c.userCode,
            verificationUri: c.verificationUri,
          });
      });
    } catch (e) {
      if (gen === this.connectGen) this.setState(this.restingState());
      throw new Error("Couldn't sign in to GitHub. Try again.", { cause: e });
    }
    if (gen !== this.connectGen) return;
    this.pending = { token, auth: 'app', repos: [] };
    await this.listRepos(gen);
  }

  private async listRepos(gen: number): Promise<void> {
    const p = this.pending;
    if (!p) return;
    const api = this.makeApi(p.token, p.auth);
    try {
      if (!(await withTimeout(api.hasInstallation(), this.timeoutMs))) {
        if (gen === this.connectGen)
          this.setState({
            kind: 'needs-install',
            installUrl: this.installUrl(),
          });
        return;
      }
      const repos = await withTimeout(api.listReachableRepos(), this.timeoutMs);
      if (gen !== this.connectGen) return;
      p.repos = repos;
      this.chooseState(null);
    } catch (e) {
      if (gen === this.connectGen) this.chooseState(connectError(e));
    }
  }

  /** The GitHub App was installed on github.com: list the repos it can reach. */
  async installDone(): Promise<void> {
    if (!this.pending) return;
    await this.listRepos(this.connectGen);
  }

  /** A pasted fine-grained token and the repo's URL (or owner/name). */
  async useToken(token: string, repoUrl: string): Promise<void> {
    this.connectGen++;
    this.pending = { token, auth: 'token', repos: [] };
    let fullName: string;
    try {
      fullName = this.makeApi(token, 'token').parseRepoUrl(repoUrl);
    } catch (e) {
      this.chooseState(e instanceof Error ? e.message : String(e));
      return;
    }
    await this.chooseRepo(fullName);
  }

  async chooseRepo(fullName: string): Promise<void> {
    const p = this.pending;
    if (!p) throw new Error('Sign in to GitHub first.');
    const gen = this.connectGen;
    const deps = {
      library: this.library,
      settings: this.settings,
      token: p.token,
      auth: p.auth,
      macName: this.macName,
    };
    let repo: RepoInfo;
    let check: RepoCheck;
    try {
      repo = await withTimeout(
        this.makeApi(p.token, p.auth).getRepo(fullName),
        this.timeoutMs,
      );
      check = await this.enqueue(() =>
        withTimeout(checkRepo(repo, deps), this.timeoutMs),
      );
    } catch (e) {
      if (gen === this.connectGen) this.chooseState(connectError(e));
      return;
    }
    if (gen !== this.connectGen) return;
    if (check.kind === 'refused') {
      this.chooseState(REFUSAL_COPY[check.reason]);
      return;
    }
    if (check.kind === 'takeover') {
      p.repo = repo;
      p.check = check;
      this.setState({
        kind: 'confirm-takeover',
        repo: repo.fullName,
        macName: check.macName,
        lastPushAt: check.lastPushAt,
        specCount: check.specCount,
        versionCount: check.versionCount,
      });
      return;
    }
    await this.finishConnect(repo, check);
  }

  /** "Continue this library on this Mac?" answered yes. */
  async confirmTakeover(): Promise<void> {
    const p = this.pending;
    if (!p?.repo || p.check?.kind !== 'takeover') return;
    await this.finishConnect(p.repo, p.check);
  }

  private async finishConnect(repo: RepoInfo, check: RepoCheck): Promise<void> {
    const p = this.pending as PendingConnect;
    const gen = this.connectGen;
    try {
      await this.enqueue(async () => {
        await withTimeout(
          adopt(repo, check, {
            library: this.library,
            settings: this.settings,
            token: p.token,
            auth: p.auth,
            macName: this.macName,
          }),
          this.timeoutMs,
        );
        await this.tokens.save(p.token);
      });
    } catch (e) {
      if (gen === this.connectGen) this.chooseState(connectError(e));
      return;
    }
    this.session++;
    this.clearTimers();
    this.token = p.token;
    this.pending = null;
    this.retryIndex = 0;
    this.conflictOid = null;
    this.attempt = null;
    this.uploading = true;
    this.syncState = null;
    this.setState({
      kind: 'uploading',
      repo: repo.fullName,
      lastPushAt: this.lastPushAt(),
    });
    await this.runPush();
  }

  /** Leaves a connect flow; the previous state shows again. */
  async cancelConnect(): Promise<void> {
    this.connectGen++;
    this.pending = null;
    this.setState(this.restingState());
  }

  /** Stops pushing and forgets the sign-in. The vault, library and sync bookmarks stay, so reconnecting resumes. */
  async disconnect(): Promise<void> {
    this.session++;
    this.connectGen++;
    this.clearTimers();
    this.token = null;
    this.pending = null;
    this.uploading = false;
    this.conflictOid = null;
    this.syncState = null;
    this.retryIndex = 0;
    this.refreshFailing = false;
    await this.tokens.clear();
    this.setState(this.disconnectedState());
  }
}
