import type { UpdateInfo } from '../shared/types';

const LATEST_URL =
  'https://api.github.com/repos/3sannasia/spec-vault/releases/latest';
const RELEASES_PATH = '/3sannasia/spec-vault/releases/';

function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** True when tag (e.g. "v1.2.0") is a higher major.minor.patch than current. */
export function isNewer(tag: string, current: string): boolean {
  const a = parseVersion(tag);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** True only for https://github.com/3sannasia/spec-vault/releases/... */
export function isReleaseUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    u.protocol === 'https:' &&
    u.host === 'github.com' &&
    u.username === '' &&
    u.password === '' &&
    u.pathname.startsWith(RELEASES_PATH)
  );
}

/** Asks GitHub Releases for the latest version. Any failure (offline, non-200, odd body) is `failed`. */
export async function checkForUpdate(
  current: string,
  fetchFn: typeof fetch = fetch,
): Promise<UpdateInfo> {
  try {
    const res = await fetchFn(LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status !== 200) return { state: 'failed' };
    const body = (await res.json()) as {
      tag_name?: unknown;
      html_url?: unknown;
    };
    if (typeof body.tag_name !== 'string' || typeof body.html_url !== 'string')
      return { state: 'failed' };
    if (!parseVersion(body.tag_name)) return { state: 'failed' };
    if (!isNewer(body.tag_name, current)) return { state: 'current' };
    return {
      state: 'available',
      version: body.tag_name.trim().replace(/^v/, ''),
      url: body.html_url,
    };
  } catch {
    return { state: 'failed' };
  }
}
