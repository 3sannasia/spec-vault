import fs from 'node:fs';
import os from 'node:os';
import git from 'isomorphic-git';
import { type Library, unsafeEntryAt } from '../library/library';
import type { Settings } from '../settings';
import type { RepoInfo } from './account';
import { fetchRemote, NoMainBranchError, pushRemote } from './remote';

export type RepoCheck =
  | { kind: 'empty' }
  | { kind: 'resume' }
  | {
      kind: 'takeover';
      macName: string;
      lastPushAt: string | null;
      specCount: number;
      versionCount: number;
    }
  | { kind: 'refused'; reason: 'public' | 'not-a-library' };

export const REFUSAL_COPY = {
  public:
    'This repo is public. Spec Vault only backs up to private repos. Make it private on GitHub or choose another repo.',
  'not-a-library':
    "This repo already has files that Spec Vault didn't create. Choose an empty private repo.",
} as const;

export interface ConnectDeps {
  library: Library;
  settings: Settings;
  token: string;
  /** How the token was obtained; recorded in settings. Defaults to 'token'. */
  auth?: 'app' | 'token';
  /** This Mac's name, written into the marker on takeover. Defaults to the host name. */
  macName?: string;
}

/** Decides whether the repo can be used. Resets the local library to the fetched head (it is rebuilt before every push). */
export async function checkRepo(
  repo: RepoInfo,
  deps: ConnectDeps,
): Promise<RepoCheck> {
  if (!repo.private) return { kind: 'refused', reason: 'public' };
  const { library, settings } = deps;
  let oid: string | null;
  try {
    oid = await fetchRemote(library.directory, repo.cloneUrl, deps.token);
  } catch (e) {
    // Branches but no main: not empty, and not something Spec Vault made.
    if (e instanceof NoMainBranchError)
      return { kind: 'refused', reason: 'not-a-library' };
    throw e;
  }
  if (oid === null) return { kind: 'empty' };
  // A symlink or submodule link is never checked out (it could lead writes outside the library).
  if ((await unsafeEntryAt(library.directory, oid)) !== null)
    return { kind: 'refused', reason: 'not-a-library' };
  await library.resetTo(oid);
  const marker = await library.readMarker();
  if (!marker) return { kind: 'refused', reason: 'not-a-library' };
  if (marker.macId === settings.macId) return { kind: 'resume' };
  const log = await git.log({ fs, dir: library.directory, ref: oid });
  // The other Mac's last push is the head commit's time.
  const headTime = log[0]?.commit.committer.timestamp;
  return {
    kind: 'takeover',
    macName: marker.macName,
    lastPushAt:
      typeof headTime === 'number'
        ? new Date(headTime * 1000).toISOString()
        : null,
    specCount: Object.keys(marker.paths).length,
    versionCount: log.length,
  };
}

/** Records the connection. For takeover, commits and pushes the marker rewritten for this Mac; a failed push saves nothing. */
export async function adopt(
  repo: RepoInfo,
  check: RepoCheck,
  deps: ConnectDeps,
): Promise<void> {
  if (check.kind === 'refused') return;
  const { library, settings } = deps;
  // Sync bookmarks carry over only when reconnecting to the same repo.
  const saved = settings.github;
  const prior = saved && saved.repo === repo.fullName ? saved : null;
  const base = {
    repo: repo.fullName,
    cloneUrl: repo.cloneUrl,
    htmlUrl: repo.htmlUrl,
    auth: deps.auth ?? 'token',
  };
  if (check.kind === 'empty') {
    await library.resetTo(null);
    await settings.setGithub({
      ...base,
      lastPushedVaultOid: null,
      lastPushedRemoteOid: null,
      lastPushAt: null,
    });
    return;
  }
  const remoteOid = await git.resolveRef({
    fs,
    dir: library.directory,
    ref: 'refs/remotes/origin/main',
  });
  await library.resetTo(remoteOid);
  if (check.kind === 'resume') {
    // Keep the last pushed oid when the remote still builds on it, so commits made on GitHub since
    // then are checked for edits to managed files before the next push.
    const saved = prior?.lastPushedRemoteOid ?? null;
    const keep =
      saved !== null &&
      (saved === remoteOid ||
        (await git
          .isDescendent({
            fs,
            dir: library.directory,
            oid: remoteOid,
            ancestor: saved,
            depth: -1,
          })
          .catch(() => false)));
    // One-spec backups made to this same repo are still on it.
    await settings.setGithub(
      {
        ...base,
        lastPushedVaultOid: prior?.lastPushedVaultOid ?? null,
        lastPushedRemoteOid: keep ? saved : remoteOid,
        lastPushAt: prior?.lastPushAt ?? null,
      },
      { keepAhead: prior !== null },
    );
    return;
  }
  // Push the rewritten marker now: the push cycle resets to the fetched head, so a local-only commit would be lost.
  await library.continueOn(settings.macId, deps.macName ?? os.hostname());
  await pushRemote(library.directory, repo.cloneUrl, deps.token);
  const pushed = await library.head();
  await settings.setGithub({
    ...base,
    lastPushedVaultOid: null,
    lastPushedRemoteOid: pushed,
    lastPushAt: null,
  });
}
