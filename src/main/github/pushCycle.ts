import fs from 'node:fs';
import git from 'isomorphic-git';
import type { ConflictInfo } from '../../shared/types';
import {
  type Library,
  LIBRARY_MARKER,
  type LibraryMarker,
  unsafeEntryAt,
} from '../library/library';
import type { GithubSettings, Settings } from '../settings';
import type { Vault, VaultChange } from '../vault/vault';
import type { RepoInfo } from './account';
import {
  fetchRemote,
  GithubAuthError,
  GithubNetworkError,
  outsideTouched,
  pushRemote,
} from './remote';

export const PUBLIC_MESSAGE =
  'Your library repo is now public, so syncing is paused. Make it private again on GitHub, or connect another repo.';
export const TAKEN_OVER_MESSAGE =
  'Another Mac is now backing up to this library, so this Mac has stopped pushing.';
export const unsafeMessage = (p: string) =>
  `Your library repo on GitHub contains a link Spec Vault can't safely use (${p}). Remove it on GitHub to keep syncing.`;
export const conflictMessage = (name: string) =>
  `${name} was edited on GitHub. Use your Mac's version to keep syncing.`;

/** GitHub says the repo does not exist (or this sign-in cannot see it). */
export class RepoMissingError extends Error {}
/** The connection was dropped (disconnect) while a cycle ran. */
export class CycleCancelledError extends Error {}

/** Rejects with GithubNetworkError when p takes longer than ms. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new GithubNetworkError('GitHub took too long to respond')),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** API errors (Octokit, already token-scrubbed) as our error kinds. */
export function apiError(e: unknown): unknown {
  if (e instanceof GithubNetworkError || e instanceof GithubAuthError) return e;
  const status = (e as { status?: unknown })?.status;
  if (status === 401 || status === 403)
    return new GithubAuthError('GitHub refused the sign-in');
  if (status === 404)
    return new RepoMissingError('GitHub cannot find the repo');
  if (typeof status !== 'number' || status >= 500)
    return new GithubNetworkError('GitHub could not be reached');
  return e;
}

export type CycleOutcome =
  | { kind: 'done' }
  | {
      kind: 'paused';
      reason: 'public' | 'taken-over' | 'conflict' | 'unsafe';
      message: string;
      conflict: ConflictInfo | null;
      fetchedOid: string | null;
    };

export interface CycleDeps {
  vault: Vault;
  library: Library;
  settings: Settings;
  getRepo(fullName: string): Promise<RepoInfo>;
  token: string;
  macName: string;
  now(): Date;
  timeoutMs: number;
  /** The locked set right now, including locks not yet saved. */
  locked(): Set<string>;
  /** Bumped on every lock change. */
  lockEpoch(): number;
  /** Specs unlocked since the last push: their waiting versions go up as one commit, the latest. */
  unlocked(): Set<string>;
  /** Called after a push lands with the unlocked ids it carried. */
  pushedUnlocked(ids: Set<string>): Promise<void>;
  /** False once the connection was dropped. */
  alive(): boolean;
  /** The last push started but not confirmed (it may have landed). */
  attempt(): PushAttempt | null;
  setAttempt(a: PushAttempt | null): void;
  /** A one-spec backup: only these specs' versions go up, the others keep waiting. */
  only: Set<string> | null;
}

/**
 * A push in flight. `only` is set for a one-spec backup, which leaves the vault bookmark alone,
 * unless `emptied`: it went into an empty repo, so nothing else is on GitHub any more.
 */
export interface PushAttempt {
  remote: string;
  vault: string;
  only?: string[];
  emptied?: boolean;
}

/**
 * Tells which vault versions a one-spec backup already pushed (at or before the spec's ahead oid,
 * by position in the vault history), so no later push sends them again.
 */
