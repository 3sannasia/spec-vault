import type { Octokit } from '@octokit/rest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GithubApi } from '../../src/main/github/account';
import {
  deviceSignInAvailable,
  installUrl,
} from '../../src/main/github/config';

const repo = (full: string, priv = true) => ({
  full_name: full,
  private: priv,
  clone_url: `https://github.com/${full}.git`,
  html_url: `https://github.com/${full}`,
});

function stub(handlers: Record<string, (p: any) => unknown>) {
  const request = vi.fn(async (route: string, params: any) => {
    const h = handlers[route];
    if (!h) throw new Error(`unexpected ${route}`);
    return h(params);
  });
  const paginate = vi.fn(async (route: string, params: any) => {
    const data = (await request(route, params)) as { data: any };
    const d = data.data;
    return Array.isArray(d) ? d : (d.installations ?? d.repositories);
  });
  return { request, paginate } as unknown as Octokit;
}

afterEach(() => vi.unstubAllEnvs());

describe('config', () => {
  it('deviceSignInAvailable false when client id empty', () => {
    vi.stubEnv('SPEC_VAULT_GITHUB_CLIENT_ID', '');
    expect(deviceSignInAvailable()).toBe(false);
  });
  it('true when set, and builds the install url', () => {
    vi.stubEnv('SPEC_VAULT_GITHUB_CLIENT_ID', 'Iv1.abc');
    vi.stubEnv('SPEC_VAULT_GITHUB_APP_SLUG', 'spec-vault');
    expect(deviceSignInAvailable()).toBe(true);
    expect(installUrl()).toBe(
      'https://github.com/apps/spec-vault/installations/new',
    );
  });
});

describe('GithubApi', () => {
  it('listReachableRepos merges installations', async () => {
    const o = stub({
      'GET /user/installations': () => ({
        data: { installations: [{ id: 1 }, { id: 2 }] },
      }),
      'GET /user/installations/{installation_id}/repositories': (p) => ({
        data: {
          repositories:
            p.installation_id === 1 ? [repo('a/one')] : [repo('b/two', false)],
        },
      }),
    });
    const list = await new GithubApi('t', o).listReachableRepos();
    expect(list.map((r) => r.fullName)).toEqual(['a/one', 'b/two']);
    expect(list[1].private).toBe(false);
  });

  it('listReachableRepos is empty for a pasted token', async () => {
    const o = stub({});
    expect(await new GithubApi('t', o, 'token').listReachableRepos()).toEqual(
      [],
    );
  });

  it('hasInstallation reflects installations', async () => {
    const yes = stub({
      'GET /user/installations': () => ({
        data: { installations: [{ id: 1 }] },
      }),
    });
    const no = stub({
      'GET /user/installations': () => ({ data: { installations: [] } }),
    });
    expect(await new GithubApi('t', yes).hasInstallation()).toBe(true);
    expect(await new GithubApi('t', no).hasInstallation()).toBe(false);
  });

  it('getRepo maps private and urls', async () => {
    const o = stub({
      'GET /repos/{owner}/{repo}': () => ({ data: repo('o/r') }),
    });
    expect(await new GithubApi('t', o).getRepo('o/r')).toEqual({
      fullName: 'o/r',
      private: true,
      cloneUrl: 'https://github.com/o/r.git',
      htmlUrl: 'https://github.com/o/r',
    });
  });

  it('parseRepoUrl accepts the three forms and rejects others', () => {
    const api = new GithubApi('t', stub({}));
    expect(api.parseRepoUrl('https://github.com/o/r')).toBe('o/r');
    expect(api.parseRepoUrl('https://github.com/o/r.git')).toBe('o/r');
    expect(api.parseRepoUrl('o/r')).toBe('o/r');
    for (const bad of [
      '',
      'nonsense',
      'https://gitlab.com/o/r',
      'https://github.com/o',
      'a/b/c',
      'git@github.com:o/r.git',
    ])
      expect(() => api.parseRepoUrl(bad)).toThrow();
  });

  it('[SAFE-01] the token never appears in thrown errors', async () => {
    const token = 'ghu_SECRET123';
    const o = {
      request: async () => {
        throw new Error(
          `failed https://api.github.com/x?access_token=${token}`,
        );
      },
      paginate: async () => {
        throw new Error(`failed ${token}`);
      },
    } as unknown as Octokit;
    const api = new GithubApi(token, o);
    for (const call of [
      () => api.getRepo('o/r'),
      () => api.hasInstallation(),
      () => api.listReachableRepos(),
    ]) {
      const err = await call().catch((e) => e as Error);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toContain('***');
      expect((err as Error).message).not.toContain(token);
    }
  });
});
