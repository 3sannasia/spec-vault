import type { GithubState } from './types';

/** States where GitHub is connected, or connecting is over (same set the lock dialog uses). */
const CONNECTED = new Set<GithubState['kind']>([
  'uploading',
  'idle',
  'waiting',
  'pushing',
  'error',
  'paused',
]);

export const isGithubConnected = (kind: GithubState['kind']): boolean =>
  CONNECTED.has(kind);
