import { createOAuthDeviceAuth } from '@octokit/auth-oauth-device';
import { Octokit } from '@octokit/rest';
import { githubClientId } from './config';

export interface RepoInfo {
  fullName: string;
  private: boolean;
  cloneUrl: string;
  htmlUrl: string;
}

function scrub(text: string, token: string): string {
  return token ? text.split(token).join('***') : text;
}

/** Rethrow with the token removed from the message. */
function safeError(err: unknown, token: string): Error {
  const e = err as { message?: string; status?: number };
  const out = new Error(scrub(String(e?.message ?? err), token));
  if (typeof e?.status === 'number')
    (out as Error & { status?: number }).status = e.status;
  return out;
}

/** Device-flow sign-in for the GitHub App (no client secret). Resolves to the user token. */
export async function startDeviceSignIn(
  onCode: (c: { userCode: string; verificationUri: string }) => void,
): Promise<string> {
  const auth = createOAuthDeviceAuth({
    clientType: 'github-app',
    clientId: githubClientId(),
    onVerification: (v) =>
      onCode({ userCode: v.user_code, verificationUri: v.verification_uri }),
  });
  try {
    const result = await auth({ type: 'oauth' });
    return result.token;
  } catch (err) {
    throw safeError(err, '');
  }
}

interface RepoData {
  full_name: string;
  private: boolean;
  clone_url: string;
  html_url: string;
}

function toInfo(r: RepoData): RepoInfo {
  return {
    fullName: r.full_name,
    private: r.private,
    cloneUrl: r.clone_url,
    htmlUrl: r.html_url,
  };
}

export class GithubApi {
  private readonly octokit: Octokit;

  /** `kind` 'token' is a pasted personal token: no App installations to list. */
  constructor(
    private readonly token: string,
    octokit?: Octokit,
    private readonly kind: 'app' | 'token' = 'app',
  ) {
    this.octokit = octokit ?? new Octokit({ auth: token });
  }

  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw safeError(err, this.token);
    }
  }

  private async installations(): Promise<{ id: number }[]> {
    return (await this.octokit.paginate('GET /user/installations', {
      per_page: 100,
    })) as { id: number }[];
  }

  hasInstallation(): Promise<boolean> {
    return this.guard(async () => (await this.installations()).length > 0);
  }

  listReachableRepos(): Promise<RepoInfo[]> {
    if (this.kind === 'token') return Promise.resolve([]);
    return this.guard(async () => {
      const out: RepoInfo[] = [];
      for (const inst of await this.installations()) {
        const repos = (await this.octokit.paginate(
          'GET /user/installations/{installation_id}/repositories',
          {
            installation_id: inst.id,
            per_page: 100,
          },
        )) as RepoData[];
        out.push(...repos.map(toInfo));
      }
      return out;
    });
  }

  getRepo(fullName: string): Promise<RepoInfo> {
    return this.guard(async () => {
      const [owner, repo] = fullName.split('/');
      const res = await this.octokit.request('GET /repos/{owner}/{repo}', {
        owner,
        repo,
      });
      return toInfo(res.data as RepoData);
    });
  }

  parseRepoUrl(url: string): string {
    const m =
      /^(?:https:\/\/github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
        url.trim(),
      );
    if (!m)
      throw new Error(
        'Enter a GitHub repository like https://github.com/owner/name or owner/name.',
      );
    return `${m[1]}/${m[2]}`;
  }
}
