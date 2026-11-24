// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Viewer } from '../../src/renderer/components/Viewer';
import type { SpecSummary, SpecVaultApi, VersionInfo } from '../../src/shared/types';

const CURRENT = 'line one\nline two changed\nline three';
const OLDER = 'line one\nline two\nline three';
const SECRETS =
  'Secrets hidden. Spec Vault replaced values that look like keys or tokens with placeholders like ${GITHUB_TOKEN} before saving.';
const REMOVED = 'The original file was removed. Its history is kept here.';

function spec(over: Partial<SpecSummary> = {}): SpecSummary {
  return {
    id: 'abc123',
    name: 'Reviewer',
    type: 'subagent',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: '/fake/reviewer.md',
    resolvedPath: '/fake/reviewer.md',
    rootPath: '/fake',
    sourceRemoved: false,
    secretsHidden: false,
    updatedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    contentHash: 'h1',
    unread: true,
    ...over,
  };
}

let versions: VersionInfo[];
let texts: Record<string, string>;
let api: SpecVaultApi;

beforeEach(() => {
  versions = [
    { oid: 'c2', label: 'Updated in Claude Code', at: new Date(Date.now() - 5 * 60_000).toISOString() },
    { oid: 'c1', label: 'Added from Claude Code', at: new Date(Date.now() - 60 * 60_000).toISOString() },
  ];
  texts = { c2: CURRENT, c1: OLDER };
  api = {
    listVersions: vi.fn(async () => versions),
    readVersion: vi.fn(async (_id: string, oid: string) => texts[oid]),
    markOpened: vi.fn(async () => undefined),
    copyText: vi.fn(async () => undefined),
  } as unknown as SpecVaultApi;
  window.specVault = api;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function mount(s: SpecSummary = spec(), onOpened?: () => void) {
  const r = render(<Viewer spec={s} onOpened={onOpened} />);
  await screen.findByText(/line two changed/);
  return r;
}

const content = () => document.querySelector('.content')?.textContent;

describe('Viewer', () => {
  it('marks the spec opened on mount and reports it', async () => {
    const onOpened = vi.fn();
    await mount(spec(), onOpened);
    expect(api.markOpened).toHaveBeenCalledWith('abc123');
    await waitFor(() => expect(onOpened).toHaveBeenCalled());
  });

  it('shows title, meta line, and current content as plain text', async () => {
    await mount();
    expect(screen.getByRole('heading', { name: 'Reviewer' })).toBeTruthy();
    expect(screen.getByText('Subagents · Claude Code · Updated 5 minutes ago')).toBeTruthy();
    expect(content()).toBe(CURRENT);
  });

  it('copies the current content', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(api.copyText).toHaveBeenCalledWith(CURRENT);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('reverts the Copied label after 1.5 s', async () => {
    await mount();
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1499);
    });
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('selects an older version, copies it, highlights changes and goes back', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Added from Claude Code/ }));
    });
    await waitFor(() => expect(content()).toBe(OLDER));
    expect(screen.getByText(/^Viewing an earlier version from /)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(api.copyText).toHaveBeenLastCalledWith(OLDER);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Highlight changes' }));
    const del = document.querySelectorAll('.l.del');
    const add = document.querySelectorAll('.l.add');
    expect([...del].map((e) => e.textContent)).toEqual(['line two']);
    expect([...add].map((e) => e.textContent)).toEqual(['line two changed']);

    // Copy still copies the shown version, without highlight marks.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Cop/ }));
    });
    expect(api.copyText).toHaveBeenLastCalledWith(OLDER);

    fireEvent.click(screen.getByRole('button', { name: 'Back to current' }));
    expect(content()).toBe(CURRENT);
    expect(screen.queryByText(/^Viewing an earlier version/)).toBeNull();
  });

  it('shows the secrets note only when secrets are hidden', async () => {
    const { unmount } = await mount();
    expect(screen.queryByText(SECRETS)).toBeNull();
    unmount();
    await mount(spec({ secretsHidden: true }));
    expect(screen.getByText(SECRETS)).toBeTruthy();
  });

  it('shows the source-removed note only when the source is removed', async () => {
    const { unmount } = await mount();
    expect(screen.queryByText(REMOVED)).toBeNull();
    unmount();
    await mount(spec({ sourceRemoved: true }));
    expect(screen.getByText(REMOVED)).toBeTruthy();
  });

  it('has no Restore control and no "Lives at" line', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Added from Claude Code/ }));
    });
    expect(screen.queryByText(/Restore/)).toBeNull();
    expect(screen.queryByText(/Lives at/)).toBeNull();
  });

  it('marks a new version opened while the window is focused', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { rerender } = await mount();
    expect(api.markOpened).toHaveBeenCalledTimes(1);
    versions = [{ oid: 'c3', label: 'Updated in Claude Code', at: new Date().toISOString() }, ...versions];
    texts.c3 = 'brand new';
    rerender(<Viewer spec={spec({ contentHash: 'h2', updatedAt: new Date().toISOString() })} />);
    await screen.findByText('brand new');
    expect(api.markOpened).toHaveBeenCalledTimes(2);
  });

  it('waits for focus before marking a new version opened', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { rerender } = await mount();
    versions = [{ oid: 'c3', label: 'Updated in Claude Code', at: new Date().toISOString() }, ...versions];
    texts.c3 = 'brand new';
    rerender(<Viewer spec={spec({ contentHash: 'h2', updatedAt: new Date().toISOString() })} />);
    await screen.findByText('brand new');
    expect(api.markOpened).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.markOpened).toHaveBeenCalledTimes(2);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.markOpened).toHaveBeenCalledTimes(2);
  });
});
