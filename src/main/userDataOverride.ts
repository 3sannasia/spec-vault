import type { App } from 'electron';

/**
 * Moves Electron's settings folder when SPEC_VAULT_USER_DATA is set, so a test copy of the app
 * never reads or writes the owner's real settings. Returns the folder it set, or null.
 */
export function applyUserDataOverride(
  app: Pick<App, 'setPath'>,
  env: NodeJS.ProcessEnv,
): string | null {
  const dir = env.SPEC_VAULT_USER_DATA;
  if (!dir) return null;
  app.setPath('userData', dir);
  return dir;
}
