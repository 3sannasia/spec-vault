import type { SpecSummary, SpecSyncStatus, StoredSpec } from '../shared/types';
import { userRoot } from './sources/toolPaths';
import type { ReadState } from './state/readState';

/** GitHub backup info for summaries (GithubSync provides it). */
export interface SummarySync {
  statuses: Map<string, SpecSyncStatus>;
  /** Locked specs still on GitHub; none when omitted. */
  removing?: Set<string>;
  githubUrl(meta: StoredSpec): string | null;
}

/**
 * Adds the unread flag and GitHub status (none and no link without `sync`) and sorts newest first.
 * Pure: kept free of Electron so it can be tested.
 */
export function toSummaries(
  specs: StoredSpec[],
  rs: ReadState,
  sync?: SummarySync,
): SpecSummary[] {
  const home = userRoot().path;
  return specs
    .map((s) => ({
      ...s,
      scope: s.rootPath === home ? ('user' as const) : ('project' as const),
      syncStatus: sync?.statuses.get(s.id) ?? ('none' as const),
      deleted: s.sourceRemoved ? ('file' as const) : null,
      onGithub: sync?.removing?.has(s.id) ?? false,
      githubUrl: sync ? sync.githubUrl(s) : null,
    }))
    .sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
    );
}