export async function pushedAhead(
  vault: Vault,
  ahead: Record<string, string>,
): Promise<(c: VaultChange) => boolean> {
  if (Object.keys(ahead).length === 0) return () => false;
  const order = await vault.commitOrder();
  return (c) => {
    const a = ahead[c.meta.id];
    if (a === undefined) return false;
    const pa = order.get(a);
    const pc = order.get(c.oid);
    return pa !== undefined && pc !== undefined && pc <= pa;
  };
}

async function readAt(
  dir: string,
  oid: string,
  filepath: string,
): Promise<string | null> {
  try {
    return new TextDecoder().decode(
      (await git.readBlob({ fs, dir, oid, filepath })).blob,
    );
  } catch {
    return null;
  }
}

/** Vault versions after base up to head, oldest first; an unknown base replays everything. */
async function changesUpTo(
  vault: Vault,
  base: string | null,
  head: string,
): Promise<VaultChange[]> {
  let changes: VaultChange[];
  try {
    changes = await vault.changesSince(base);
  } catch (e) {
    if (!/vault history does not contain/.test(String((e as Error)?.message)))
      throw e;
    changes = await vault.changesSince(null);
  }
  const i = changes.findIndex((c) => c.oid === head);
  return i >= 0 ? changes.slice(0, i + 1) : changes;
}

/** True when no commit after `from` names a locked spec (its GitHub copy stays as it was). */
async function freeOfLocked(
  dir: string,
  from: string | null,
  to: string | null,
  locked: Set<string>,
) {
  if (!to || to === from) return true;
  for (const { oid, commit } of await git.log({ fs, dir, ref: to })) {
    if (oid === from) break;
    for (const m of commit.message.matchAll(/^spec: (\S+)$/gm))
      if (locked.has(m[1])) return false;
  }
  return true;
}

async function conflictInfo(
  d: CycleDeps,
  fetched: string,
  marker: LibraryMarker | null,
  p: string,
): Promise<ConflictInfo> {
  const githubText = (await readAt(d.library.directory, fetched, p)) ?? '';
  const entry = Object.entries(marker?.paths ?? {}).find(
    ([, lp]) => p === lp || p.startsWith(`${lp}/`),
  );
  if (!entry)
    return { path: p, specId: '', specName: p, githubText, macText: '' };
  const [specId, lp] = entry;
  const cur = (await d.vault.currentVersions()).find(
    (c) => c.meta.id === specId,
  );
  let macText = '';
  if (cur) {
    const sub = p === lp ? null : p.slice(lp.length + 1);
    macText =
      sub === null || sub === 'SKILL.md' ? cur.content : (cur.files[sub] ?? '');
  }
  return {
    path: p,
    specId,
    specName: cur?.meta.name ?? lp.split('/').pop()!,
    githubText,
    macText,
  };
}

/**
 * One push: check the repo is private, fetch, stop for another Mac or an outside edit to a managed
 * file, rebuild the library on the fetched head from the vault (locked specs left out), then push.
 * Never forces. Throws PushRejectedError, GithubNetworkError, GithubAuthError, RepoMissingError.
 */
