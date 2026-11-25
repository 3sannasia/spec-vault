import type { SpecSummary, StoredSpec } from '../shared/types';
import type { ReadState } from './state/readState';

/** Adds the unread flag and sorts newest first. Pure: kept free of Electron so it can be tested. */
export function toSummaries(specs: StoredSpec[], rs: ReadState): SpecSummary[] {
  return specs
    .map((s) => ({ ...s, unread: rs.isUnread(s.id, s.contentHash) }))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}
