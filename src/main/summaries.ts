import type { SpecSummary, SpecSyncStatus, StoredSpec } from '../shared/types';
import type { ReadState } from './state/readState';

/** GitHub backup info for summaries (GithubSync provides it). */
export interface SummarySync {
  statuses: Map<string, SpecSyncStatus>;
  githubUrl(meta: StoredSpec): string | null;
}

/**
 * Adds the unread flag and GitHub status (none and no link without `sync`) and sorts newest first.
 * Pure: kept free of Electron so it can be tested.
 */
export function toSummaries(specs: StoredSpec[], rs: ReadState, sync?: SummarySync): SpecSummary[] {
  return specs
    .map((s) => ({
      ...s,
      unread: rs.isUnread(s.id, s.contentHash),
      syncStatus: sync?.statuses.get(s.id) ?? ('none' as const),
      githubUrl: sync ? sync.githubUrl(s) : null,
    }))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}
