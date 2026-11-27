// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Viewer } from '../../src/renderer/components/Viewer';
import type {
  SpecSummary,
  SpecVaultApi,
  VersionInfo,
} from '../../src/shared/types';

const CURRENT = 'line one\nline two changed\nline three';
const OLDER = 'line one\nline two\nline three';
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
    updatedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    contentHash: 'h1',
    deleted: null,
    scope: 'user',
    syncStatus: 'none',
    onGithub: false,
    githubUrl: null,
    alsoUsedBy: [],
    libraryRel: 'reviewer.md',
    files: [],
    skipped: [],
    ...over,
  };
}

let versions: VersionInfo[];
let texts: Record<string, string>;
let api: SpecVaultApi;

beforeEach(() => {
  versions = [
    {
      oid: 'c2',
      label: 'Updated in Claude Code',
      at: new Date(Date.now() - 5 * 60_000).toISOString(),
    },
    {
      oid: 'c1',
      label: 'Added from Claude Code',
      at: new Date(Date.now() - 60 * 60_000).toISOString(),
    },
  ];
  texts = { c2: CURRENT, c1: OLDER };
  api = {
    listVersions: vi.fn(async () => versions),
    readVersion: vi.fn(async (_id: string, oid: string) => texts[oid]),
    copyText: vi.fn(async () => undefined),
    setLocked: vi.fn(async () => undefined),
    openOnGitHub: vi.fn(async () => undefined),
    getGithubState: vi.fn(async () => ({
      kind: 'idle',
      repo: 'me/r',
      lastPushAt: null,
    })),
    onGithubState: vi.fn(() => () => {}),
  } as unknown as SpecVaultApi;
  window.specVault = api;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function mount(s: SpecSummary = spec(), onOpened?: () => void) {
  const r = render(<Viewer spec={s} {...({ onOpened } as object)} />);
  await screen.findByText(/line two changed/);
  return r;
}

const content = () => document.querySelector('.content')?.textContent;

describe('Viewer', () => {
  it('marks the spec opened on mount and reports it', async () => {
    const onOpened = vi.fn();
    await mount(spec(), onOpened);
    expect(
      (api as unknown as { markOpened: unknown }).markOpened,
    ).toHaveBeenCalledWith('abc123');
    await waitFor(() => expect(onOpened).toHaveBeenCalled());
  });

  it('shows title, meta line, and current content as plain text', async () => {
    await mount();
    expect(screen.getByRole('heading', { name: 'Reviewer' })).toBeTruthy();
    expect(
      screen.getByText('Subagents · Claude Code · Updated 5 minutes ago'),
    ).toBeTruthy();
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

  it('selects an older version with changes highlighted, copies it, turns highlight off and goes back', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Added from Claude Code/ }),
      );
    });
    expect(screen.getByText(/^Viewing an earlier version from /)).toBeTruthy();

    // Highlight changes is on by default.
    const box = screen.getByRole('checkbox', {
      name: 'Highlight changes',
    }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    await waitFor(() =>
      expect(document.querySelectorAll('.l.del')).toHaveLength(1),
    );
    const del = document.querySelectorAll('.l.del');
    const add = document.querySelectorAll('.l.add');
    expect([...del].map((e) => e.textContent)).toEqual(['line two']);
    expect([...add].map((e) => e.textContent)).toEqual(['line two changed']);

    // Copy copies the shown version, without highlight marks.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(api.copyText).toHaveBeenLastCalledWith(OLDER);

    fireEvent.click(box);
    expect(content()).toBe(OLDER);
    expect(document.querySelectorAll('.l.del, .l.add')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Back to current' }));
    expect(content()).toBe(CURRENT);
    expect(screen.queryByText(/^Viewing an earlier version/)).toBeNull();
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
      fireEvent.click(
        screen.getByRole('button', { name: /Added from Claude Code/ }),
      );
    });
    expect(screen.queryByText(/Restore/)).toBeNull();
    expect(screen.queryByText(/Lives at/)).toBeNull();
  });

  it('marks a new version opened while the window is focused', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { rerender } = await mount();
    expect(
      (api as unknown as { markOpened: unknown }).markOpened,
    ).toHaveBeenCalledTimes(1);
    versions = [
      {
        oid: 'c3',
        label: 'Updated in Claude Code',
        at: new Date().toISOString(),
      },
      ...versions,
    ];
    texts.c3 = 'brand new';
    rerender(
      <Viewer
        spec={spec({ contentHash: 'h2', updatedAt: new Date().toISOString() })}
      />,
    );
    await screen.findByText('brand new');
    expect(
      (api as unknown as { markOpened: unknown }).markOpened,
    ).toHaveBeenCalledTimes(2);
  });

  it('waits for focus before marking a new version opened', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { rerender } = await mount();
    versions = [
      {
        oid: 'c3',
        label: 'Updated in Claude Code',
        at: new Date().toISOString(),
      },
      ...versions,
    ];
    texts.c3 = 'brand new';
    rerender(
      <Viewer
        spec={spec({ contentHash: 'h2', updatedAt: new Date().toISOString() })}
      />,
    );
    await screen.findByText('brand new');
    expect(
      (api as unknown as { markOpened: unknown }).markOpened,
    ).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(
      (api as unknown as { markOpened: unknown }).markOpened,
    ).toHaveBeenCalledTimes(2);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(
      (api as unknown as { markOpened: unknown }).markOpened,
    ).toHaveBeenCalledTimes(2);
  });

  it('[VIEW-01][VIEW-02] shows Open on GitHub only when pushed and not locked', async () => {
    const url = 'https://github.com/me/r/blob/main/x.md';
    const { unmount } = await mount(spec({ syncStatus: 'ok', githubUrl: url }));
    expect(screen.getByText('On GitHub · up to date')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }));
    });
    expect(api.openOnGitHub).toHaveBeenCalledWith('abc123');
    unmount();
    await mount(spec({ syncStatus: 'local', githubUrl: url }));
    expect(screen.queryByRole('button', { name: 'Open on GitHub' })).toBeNull();
    expect(screen.queryByText('On GitHub · up to date')).toBeNull();
  });

  it('[VIEW-01] hides Open on GitHub without a url', async () => {
    await mount(spec({ syncStatus: 'pending', githubUrl: null }));
    expect(screen.queryByRole('button', { name: 'Open on GitHub' })).toBeNull();
  });

  it('[LOCK-02] Always local toggles setLocked and the hint text', async () => {
    const { unmount } = await mount(spec({ syncStatus: 'ok' }));
    expect(
      screen.getByText(
        'Keep this spec on this Mac only. It will never be pushed to GitHub.',
      ),
    ).toBeTruthy();
    const box = screen.getByRole('checkbox', {
      name: 'Always local',
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => {
      fireEvent.click(box);
    });
    expect(api.setLocked).not.toHaveBeenCalled();
    expect(box.checked).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    });
    expect(api.setLocked).toHaveBeenCalledWith('abc123', true);
    unmount();
    await mount(spec({ syncStatus: 'local' }));
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Always local',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(
      screen.getByText(
        "New edits aren't pushed to GitHub. Versions pushed earlier stay in the repo's history.", // [LOCK-11]
      ),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Always local' }));
    });
    expect(
      screen.getByRole('dialog', { name: 'Back up to GitHub?' }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back up' }));
    });
    expect(api.setLocked).toHaveBeenCalledWith('abc123', false);
  });

  it('shows Always local while GitHub is not connected', async () => {
    const { unmount } = await mount(spec({ syncStatus: 'none' }));
    const box = screen.getByRole('checkbox', {
      name: 'Always local',
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => {
      fireEvent.click(box);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    });
    expect(api.setLocked).toHaveBeenCalledWith('abc123', true);
    unmount();
    // Locked while disconnected: the spec is 'local' and the box is checked.
    await mount(spec({ syncStatus: 'local' }));
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Always local',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });

  it('[LOCK-10] cancelling the dialog puts Always local back as it was', async () => {
    const { unmount } = await mount(spec({ syncStatus: 'ok' }));
    const box = screen.getByRole('checkbox', {
      name: 'Always local',
    }) as HTMLInputElement;
    await act(async () => {
      fireEvent.click(box);
    });
    expect(
      screen.getByRole('dialog', { name: 'Lock to this Mac?' }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(box.checked).toBe(false);
    unmount();
    await mount(spec({ syncStatus: 'local' }));
    const locked = screen.getByRole('checkbox', {
      name: 'Always local',
    }) as HTMLInputElement;
    await act(async () => {
      fireEvent.click(locked);
    });
    expect(
      screen.getByRole('dialog', { name: 'Back up to GitHub?' }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    expect(locked.checked).toBe(true);
    expect(api.setLocked).not.toHaveBeenCalled();
  });

  it('[VIEW-03] skipped files are listed with their reason', async () => {
    await mount(
      spec({
        files: ['scripts/run.sh'],
        skipped: [
          { path: 'logo.png', reason: 'binary' },
          { path: 'big.dat', reason: 'too-large' },
        ],
      }),
    );
    expect(screen.getByText('Files in this skill')).toBeTruthy();
    expect(screen.getByText('shown above')).toBeTruthy();
    expect(screen.getByText('scripts/run.sh')).toBeTruthy();
    expect(screen.getByText('Not saved: binary file')).toBeTruthy();
    expect(screen.getByText('Not saved: over 1 MB')).toBeTruthy();
  });

  it('[VIEW-04] checks versions at or before the last push, unless locked', async () => {
    const pushed = new Date(Date.now() - 30 * 60_000).toISOString();
    (api.getGithubState as ReturnType<typeof vi.fn>).mockResolvedValue({
      kind: 'idle',
      repo: 'me/r',
      lastPushAt: pushed,
    });
    const { unmount } = await mount(spec({ syncStatus: 'ok' }));
    await waitFor(() =>
      expect(screen.getAllByLabelText('Pushed to GitHub')).toHaveLength(1),
    );
    expect(
      screen.getByLabelText('Pushed to GitHub').closest('button')?.textContent,
    ).toContain('Added from Claude Code');
    unmount();
    await mount(spec({ syncStatus: 'local' }));
    expect(screen.queryByLabelText('Pushed to GitHub')).toBeNull();
  });
});
