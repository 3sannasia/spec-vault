import type { SpecSummary, SpecSyncStatus, StoredSpec } from '../shared/types';
import { userRoot } from './sources/toolPaths';

/** GitHub backup info for summaries (GithubSync provides it). */
export interface SummarySync {
  statuses: Map<string, SpecSyncStatus>;
  githubUrl(meta: StoredSpec): string | null;
  /** A copy of the spec is in the last pushed library (false when not connected). */
  onGithub(id: string): boolean;
}

/**
 * Adds GitHub status, `deleted` and `onGithub` (none and no link without `sync`) and sorts newest first.
 * Pure: kept free of Electron so it can be tested.
 */
export function toSummaries(
  specs: StoredSpec[],
  sync: SummarySync | undefined,
  addedFolders: string[],
): SpecSummary[] {
  const home = userRoot().path;
  return specs
    .map((s) => {
      const scope =
        s.rootPath === home ? ('user' as const) : ('project' as const);
      return {
        ...s,
        scope,
        syncStatus: sync?.statuses.get(s.id) ?? ('none' as const),
        deleted: !s.sourceRemoved
          ? null
          : scope === 'project' && !addedFolders.includes(s.rootPath)
            ? ('project' as const)
            : ('file' as const),
        onGithub: sync ? sync.onGithub(s.id) : false,
        githubUrl: sync ? sync.githubUrl(s) : null,
      };
    })
    .sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
    );
}
