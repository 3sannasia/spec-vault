import { describe, expect, it } from 'vitest';
import { checkForUpdate, isNewer, isReleaseUrl } from '../../src/main/update';

const json = (body: unknown, status = 200) =>
  (async () =>
    new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('isNewer', () => {
  it('compares numeric major.minor.patch, ignoring a leading v', () => {
    expect(isNewer('v1.2.0', '1.1.9')).toBe(true);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('v1.10.0', '1.9.0')).toBe(true);
    expect(isNewer('v0.9.9', '1.0.0')).toBe(false);
  });

  it('treats a malformed tag as not newer', () => {
    expect(isNewer('latest', '1.0.0')).toBe(false);
    expect(isNewer('v2', '1.0.0')).toBe(false);
  });
});

describe('checkForUpdate', () => {
  it('fails on a 404 (repo still private)', async () => {
    expect(
      await checkForUpdate('1.0.0', json({ message: 'Not Found' }, 404)),
    ).toEqual({ state: 'failed' });
  });

  it('fails when fetch throws (offline)', async () => {
    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await checkForUpdate('1.0.0', offline)).toEqual({ state: 'failed' });
  });

  it('fails on an unexpected body', async () => {
    expect(await checkForUpdate('1.0.0', json({ tag_name: 7 }))).toEqual({
      state: 'failed',
    });
  });

  it('reports a newer release', async () => {
    const url = 'https://github.com/3sannasia/spec-vault/releases/tag/v2.0.0';
    let called = '';
    const fetchFn = (async (u: string) => {
      called = u;
      return new Response(
        JSON.stringify({ tag_name: 'v2.0.0', html_url: url }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    expect(await checkForUpdate('1.0.0', fetchFn)).toEqual({
      state: 'available',
      version: '2.0.0',
      url,
    });
    expect(called).toBe(
      'https://api.github.com/repos/3sannasia/spec-vault/releases/latest',
    );
  });

  it('reports current when the release is not newer', async () => {
    const url = 'https://github.com/3sannasia/spec-vault/releases/tag/v1.0.0';
    expect(
      await checkForUpdate(
        '1.0.0',
        json({ tag_name: 'v1.0.0', html_url: url }),
      ),
    ).toEqual({ state: 'current' });
  });
});

describe('isReleaseUrl', () => {
  it('accepts only the project releases pages over https', () => {
    expect(
      isReleaseUrl(
        'https://github.com/3sannasia/spec-vault/releases/tag/v2.0.0',
      ),
    ).toBe(true);
    expect(
      isReleaseUrl(
        'http://github.com/3sannasia/spec-vault/releases/tag/v2.0.0',
      ),
    ).toBe(false);
    expect(
      isReleaseUrl(
        'https://github.com.evil.test/3sannasia/spec-vault/releases/',
      ),
    ).toBe(false);
    expect(
      isReleaseUrl('https://github.com/3sannasia/spec-vault-x/releases/'),
    ).toBe(false);
    expect(
      isReleaseUrl(
        'https://github.com/3sannasia/spec-vault/releases/../../other/',
      ),
    ).toBe(false);
    expect(
      isReleaseUrl('https://user@github.com/3sannasia/spec-vault/releases/'),
    ).toBe(false);
    expect(isReleaseUrl('not a url')).toBe(false);
  });
});
