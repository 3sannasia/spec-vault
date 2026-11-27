import type { SpecSyncStatus, StoredSpec } from '../../shared/types';
import { GithubAuthError, GithubNetworkError } from './remote';

export const AUTH_MESSAGE = 'Sign in to GitHub again to keep backing up.';
export const PROTECTED_MESSAGE =
  "GitHub refused the push. Check the repo's branch protection settings.";
export const networkMessage = (s: number) =>
  `Can't reach GitHub. Retrying in ${s}s.`;
export const missingMessage = (repo: string, s: number) =>
  `GitHub can't find ${repo}, or this sign-in can't reach it. Retrying in ${s}s.`;
export const refreshMessage = (s: number) =>
  `Spec Vault couldn't check what needs backing up. Retrying in ${s}s.`;
export const failedMessage = (s: number) =>
  `Couldn't back up to GitHub. Retrying in ${s}s.`;

/** Plain copy for a failure while connecting. */
export function connectError(e: unknown): string {
  const status = (e as { status?: unknown })?.status;
  if (e instanceof GithubAuthError || status === 401 || status === 403) {
    return "GitHub didn't accept this sign-in. Sign in again, or check the token.";
  }
  if (status === 404)
    return "GitHub can't find that repo, or this sign-in can't reach it. Check the name and the token's access.";
  if (
    e instanceof GithubNetworkError ||
    typeof status !== 'number' ||
    status >= 500
  ) {
    return "Can't reach GitHub. Check your connection and try again.";
  }
  return "Couldn't connect to GitHub. Try again.";
}

/** What is pushed and what is waiting, as GithubSync last read it. */
export interface PushView {
  connected: boolean;
  locked: Set<string>;
  /** Specs with vault versions after the last push. */
  changed: Set<string>;
  /** spec id → entry file on GitHub as of the last push. */
  entries: Map<string, string>;
  /** The sync state is error or paused. */
  failing: boolean;
}

const isPending = (v: PushView, id: string) =>
  v.changed.has(id) || !v.entries.has(id);

export function statusesFor(
  specs: StoredSpec[],
  v: PushView,
): Map<string, SpecSyncStatus> {
  const out = new Map<string, SpecSyncStatus>();
  for (const s of specs) {
    // A lock holds whether or not GitHub is connected, so a spec can be kept out of the first upload.
    if (v.locked.has(s.id)) out.set(s.id, 'local');
    else if (!v.connected) out.set(s.id, 'none');
    else if (isPending(v, s.id)) out.set(s.id, v.failing ? 'error' : 'pending');
    else out.set(s.id, 'ok');
  }
  return out;
}

/** Locked specs that are still on GitHub and will be removed by the next push (the same rule batchCounts uses). */
export function removingIds(specIds: string[], v: PushView): Set<string> {
  return new Set(
    specIds.filter(
      (id) => v.connected && v.locked.has(id) && v.entries.has(id),
    ),
  );
}

/**
 * What the next push would send: `count` unlocked specs waiting, `locked` specs held back (unpushed
 * versions or a removal from GitHub); `needed` when there is anything to push.
 */
export function batchCounts(
  specIds: string[],
  v: PushView,
): { count: number; locked: number; needed: boolean } {
  let count = 0;
  let held = 0;
  let removals = 0;
  for (const id of specIds) {
    if (!v.locked.has(id)) {
      if (isPending(v, id)) count++;
    } else if (v.changed.has(id) || v.entries.has(id)) {
      held++;
      if (v.entries.has(id)) removals++;
    }
  }
  return { count, locked: held, needed: count > 0 || removals > 0 };
}

/** `<htmlUrl>/blob/main/<entry>`, each path segment encoded. */
export function blobUrl(htmlUrl: string, entry: string): string {
  return `${htmlUrl}/blob/main/${entry.split('/').map(encodeURIComponent).join('/')}`;
}