export async function runCycle(d: CycleDeps): Promise<CycleOutcome> {
  const { library, settings, vault } = d;
  const g0 = settings.github as GithubSettings;
  let info: RepoInfo;
  try {
    info = await withTimeout(d.getRepo(g0.repo), d.timeoutMs);
  } catch (e) {
    throw apiError(e);
  }
  if (!info.private)
    return {
      kind: 'paused',
      reason: 'public',
      message: PUBLIC_MESSAGE,
      conflict: null,
      fetchedOid: null,
    };

  const dir = library.directory;
  const fetched = await withTimeout(
    fetchRemote(dir, g0.cloneUrl, d.token),
    d.timeoutMs,
  );
  // A push that timed out or failed after sending may have landed: if so, it is our base.
  const a = d.attempt();
  if (
    a &&
    fetched &&
    (fetched === a.remote ||
      (await git
        .isDescendent({ fs, dir, oid: fetched, ancestor: a.remote, depth: -1 })
        .catch(() => false)))
  ) {
    if (a.only) {
      await settings.updateGithub(
        {
          lastPushedRemoteOid: a.remote,
          ...(a.emptied ? { lastPushedVaultOid: null } : {}),
        },
        { ids: a.only, oid: a.vault },
      );
    } else {
      await settings.updateGithub({
        lastPushedRemoteOid: a.remote,
        lastPushedVaultOid: a.vault,
      });
    }
  }
  d.setAttempt(null);
  const g = settings.github as GithubSettings;
  let remoteBase = g.lastPushedRemoteOid;
  let vaultBase = g.lastPushedVaultOid;
  if (fetched === null) {
    // The repo was emptied: send the whole history again.
    if (remoteBase !== null) vaultBase = null;
    remoteBase = null;
  }

  if (!d.alive()) throw new CycleCancelledError('disconnected');
  // A symlink or submodule link from GitHub could point a later write outside the library: stop.
  const unsafe = fetched ? await unsafeEntryAt(dir, fetched) : null;
  if (unsafe !== null) {
    return {
      kind: 'paused',
      reason: 'unsafe',
      message: unsafeMessage(unsafe),
      conflict: null,
      fetchedOid: fetched,
    };
  }
  await library.resetTo(fetched);
  const fetchedMarker = fetched ? await library.readMarker() : null;
  if (fetchedMarker && fetchedMarker.macId !== settings.macId) {
    return {
      kind: 'paused',
      reason: 'taken-over',
      message: TAKEN_OVER_MESSAGE,
      conflict: null,
      fetchedOid: fetched,
    };
  }
  if (fetched !== null && fetched !== remoteBase) {
    // managedPaths holds each spec's path itself, so a skill folder's entry covers every file below it.
    // Locked specs (and ones unlocked since the last push, whose Mac version goes on top) and specs
    // deleted from Spec Vault aren't managed: edits on GitHub to them are kept.
    const present = new Set((await vault.listSpecs()).map((s) => s.id));
    const managed = fetchedMarker
      ? library.managedPaths(
          fetchedMarker,
          new Set([
            ...d.locked(),
            ...d.unlocked(),
            ...Object.keys(fetchedMarker.paths).filter(
              (id) => !present.has(id),
            ),
          ]),
        )
      : new Set(['README.md', LIBRARY_MARKER]);
    const touched = await outsideTouched(dir, remoteBase, fetched, managed);
    if (touched.length > 0) {
      const conflict = await conflictInfo(
        d,
        fetched,
        fetchedMarker,
        touched[0],
      );
      return {
        kind: 'paused',
        reason: 'conflict',
        message: conflictMessage(conflict.specName),
        conflict,
        fetchedOid: fetched,
      };
    }
  }

  for (let tries = 0; ; tries++) {
    const epoch = d.lockEpoch();
    const locked = d.locked();
    const unlocked = new Set([...d.unlocked()].filter((id) => !locked.has(id)));
    const marker: LibraryMarker = fetchedMarker
      ? structuredClone(fetchedMarker)
      : {
          version: 1,
          macId: settings.macId,
          macName: d.macName,
          paths: {},
          projectNames: {},
        };
    const head = await vault.headOid();
    const current = await vault.currentVersions(head);
    const present = new Set(current.map((c) => c.meta.id));
    const only = d.only
      ? new Set([...d.only].filter((id) => !locked.has(id) && present.has(id)))
      : null;
    // An empty repo holds nothing a one-spec backup sent: everything goes up again.
    const ahead = fetched === null ? {} : settings.aheadSpecs;
    const already = await pushedAhead(vault, ahead);
    for (const c of await changesUpTo(vault, vaultBase, head)) {
      // Locked and deleted specs' versions never go up; an unlocked spec's go up as its latest only.
      // Versions a one-spec backup already sent are not sent again.
      const id = c.meta.id;
      if (only && !only.has(id)) continue;
      if (
        !locked.has(id) &&
        !unlocked.has(id) &&
        present.has(id) &&
        !already(c)
      )
        await library.apply(c, marker);
    }
    await library.reconcile(
      current,
      locked,
      marker,
      d.now(),
      only ? { only } : {},
    );
    const libHead = await library.head();
    const clean = await freeOfLocked(dir, fetched, libHead, d.locked());
    if (!d.alive()) throw new CycleCancelledError('disconnected');
    // The last check before anything leaves this Mac: a lock made while building means rebuild.
    if (clean && epoch === d.lockEpoch()) {
      const pushed = libHead !== null && libHead !== fetched;
      if (pushed) {
        d.setAttempt({
          remote: libHead,
          vault: head,
          ...(only ? { only: [...only], emptied: fetched === null } : {}),
        });
        await withTimeout(pushRemote(dir, g.cloneUrl, d.token), d.timeoutMs);
        d.setAttempt(null);
      }
      const lastPush = pushed ? { lastPushAt: d.now().toISOString() } : {};
      if (only) {
        // The other specs keep waiting: the vault bookmark stays, and these specs are marked ahead.
        // Into an empty repo, the bookmark goes back to the start so the others' whole history
        // still goes up (and earlier one-spec backups are forgotten).
        await settings.updateGithub(
          {
            lastPushedRemoteOid: libHead ?? fetched,
            ...(fetched === null ? { lastPushedVaultOid: null } : {}),
            ...lastPush,
          },
          { ids: only, oid: head },
        );
        await d.pushedUnlocked(
          new Set([...unlocked].filter((id) => only.has(id))),
        );
        return { kind: 'done' };
      }
      await settings.updateGithub({
        lastPushedVaultOid: head,
        lastPushedRemoteOid: libHead ?? fetched,
        ...lastPush,
      });
      const order = await vault.commitOrder();
      const at = order.get(head) ?? -1;
      const saved = settings.aheadSpecs;
      await settings.clearAhead(
        Object.keys(saved).filter((id) => (order.get(saved[id]) ?? -1) <= at),
      );
      await d.pushedUnlocked(unlocked);
      return { kind: 'done' };
    }
    if (tries >= 4)
      throw new Error('Spec locks kept changing while preparing the push');
    await library.resetTo(fetched);
  }
}

