// Build-time values, injected by Vite `define` (config/vite.main.config.mts).
// Read lazily so unit tests can stub process.env.
export function githubClientId(): string {
  return process.env.SPEC_VAULT_GITHUB_CLIENT_ID ?? '';
}

export function githubAppSlug(): string {
  return process.env.SPEC_VAULT_GITHUB_APP_SLUG ?? '';
}

export const GITHUB_CLIENT_ID: string = githubClientId();
export const GITHUB_APP_SLUG: string = githubAppSlug();

export function deviceSignInAvailable(): boolean {
  return githubClientId().length > 0;
}

export function installUrl(): string {
  return `https://github.com/apps/${githubAppSlug()}/installations/new`;
}
