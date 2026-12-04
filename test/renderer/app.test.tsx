// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/App';
import type {
  SpecSummary,
  SpecVaultApi,
  SyncStatus,
} from '../../src/shared/types';

function spec(id: string, name: string): SpecSummary {
  return {
    id,
    name,
    type: 'subagent',
    tool: 'Codex',
    format: 'toml',
    sourcePath: `/fake/${id}.toml`,
    resolvedPath: `/fake/${id}.toml`,
    rootPath: '/fake',
    sourceRemoved: false,
    updatedAt: '2026-11-20T10:00:00.000Z',
    contentHash: `h-${id}`,
    deleted: null,
    scope: 'user',
    syncStatus: 'none',
    onGithub: false,
    githubUrl: null,
    alsoUsedBy: [],
    libraryRel: 'x.toml',
    files: [],
    skipped: [],
  };
}

let specsChanged: (() => void) | null;
let chooseFilesCb: ((folder: string) => void) | null;
let statusCb: ((s: SyncStatus) => void) | null;
let unsubs: ReturnType<typeof vi.fn>[];
let api: SpecVaultApi;
let list: SpecSummary[];

beforeEach(() => {
  vi.useFakeTimers();
  specsChanged = null;
  statusCb = null;
  chooseFilesCb = null;
  unsubs = [vi.fn(), vi.fn()];
  list = [spec('a', 'Reviewer')];
  api = {
    whenReady: vi.fn(async () => ({ vaultError: null })),
    listSpecs: vi.fn(async () => list),
    getStatus: vi.fn(
      async () =>
        ({
          state: 'watching',
          problems: [],
          unreachable: [],
          addedFolders: [],
          lastSavedAt: null,
          newFiles: [],
        }) as SyncStatus,
    ),
    addFolder: vi.fn(async () => ({ added: false }) as const),
    listVersions: vi.fn(async () => [
      {
        oid: 'c1',
        label: 'Added from Codex',
        at: '2026-11-20T10:00:00.000Z',
        pushed: false,
      },
    ]),
    readVersion: vi.fn(async () => 'body text'),
    copyText: vi.fn(async () => undefined),
    onRemoveFailed: vi.fn(() => () => {}),
    onChooseFiles: vi.fn((cb: (folder: string) => void) => {
      chooseFilesCb = cb;
      return () => {};
    }),
    chooseFiles: vi.fn(async () => undefined),
    getGithubState: vi.fn(
      async () => ({ kind: 'disconnected', deviceSignIn: true }) as const,
    ),
    onGithubState: vi.fn(() => () => {}),
    getClosedFolders: vi.fn(async () => []),
    setFolderOpen: vi.fn(async () => undefined),
    getSidebarWidth: vi.fn(async () => 260),
    getHistoryPanel: vi.fn(async () => ({ open: true, width: 200 })),
    setHistoryPanel: vi.fn(async () => undefined),
    setMinWindowWidth: vi.fn(async () => undefined),
    searchSpecs: vi.fn(async () => []),
    setSidebarWidth: vi.fn(async () => undefined),
    onSpecsChanged: vi.fn((cb: () => void) => {
      specsChanged = cb;
      return unsubs[0];
    }),
    onStatus: vi.fn((cb: (s: SyncStatus) => void) => {
      statusCb = cb;
      return unsubs[1];
    }),
  } as unknown as SpecVaultApi;
  window.specVault = api;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function boot() {
  const r = render(<App />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  // The splash's fade-out timer starts once React commits the previous step.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  return r;
}

describe('App', () => {
  it('[BRAND-03] shows the main page behind the fading splash, then removes the splash', async () => {
    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(document.querySelector('.splash.splash-leaving')).not.toBeNull();
    expect(document.querySelector('.app')).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(document.querySelector('.splash')).toBeNull();
  });

  it('shows home after the splash and refetches on specs-changed', async () => {
    await boot();
    expect(api.whenReady).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Reviewer').length).toBeGreaterThan(0);
    expect(document.querySelector('.splash')).toBeNull();

    list = [spec('a', 'Reviewer'), spec('b', 'Planner')];
    await act(async () => {
      specsChanged?.();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getAllByText('Planner').length).toBeGreaterThan(0);
  });

  it('shows status problems and the vault error in the banner', async () => {
    api.whenReady = vi.fn(async () => ({
      vaultError: 'The vault folder is not a vault.',
    }));
    await boot();
    await act(async () => {
      statusCb?.({
        state: 'error',
        problems: ['Cannot read /fake/x.'],
        unreachable: [],
        addedFolders: [],
        lastSavedAt: null,
        newFiles: [],
      });
    });
    const banner = screen.getByRole('alert');
    expect(banner.textContent).toContain('The vault folder is not a vault.');
    expect(banner.textContent).toContain('Cannot read /fake/x.');
  });

  it('[SB-25] a failed removal shows the banner', async () => {
    const root = '/Users/me/Spec Vault Test';
    list = [
      {
        ...spec('p', 'Planner'),
        scope: 'project',
        rootPath: root,
        tool: null as never,
      },
    ];
    api.removeFolder = vi.fn(async () => {
      throw new Error('boom');
    });
    await boot();
    await act(async () => {
      statusCb?.({
        state: 'watching',
        problems: [],
        unreachable: [],
        addedFolders: [root],
        lastSavedAt: null,
        newFiles: [],
      });
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Remove Spec Vault Test from Spec Vault',
        }),
      );
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'Couldn’t remove “Spec Vault Test” from Spec Vault. Try again, or quit and reopen Spec Vault.',
    );
  });

  it('[SB-25] a remove-failed event from the folder menu shows the banner', async () => {
    let cb: ((f: string) => void) | null = null;
    api.onRemoveFailed = vi.fn((c: (f: string) => void) => {
      cb = c;
      return () => {};
    });
    await boot();
    await act(async () => {
      cb?.('/Users/me/Café');
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'Couldn’t remove “Café” from Spec Vault.',
    );
  });

  it('[SB-11] offers to remove an added folder it cannot reach', async () => {
    api.removeFolder = vi.fn(async () => ({ removed: true }));
    await boot();
    await act(async () => {
      statusCb?.({
        state: 'watching',
        problems: [],
        unreachable: ['/Users/me/Gone Project'],
        addedFolders: [],
        lastSavedAt: null,
        newFiles: [],
      });
    });
    const banner = screen.getByRole('alert');
    expect(banner.textContent).toContain(
      "Can't reach /Users/me/Gone Project. Versions saved so far are kept.",
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Remove Gone Project from Spec Vault',
        }),
      );
    });
    expect(api.removeFolder).toHaveBeenCalledWith('/Users/me/Gone Project');
  });

  it('navigates to a spec, adds folders and unsubscribes on unmount', async () => {
    const { unmount } = await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Add folder' }));
    expect(api.addFolder).toHaveBeenCalledTimes(1);
    const homeRow = screen
      .getAllByText('Reviewer')
      .find((el) => el.closest('main'));
    fireEvent.click(homeRow!);
    expect(screen.getByRole('heading', { name: 'Reviewer' })).toBeTruthy();
    unmount();
    expect(unsubs[0]).toHaveBeenCalled();
    expect(unsubs[1]).toHaveBeenCalled();
  });

  it('opens the viewer, re-fetches the list on specs-changed, and falls back home when the spec goes away', async () => {
    await boot();
    const homeRow = screen
      .getAllByText('Reviewer')
      .find((el) => el.closest('main'));
    await act(async () => {
      fireEvent.click(homeRow!);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('body text')).toBeTruthy();

    const before = (api.listSpecs as ReturnType<typeof vi.fn>).mock.calls
      .length;
    list = [spec('b', 'Planner')];
    await act(async () => {
      specsChanged?.();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      (api.listSpecs as ReturnType<typeof vi.fn>).mock.calls.length,
    ).toBeGreaterThan(before);
    expect(screen.queryByRole('heading', { name: 'Reviewer' })).toBeNull();
    expect(screen.getByRole('list', { name: 'All specs' })).toBeTruthy();
  });

  it('[VIEW-08] the window keeps room for the sidebar, 320 px of text and the history panel', async () => {
    await boot();
    const min = api.setMinWindowWidth as ReturnType<typeof vi.fn>;
    expect(min).toHaveBeenLastCalledWith(260 + 320);
    const homeRow = screen
      .getAllByText('Reviewer')
      .find((el) => el.closest('main'));
    await act(async () => {
      fireEvent.click(homeRow!);
      await vi.advanceTimersByTimeAsync(0);
    });
    const last = min.mock.calls.at(-1)![0] as number;
    expect(last).toBeGreaterThan(260 + 320);
    expect(last).toBeLessThanOrEqual(260 + 320 + 420);
    fireEvent.click(screen.getByRole('button', { name: 'Version history' }));
    expect(min).toHaveBeenLastCalledWith(260 + 320);
  });

  it('[SB-06] the sidebar opens at the saved width and saves a new width', async () => {
    api.getSidebarWidth = vi.fn(async () => 330);
    await boot();
    const wrap = document.querySelector('.side-wrap') as HTMLElement;
    expect(wrap.style.width).toBe('330px');
    const sep = screen.getByRole('separator');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(api.setSidebarWidth).toHaveBeenCalledWith(346);
    expect(wrap.style.width).toBe('346px');
  });

  it('[SB-27] typing in the sidebar box opens the search page with that query, and Cmd+K focuses the box', async () => {
    list = [spec('a', 'Reviewer'), spec('b', 'Planner')];
    await boot();
    const box = screen.getByRole('searchbox', { name: 'Search specs' });
    await act(async () => {
      fireEvent.click(screen.getAllByText('Reviewer')[0]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.querySelector('.viewer, .toolbar')).not.toBeNull();
    fireEvent.change(box, { target: { value: 'plan' } });
    expect((box as HTMLInputElement).value).toBe('plan');
    api.searchSpecs = vi.fn(async () => [{ id: 'b', line: null }]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByRole('list', { name: 'All specs' })).toBeTruthy();
    expect(document.querySelectorAll('.rows .row-name').length).toBe(1);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect((box as HTMLInputElement).value).toBe('');
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(box);
  });

  it('[SB-27] focusing or clearing the box keeps the open spec; typing opens the search page', async () => {
    list = [spec('a', 'Reviewer')];
    await boot();
    const box = screen.getByRole('searchbox', { name: 'Search specs' });
    await act(async () => {
      fireEvent.click(screen.getAllByText('Reviewer')[0]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole('list', { name: 'All specs' })).toBeNull();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('list', { name: 'All specs' })).toBeNull();
    fireEvent.change(box, { target: { value: 'r' } });
    expect(screen.getByRole('list', { name: 'All specs' })).toBeTruthy();
  });

  async function clickAddFolder() {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add folder' }));
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it('reports how many specs an added folder has', async () => {
    api.addFolder = vi.fn(
      async () => ({ added: true, path: '/fake/code/proj', found: 3 }) as const,
    );
    await boot();
    await clickAddFolder();
    expect(screen.getByRole('status').textContent).toContain(
      'Added proj: found 3 specs.',
    );
  });

  it('says so when an added folder has no spec files', async () => {
    api.addFolder = vi.fn(
      async () => ({ added: true, path: '/fake/Projects/', found: 0 }) as const,
    );
    await boot();
    await clickAddFolder();
    expect(screen.getByRole('status').textContent).toContain(
      'No spec files found directly inside Projects. Choose the project folder itself.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows why a folder could not be added', async () => {
    api.addFolder = vi.fn(
      async () =>
        ({ added: false, path: '/fake/proj', error: 'disk full' }) as const,
    );
    await boot();
    await clickAddFolder();
    expect(screen.getByRole('status').textContent).toContain(
      "Couldn't add proj: disk full",
    );
    api.addFolder = vi.fn(async () => {
      throw new Error('IPC failed');
    });
    await clickAddFolder();
    expect(screen.getByRole('status').textContent).toContain(
      "Couldn't add the folder: IPC failed",
    );
  });

  const CHOOSE = {
    added: false,
    choose: true,
    path: '/fake/grok-routines',
    files: ['README.md', 'daily/news-digest.md', 'weekly/recap.mdc'],
    truncated: false,
  } as const;

  it('[PICK-04] Add folder in the window confirms the ticked files and shows the notice', async () => {
    api.addFolder = vi.fn(async () => CHOOSE);
    api.confirmAddFolder = vi.fn(
      async () =>
        ({ added: true, path: '/fake/grok-routines', found: 2 }) as const,
    );
    await boot();
    await clickAddFolder();
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('heading', {
        name: 'Choose files from “grok-routines”',
      }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Add folder' }),
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.confirmAddFolder).toHaveBeenCalledWith(
      '/fake/grok-routines',
      ['daily/news-digest.md', 'weekly/recap.mdc'],
      ['README.md'],
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain(
      'Added grok-routines: found 2 specs.',
    );
  });

  it('[PICK-05] Cancel calls cancelAddFolder and shows no notice', async () => {
    api.addFolder = vi.fn(async () => CHOOSE);
    api.cancelAddFolder = vi.fn(async () => undefined);
    api.confirmAddFolder = vi.fn();
    await boot();
    await clickAddFolder();
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Cancel',
        }),
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.cancelAddFolder).toHaveBeenCalledTimes(1);
    expect(api.confirmAddFolder).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  const GROK = '/fake/grok-routines';
  const withNew = (files: string[]): SyncStatus => ({
    state: 'watching',
    problems: [],
    unreachable: [],
    addedFolders: [GROK],
    lastSavedAt: null,
    newFiles: [{ folder: GROK, files }],
  });
  const click = async (el: HTMLElement) => {
    await act(async () => {
      fireEvent.click(el);
      await vi.advanceTimersByTimeAsync(0);
    });
  };

  it('[PICK-09] Review opens New files in “grok-routines” and Add files sends the ticks', async () => {
    api.getStatus = vi.fn(async () => withNew(['new-routine.md']));
    await boot();
    expect(screen.getByRole('alert').textContent).toContain(
      '1 new file in grok-routines.',
    );
    await click(screen.getByRole('button', { name: 'Review' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('heading', {
        name: 'New files in “grok-routines”',
      }),
    ).toBeTruthy();
    await click(within(dialog).getByRole('button', { name: 'Add files' }));
    expect(api.chooseFiles).toHaveBeenCalledWith(GROK, ['new-routine.md'], []);
    expect(screen.queryByRole('dialog')).toBeNull();
    // Unticked is sent as skipped.
    await click(screen.getByRole('button', { name: 'Review' }));
    await click(screen.getByRole('checkbox', { name: /new-routine\.md/ }));
    await click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Add files',
      }),
    );
    expect(api.chooseFiles).toHaveBeenLastCalledWith(
      GROK,
      [],
      ['new-routine.md'],
    );
  });

  it('[PICK-10] Skip sends every new file as unticked with no dialog', async () => {
    api.getStatus = vi.fn(async () => withNew(['a.md', 'b.md']));
    await boot();
    await click(screen.getByRole('button', { name: 'Skip' }));
    expect(api.chooseFiles).toHaveBeenCalledWith(GROK, [], ['a.md', 'b.md']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('[PICK-12] Choose Files… opens the dialog with included ticked and skipped unticked, and Save sends the change', async () => {
    api.listFolderFiles = vi.fn(async () => ({
      files: [
        { path: 'a.md', state: 'in' as const },
        { path: 'b.md', state: 'skip' as const },
      ],
      hasChoice: true,
      automatic: null,
      truncated: false,
    }));
    await boot();
    await act(async () => {
      chooseFilesCb!(GROK);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.listFolderFiles).toHaveBeenCalledWith(GROK);
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog)
        .getByRole('checkbox', { name: /a\.md/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(dialog)
        .getByRole('checkbox', { name: /b\.md/ })
        .getAttribute('aria-checked'),
    ).toBe('false');
    await click(within(dialog).getByRole('checkbox', { name: /a\.md/ }));
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(api.chooseFiles).toHaveBeenCalledWith(GROK, [], ['a.md', 'b.md']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('[PICK-13] in a code project the dialog shows the automatic note and starts unticked', async () => {
    api.listFolderFiles = vi.fn(async () => ({
      files: [{ path: 'docs/plan.md', state: 'new' as const }],
      hasChoice: false,
      automatic: '2 specs from Claude Code are added automatically.',
      truncated: false,
    }));
    await boot();
    await act(async () => {
      chooseFilesCb!('/fake/code/proj');
      await vi.advanceTimersByTimeAsync(0);
    });
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        '2 specs from Claude Code are added automatically.',
      ),
    ).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('checkbox', { name: /plan\.md/ })
        .getAttribute('aria-checked'),
    ).toBe('false');
    await click(within(dialog).getByRole('checkbox', { name: /plan\.md/ }));
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(api.chooseFiles).toHaveBeenCalledWith(
      '/fake/code/proj',
      ['docs/plan.md'],
      [],
    );
  });

  it('a cancelled folder choice shows nothing', async () => {
    await boot();
    await clickAddFolder();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows a startup failure in the banner instead of the empty state', async () => {
    api.whenReady = vi.fn(async () => {
      throw new Error('IPC down');
    });
    list = [];
    await boot();
    expect(screen.getByRole('alert').textContent).toContain(
      "Spec Vault couldn't start syncing: IPC down",
    );
    expect(screen.queryByText(/No specs found yet/)).toBeNull();
  });
});
