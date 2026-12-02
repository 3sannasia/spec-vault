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
import { readFileSync } from 'node:fs';
import { Viewer } from '../../src/renderer/components/Viewer';
import type {
  SpecSummary,
  SpecVaultApi,
  VersionInfo,
} from '../../src/shared/types';

const CURRENT = 'line one\nline two changed\nline three';
const OLDER = 'line one\nline two\nline three';
const GONE =
  'The original file was deleted. Every saved version is still here. Use Copy to get it back.';
const LOCKED_PUSHED =
  'New edits stay on this Mac. GitHub keeps the last backed-up copy.';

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
let panel: { open: boolean; width: number };

beforeEach(() => {
  panel = { open: true, width: 200 };
  versions = [
    {
      oid: 'c2',
      label: 'Updated in Claude Code',
      at: new Date(Date.now() - 5 * 60_000).toISOString(),
      pushed: false,
    },
    {
      oid: 'c1',
      label: 'Added from Claude Code',
      at: new Date(Date.now() - 60 * 60_000).toISOString(),
      pushed: false,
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
    getHistoryPanel: vi.fn(async () => panel),
    setHistoryPanel: vi.fn(async () => undefined),
  } as unknown as SpecVaultApi;
  window.specVault = api;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function mount(s: SpecSummary = spec()) {
  const r = render(<Viewer spec={s} />);
  await screen.findByText(/line two changed/);
  return r;
}

const content = () => document.querySelector('.content')?.textContent;

describe('Viewer', () => {
  it('shows the title on its own line and the current content as plain text', async () => {
    await mount();
    expect(screen.getByRole('heading', { name: 'Reviewer' })).toBeTruthy();
    expect(screen.queryByText(/Updated 5 minutes ago/)).toBeNull();
    expect(content()).toBe(CURRENT);
  });

  it('copies the current content', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Copy this version' }),
      );
    });
    expect(api.copyText).toHaveBeenCalledWith(CURRENT);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('reverts the Copied label after 1.2 s', async () => {
    await mount();
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Copy this version' }),
      );
    });
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1199);
    });
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(
      screen.getByRole('button', { name: 'Copy this version' }),
    ).toBeTruthy();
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
      fireEvent.click(
        screen.getByRole('button', { name: 'Copy this version' }),
      );
    });
    expect(api.copyText).toHaveBeenLastCalledWith(OLDER);

    fireEvent.click(box);
    expect(content()).toBe(OLDER);
    expect(document.querySelectorAll('.l.del, .l.add')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Back to current' }));
    expect(content()).toBe(CURRENT);
    expect(screen.queryByText(/^Viewing an earlier version/)).toBeNull();
  });

  it('[PICK-15] viewer crumbs show Markdown with the document icon and the project', async () => {
    await mount(
      spec({
        tool: 'Markdown',
        type: 'instruction',
        scope: 'project',
        rootPath: '/work/grok-routines',
        name: 'daily/news-digest',
      }),
    );
    const crumbs = document.querySelector('.crumbs')!;
    expect(crumbs.textContent).toBe('Markdown\u203Agrok-routines');
    expect(crumbs.querySelector('svg.md-icon')).not.toBeNull();
  });

  it("[PICK-12] an unchosen spec's viewer shows the took-out note", async () => {
    await mount(
      spec({ sourceRemoved: false, deleted: 'unchosen', tool: 'Markdown' }),
    );
    expect(
      screen.getByText(
        'You took this file out of Spec Vault. Every saved version is still here. Use Copy to get it back.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Deleted')).toBeTruthy();
  });

  it('[DEL-01] viewer says the file was deleted and has no Always local and no Open on GitHub', async () => {
    const url = 'https://github.com/me/r/blob/main/x.md';
    const { unmount } = await mount();
    expect(screen.queryByText(GONE)).toBeNull();
    unmount();
    await mount(
      spec({
        sourceRemoved: true,
        deleted: 'file',
        syncStatus: 'ok',
        githubUrl: url,
      }),
    );
    expect(screen.getByText(GONE)).toBeTruthy();
    expect(screen.getByText('Deleted')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Always local' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open on GitHub' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Copy this version' }),
    ).toBeTruthy();
  });

  it('[DEL-01] a removed project folder says so', async () => {
    await mount(spec({ sourceRemoved: true, deleted: 'project' }));
    expect(
      screen.getByText(
        'You removed this project folder. Every saved version is still here. Use Copy to get it back.',
      ),
    ).toBeTruthy();
  });

  it('[LOCK-14] viewer says what a lock keeps next to Always local', async () => {
    const { unmount } = await mount(
      spec({ syncStatus: 'local', onGithub: true }),
    );
    expect(screen.getByText(LOCKED_PUSHED)).toBeTruthy();
    unmount();
    await mount(spec({ syncStatus: 'local', onGithub: false }));
    expect(screen.getByText('New edits stay on this Mac.')).toBeTruthy();
    expect(screen.queryByText(LOCKED_PUSHED)).toBeNull();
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
    expect(document.querySelector('.lock-row .hint')).toBeNull();
    expect(screen.queryByText(/never be pushed/)).toBeNull();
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
    expect(screen.getByText('New edits stay on this Mac.')).toBeTruthy();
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

  it('[VIEW-04] checks the versions main marks as pushed, locked or not, and reloads them after a push', async () => {
    versions[1].pushed = true;
    let emit: (s: unknown) => void = () => {};
    (api.onGithubState as ReturnType<typeof vi.fn>).mockImplementation(
      (fn: (s: unknown) => void) => {
        emit = fn;
        return () => {};
      },
    );
    const { unmount } = await mount(spec({ syncStatus: 'ok' }));
    await waitFor(() =>
      expect(screen.getAllByLabelText('Pushed to GitHub')).toHaveLength(1),
    );
    expect(
      screen.getByLabelText('Pushed to GitHub').closest('button')?.textContent,
    ).toContain('Added from Claude Code');
    // A push lands: the list is read again and the newer version gets its check.
    versions = versions.map((v) => ({ ...v, pushed: true }));
    act(() =>
      emit({
        kind: 'idle',
        repo: 'me/r',
        lastPushAt: new Date().toISOString(),
      }),
    );
    await waitFor(() =>
      expect(screen.getAllByLabelText('Pushed to GitHub')).toHaveLength(2),
    );
    unmount();
    // A locked spec still shows the checks main gives it (its copy stays on GitHub).
    versions = versions.map((v, i) => ({ ...v, pushed: i === 1 }));
    await mount(spec({ syncStatus: 'local' }));
    await waitFor(() =>
      expect(screen.getAllByLabelText('Pushed to GitHub')).toHaveLength(1),
    );
  });

  it('[VIEW-05] toolbar has crumbs and icon buttons above the title and Copy shows Copied', async () => {
    await mount(
      spec({
        syncStatus: 'ok',
        githubUrl: 'https://github.com/me/r/blob/main/x.md',
      }),
    );
    const bar = document.querySelector('.vbar') as HTMLElement;
    const title = screen.getByRole('heading', { name: 'Reviewer' });
    expect(
      bar.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(bar.contains(title)).toBe(false);
    expect(bar.querySelector('.crumbs')?.textContent).toBe(
      'Claude Code\u203ASubagents',
    );
    const names = [...bar.querySelectorAll('button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(names).toEqual([
      'Copy this version',
      'Open on GitHub',
      'Version history',
    ]);
    expect(title.querySelector('button')).toBeNull();
    expect(title.closest('.titlerow')).toBeNull();
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Copy this version' }),
      );
    });
    expect(api.copyText).toHaveBeenCalledWith(CURRENT);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1200);
    });
    expect(
      screen.getByRole('button', { name: 'Copy this version' }),
    ).toBeTruthy();
  });

  it('[VIEW-05] a project spec shows its project in the crumbs', async () => {
    await mount(spec({ scope: 'project', rootPath: '/work/my-app' }));
    expect(document.querySelector('.crumbs')?.textContent).toBe(
      'Claude Code\u203ASubagents\u203Amy-app',
    );
  });

  it('[VIEW-06] the clock hides and shows the panel and the choice is remembered', async () => {
    await mount();
    const clock = screen.getByRole('button', { name: 'Version history' });
    expect(clock.getAttribute('aria-pressed')).toBe('true');
    expect(clock.getAttribute('title')).toBe('Hide version history');
    expect(document.querySelector('aside.hist')).not.toBeNull();
    await act(async () => {
      fireEvent.click(clock);
    });
    expect(api.setHistoryPanel).toHaveBeenLastCalledWith({ open: false });
    expect(clock.getAttribute('aria-pressed')).toBe('false');
    expect(clock.getAttribute('title')).toBe('Show version history');
    expect(document.querySelector('aside.hist')).toBeNull();
    await act(async () => {
      fireEvent.click(clock);
    });
    expect(api.setHistoryPanel).toHaveBeenLastCalledWith({ open: true });
    expect(document.querySelector('aside.hist')).not.toBeNull();
  });

  it('[VIEW-06] starts hidden when it was left hidden', async () => {
    panel = { open: false, width: 200 };
    render(<Viewer spec={spec()} />);
    await screen.findByText(/line two changed/);
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'Version history' })
          .getAttribute('aria-pressed'),
      ).toBe('false'),
    );
    expect(document.querySelector('aside.hist')).toBeNull();
  });

  it('[VIEW-07] hiding while an older version is open shows the current version', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Added from Claude Code/ }),
      );
    });
    expect(screen.getByText(/^Viewing an earlier version from /)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Version history' }));
    });
    expect(screen.queryByText(/^Viewing an earlier version/)).toBeNull();
    expect(content()).toBe(CURRENT);
  });

  it('[VIEW-08] the panel is always a column beside the text, never over it', async () => {
    await mount();
    const viewer = document.querySelector('.viewer') as HTMLElement;
    const aside = document.querySelector('aside.hist') as HTMLElement;
    expect(aside.parentElement).toBe(viewer);
    expect(viewer.querySelector('.page-wrap')?.parentElement).toBe(viewer);
    expect(aside.style.flexBasis).toBe('200px');
  });

  it('[VIEW-10] the left edge resizes with the arrows, resets on double-click and saves', async () => {
    await mount();
    const sep = screen.getByRole('separator', {
      name: 'Resize version history',
    });
    expect(sep.getAttribute('aria-valuenow')).toBe('200');
    expect(sep.getAttribute('aria-valuemax')).toBe('420');
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(api.setHistoryPanel).toHaveBeenLastCalledWith({ width: 216 });
    expect(sep.getAttribute('aria-valuenow')).toBe('216');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(api.setHistoryPanel).toHaveBeenLastCalledWith({ width: 184 });
    fireEvent.doubleClick(sep);
    expect(api.setHistoryPanel).toHaveBeenLastCalledWith({ width: 200 });
    expect(sep.getAttribute('aria-valuenow')).toBe('200');
  });

  it('[VIEW-10] opens at the saved width and stops at 420', async () => {
    panel = { open: true, width: 410 };
    render(<Viewer spec={spec()} />);
    const sep = await screen.findByRole('separator', {
      name: 'Resize version history',
    });
    await waitFor(() => expect(sep.getAttribute('aria-valuenow')).toBe('410'));
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(api.setHistoryPanel).toHaveBeenLastCalledWith({ width: 420 });
  });

  it('[VIEW-08] no narrow-window rule turns Version history into a bottom strip', () => {
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    expect(css).not.toMatch(/@media \(max-width: 900px\)/);
    expect(css).not.toMatch(/\.hist \{[^}]*(border-top|max-height)/);
    expect(css).toMatch(/@container \(max-width: 700px\)/);
  });
});