/** spec id → its entry file on GitHub as of oid (a skill's SKILL.md, otherwise the file itself). */
export async function entriesAt(
  dir: string,
  oid: string | null,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!oid) return out;
  try {
    const text = await readAt(dir, oid, LIBRARY_MARKER);
    if (text === null) return out;
    const m = JSON.parse(text) as LibraryMarker;
    const files = new Set(await git.listFiles({ fs, dir, ref: oid }));
    for (const [id, p] of Object.entries(m.paths ?? {})) {
      if (files.has(`${p}/SKILL.md`)) out.set(id, `${p}/SKILL.md`);
      else if (files.has(p)) out.set(id, p);
    }
  } catch {
    // unreadable: nothing counts as pushed
  }
  return out;
}

/**
 * `<spec id>:<vault oid>` for every vault version a library commit up to oid carries (the
 * "spec:" and "vault:" lines each version's commit has). Versions sent only as a spec's latest
 * (after an unlock) have no such commit.
 */
export async function versionsAt(
  dir: string,
  oid: string | null,
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!oid) return out;
  try {
    for (const { commit } of await git.log({ fs, dir, ref: oid })) {
      const spec = /^spec: (\S+)$/m.exec(commit.message)?.[1];
      const v = /^vault: (\S+)$/m.exec(commit.message)?.[1];
      if (spec && v) out.add(`${spec}:${v}`);
    }
  } catch {
    // unreadable: nothing counts as pushed
  }
  return out;
}

/** The text of filepath at commit oid in the library repo, or null. */
export const libraryTextAt = readAt;
