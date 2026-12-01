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
import { Sidebar } from '../../src/renderer/components/Sidebar';
import type {
  GithubState,
  SpecSummary,
  SpecVaultApi,
} from '../../src/shared/types';
import type { Route } from '../../src/renderer/App';

function spec(id: string, over: Partial<SpecSummary> = {}): SpecSummary {
  return {
    id,
    name: id,
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `/home/${id}.md`,
    resolvedPath: `/home/${id}.md`,
    rootPath: '/home',
    sourceRemoved: false,
    updatedAt: '2026-11-20T10:00:00.000Z',
    contentHash: `h-${id}`,
    deleted: null,
    scope: 'user',
    syncStatus: 'ok',
    onGithub: false,
    githubUrl: null,
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
    ...over,
  };
}

const idle: GithubState = { kind: 'idle', repo: 'me/lib', lastPushAt: null };
const disconnected: GithubState = { kind: 'disconnected', deviceSignIn: false };
const err: GithubState = {
  kind: 'error',
  repo: 'r',
  message: 'm',
  signInAgain: false,
  retryAt: null,
  lastPushAt: null,
};

let api: Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => {
  api = {
    getClosedFolders: vi.fn(async () => []),
    setFolderOpen: vi.fn(async () => undefined),
    setLocked: vi.fn(async () => undefined),
    pushNow: vi.fn(async () => undefined),
    pushSpec: vi.fn(async () => undefined),
    getGithubState: vi.fn(async () => idle),
    onGithubState: vi.fn(() => () => {}),
  };
  window.specVault = api as unknown as SpecVaultApi;
});
afterEach(cleanup);

async function mount(
  specs: SpecSummary[],
  github: GithubState | null = idle,
  extra: { onConnect?: () => void; route?: Route } = {},
) {
  const onNavigate = vi.fn();
  render(
    <Sidebar
      specs={specs}
      route={extra.route ?? { page: 'home' }}
      onNavigate={onNavigate}
      onAddFolder={() => {}}
      syncStatus={null}
      onRemoveFailed={() => {}}
      github={github}
      onConnect={extra.onConnect ?? (() => {})}
      query=""
      onQuery={() => {}}
      width={260}
      onWidthChange={() => {}}
      onWidthCommit={() => {}}
    />,
  );
  await act(async () => {});
  return onNavigate;
}

const backupTile = () => screen.getByRole('button', { name: /^Backup/ });
const foldersTile = () => screen.getByRole('button', { name: 'Folders' });
const open = async (
  specs: SpecSummary[],
  github: GithubState | null = idle,
) => {
  const nav = await mount(specs, github);
  fireEvent.click(backupTile());
  return nav;
};
const group = (name: string | RegExp) => screen.getByRole('button', { name });

describe('tiles', () => {
  it('[SB-27] Folders | Backup is a two-button group with exactly one pressed', async () => {
    await mount([spec('a')]);
    const g = screen.getByRole('group', { name: 'Sidebar view' });
    expect(within(g).getAllByRole('button')).toHaveLength(2);
    expect(foldersTile().getAttribute('aria-pressed')).toBe('true');
    expect(backupTile().getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Claude Code' })).toBeTruthy();
    fireEvent.click(backupTile());
    expect(foldersTile().getAttribute('aria-pressed')).toBe('false');
    expect(backupTile().getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('heading', { name: /Sync settings/ })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Back to folders' }),
    ).toBeNull();
    fireEvent.click(foldersTile());
    expect(foldersTile().getAttribute('aria-pressed')).toBe('true');
  });

  it('[SB-27] the view is not remembered across mounts', async () => {
    await mount([spec('a')]);
    fireEvent.click(backupTile());
    cleanup();
    await mount([spec('a')]);
    expect(foldersTile().getAttribute('aria-pressed')).toBe('true');
  });

  it.each<[string, GithubState | null, string, string | null]>([
    ['backed up', idle, 'Backup', null],
    ['unknown', null, 'Backup', null],
    [
      'uploading',
      { kind: 'uploading', repo: 'r', lastPushAt: null },
      'Backup, backing up',
      null,
    ],
    [
      'waiting',
      {
        kind: 'waiting',
        repo: 'r',
        pushAt: 'x',
        count: 2,
        locked: 0,
        lastPushAt: null,
      },
      'Backup, backing up',
      null,
    ],
    [
      'pushing',
      { kind: 'pushing', repo: 'r', lastPushAt: null },
      'Backup, backing up',
      null,
    ],
    ['disconnected', disconnected, 'Backup, not connected', 'clay'],
    [
      'connecting',
      { kind: 'signing-in', userCode: 'A', verificationUri: 'u' },
      'Backup, not connected',
      'clay',
    ],
    ['error', err, 'Backup, needs attention', 'red'],
    [
      'paused',
      {
        kind: 'paused',
        repo: 'r',
        reason: 'public',
        message: 'm',
        conflict: null,
        lastPushAt: null,
      },
      'Backup, needs attention',
      'red',
    ],
  ])('[SB-28] %s: name "%s", dot %s', async (_n, github, name, dot) => {
    await mount([spec('a')], github);
    const tile = screen.getByRole('button', { name });
    const busy = name === 'Backup, backing up';
    // Backing up shows the spinner in place of the upload arrow, and no dot.
    expect(tile.querySelector('svg.spin') !== null).toBe(busy);
    expect(tile.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    const el = tile.querySelector('.backup-dot');
    if (dot === null) expect(el).toBeNull();
    else {
      expect(el!.getAttribute('aria-hidden')).toBe('true');
      expect(el!.classList.contains(`dot-${dot}`)).toBe(true);
    }
  });
});

describe('Backup view groups', () => {
  const mixed = () => [
    spec('lk', { syncStatus: 'local' }),
    spec('pe', { syncStatus: 'pending' }),
    spec('bad', { syncStatus: 'error' }),
    spec('o1'),
    spec('o2', { tool: 'Codex' }),
  ];

  it('[ONE-04] shows the groups in order, hides empty ones, and Backed up is collapsed with a count', async () => {
    await open(mixed());
    const names = screen
      .getAllByRole('button', {
        name: /^(Locked|Needs backing up|Backed up · 2)$/,
      })
      .map((b) => b.textContent);
    expect(names).toEqual(['Locked', 'Needs backing up', 'Backed up · 2']);
    expect(group('Backed up · 2').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('o1')).toBeNull();
    expect(group('Needs backing up').getAttribute('aria-expanded')).toBe(
      'true',
    );
    cleanup();
    await open([spec('o1')]);
    expect(screen.queryByRole('button', { name: 'Locked' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Needs backing up' }),
    ).toBeNull();
  });

  it('[ONE-04] groups open and close, and are remembered while the sidebar stays mounted', async () => {
    await open(mixed());
    fireEvent.click(group('Backed up · 2'));
    expect(screen.getByText('o1')).toBeTruthy();
    fireEvent.click(group('Needs backing up'));
    expect(screen.queryByText('pe')).toBeNull();
    fireEvent.click(foldersTile());
    fireEvent.click(backupTile());
    expect(group('Needs backing up').getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(group('Backed up · 2').getAttribute('aria-expanded')).toBe('true');
  });

  it('[ONE-04] has tool folders with the specs inside, in the same row components as Folders', async () => {
    await open(mixed());
    fireEvent.click(group('Backed up · 2'));
    const li = screen.getByText('o2').closest('li')!;
    expect(li.classList.contains('spec-row')).toBe(true);
    expect(li.closest('ul')!.classList.contains('indented')).toBe(true);
    const tool = screen.getAllByRole('button', { name: 'Codex' })[0];
    expect(tool.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(tool);
    expect(screen.queryByText('o2')).toBeNull();
  });

  it('colors each group guide line', async () => {
    await open(mixed());
    fireEvent.click(group('Backed up · 2'));
    const line = (n: string) =>
      (
        group(n)
          .closest('li.folder')!
          .querySelector(':scope > .guide') as HTMLElement
      ).style.borderLeftColor;
    expect(line('Locked')).toBe('rgb(201, 196, 181)');
    expect(line('Needs backing up')).toBe('rgb(236, 201, 184)');
    expect(line('Backed up · 2')).toBe('rgb(207, 220, 192)');
  });

  it('rows open on any click, nest no buttons', async () => {
    const nav = await open([spec('pe', { syncStatus: 'pending' })]);
    const row = screen.getByText('pe').closest('li')!;
    fireEvent.click(row);
    expect(nav).toHaveBeenCalledWith({ page: 'spec', id: 'pe' });
    expect(row.querySelector('button button')).toBeNull();
  });

  it('[ONE-01] Needs backing up rows have an upload icon just left of the status icon, named for the spec; others do not', async () => {
    await open(mixed());
    fireEvent.click(group('Backed up · 2'));
    const row = screen.getByText('pe').closest('li')!;
    const kids = Array.from(row.querySelectorAll('button')).map(
      (b) => b.className,
    );
    expect(kids[1]).toContain('spec-push');
    expect(kids[2]).toContain('status-switch');
    const btn = within(row).getByRole('button', { name: 'Back up pe now' });
    expect(btn.getAttribute('title')).toBe('Back up this spec now');
    expect(
      within(screen.getByText('bad').closest('li')!).getByRole('button', {
        name: 'Back up bad now',
      }),
    ).toBeTruthy();
    for (const id of ['lk', 'o1']) {
      expect(
        within(screen.getByText(id).closest('li')!).queryByRole('button', {
          name: /^Back up .* now$/,
        }),
      ).toBeNull();
    }
  });

  it('[ONE-01] a row icon backs up only that spec, without opening it or starting the full backup', async () => {
    const nav = await open(mixed());
    fireEvent.click(
      within(screen.getByText('pe').closest('li')!).getByRole('button', {
        name: 'Back up pe now',
      }),
    );
    expect(api.pushSpec).toHaveBeenCalledTimes(1);
    expect(api.pushSpec).toHaveBeenCalledWith('pe');
    expect(api.pushNow).not.toHaveBeenCalled();
    expect(nav).not.toHaveBeenCalled();
  });

  it('[ONE-02] the icon after Needs backing up starts the full backup', async () => {
    const nav = await open(mixed());
    fireEvent.click(screen.getByRole('button', { name: 'Back up all now' }));
    expect(api.pushNow).toHaveBeenCalledTimes(1);
    expect(api.pushSpec).not.toHaveBeenCalled();
    expect(nav).not.toHaveBeenCalled();
  });

  it('a failing push does not throw', async () => {
    api.pushNow.mockRejectedValueOnce(new Error('x'));
    await open(mixed());
    fireEvent.click(screen.getByRole('button', { name: 'Back up all now' }));
    await act(async () => {});
    expect(
      screen.getByRole('button', { name: 'Back up all now' }),
    ).toBeTruthy();
  });

  it('shows "Couldn\'t back up" under a failed spec and no removal note', async () => {
    await open([
      spec('gone', { syncStatus: 'local', removing: true } as never),
      spec('bad', { syncStatus: 'error' }),
    ]);
    expect(screen.getByText("Couldn't back up")).toBeTruthy();
    expect(screen.queryByText(/Removing from GitHub/)).toBeNull();
    expect(screen.queryByText(/removed on the next backup/)).toBeNull();
  });

  it('[LOCK-14] the Locked group says new edits stay here and GitHub keeps the last copy, under its rows', async () => {
    await open([
      spec('kept', { syncStatus: 'local', onGithub: true }),
      spec('plain', { syncStatus: 'local' }),
      spec('pe', { syncStatus: 'pending' }),
    ]);
    const note = screen.getAllByText(
      'New edits stay on this Mac. GitHub keeps the last backed-up copy.',
    );
    expect(note).toHaveLength(1);
    const lockedGroup = group('Locked').closest('li.folder')!;
    expect(lockedGroup.contains(note[0])).toBe(true);
    const lastRow = screen.getByText('plain').closest('li')!;
    expect(
      lastRow.compareDocumentPosition(note[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('[LOCK-02] status switches in the Backup view ask first, then lock or unlock', async () => {
    await open([
      spec('pe', { syncStatus: 'pending' }),
      spec('lk', { syncStatus: 'local' }),
    ]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Waiting to push. Click to lock it to this Mac',
      }),
    );
    expect(api.setLocked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(api.setLocked).toHaveBeenCalledWith('pe', true);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Locked to this Mac. Click to push it',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back up' }));
    expect(api.setLocked).toHaveBeenCalledWith('lk', false);
  });

  it('[SB-19] before the GitHub state is known, does not claim "Not backed up yet"', async () => {
    await open([spec('a', { syncStatus: 'none' })], null);
    const view = within(screen.getByTestId('side-scroll'));
    expect(view.queryByText('Not backed up yet')).toBeNull();
    expect(view.queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
  });

  it('[SB-19] when disconnected shows one line with Connect GitHub and no old controls', async () => {
    const onConnect = vi.fn();
    await mount([spec('a', { syncStatus: 'none' })], disconnected, {
      onConnect,
    });
    fireEvent.click(backupTile());
    const view = within(screen.getByTestId('side-scroll'));
    expect(view.getByText('Not backed up yet')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Connect GitHub' }));
    expect(onConnect).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Push now' })).toBeNull();
  });
});

describe('lock confirmation', () => {
  it('[LOCK-02] names the spec and tool, explains, and Cancel changes nothing', async () => {
    await mount([spec('review', { syncStatus: 'ok' })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'On GitHub. Click to lock it to this Mac',
      }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Lock to this Mac?' });
    expect(within(dlg).getByText('review · Claude Code')).toBeTruthy();
    expect(
      within(dlg).getByText('New edits stay on this Mac and aren’t backed up.'),
    ).toBeTruthy();
    expect(within(dlg).queryByText(/The copy already on GitHub/)).toBeNull();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.setLocked).not.toHaveBeenCalled();
  });

  it('[LOCK-02][LOCK-13] unlocking asks "Back up to GitHub?" and Escape cancels', async () => {
    await mount([spec('review', { syncStatus: 'local' })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Locked to this Mac. Click to push it',
      }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Back up to GitHub?' });
    expect(within(dlg).queryByText(/in about a minute/)).toBeNull();
    expect(
      within(dlg).getByText('Your latest version goes up in the next backup.'),
    ).toBeTruthy();
    fireEvent.keyDown(dlg, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.setLocked).not.toHaveBeenCalled();
  });

  it('[LOCK-13] unlocking while GitHub is not connected says it backs up once connected', async () => {
    api.getGithubState.mockResolvedValue(disconnected);
    await mount([spec('review', { syncStatus: 'local' })], disconnected);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Locked to this Mac. Click to push it',
      }),
    );
    await act(async () => {});
    const dlg = screen.getByRole('dialog', { name: 'Back up to GitHub?' });
    expect(
      within(dlg).getByText(
        'Your latest version is backed up once GitHub is connected.',
      ),
    ).toBeTruthy();
    expect(within(dlg).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(dlg).getByRole('button', { name: 'Back up' })).toBeTruthy();
  });

  it('[LOCK-02] confirming calls setLocked once and closes; focus returns to the switch', async () => {
    await mount([spec('review', { syncStatus: 'ok' })]);
    const sw = screen.getByRole('button', {
      name: 'On GitHub. Click to lock it to this Mac',
    });
    sw.focus();
    fireEvent.click(sw);
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(api.setLocked).toHaveBeenCalledTimes(1);
    expect(api.setLocked).toHaveBeenCalledWith('review', true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(sw);
  });
});

describe('lock wording', () => {
  it('[LOCK-13] locking a spec that is on GitHub says its GitHub copy stays as it is', async () => {
    await mount([spec('review', { syncStatus: 'ok', onGithub: true })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'On GitHub. Click to lock it to this Mac',
      }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Lock to this Mac?' });
    expect(
      within(dlg).getByText('New edits stay on this Mac and aren’t backed up.'),
    ).toBeTruthy();
    expect(
      within(dlg).getByText('The copy already on GitHub stays as it is.'),
    ).toBeTruthy();
    expect(dlg.textContent).not.toContain(';');
    expect(dlg.textContent).not.toMatch(/removed/);
  });

  it('[LOCK-13] locking a spec never pushed says only the first sentence', async () => {
    await mount([spec('review', { syncStatus: 'pending', onGithub: false })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Waiting to push. Click to lock it to this Mac',
      }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Lock to this Mac?' });
    expect(
      within(dlg).getByText('New edits stay on this Mac and aren’t backed up.'),
    ).toBeTruthy();
    expect(within(dlg).queryByText(/already on GitHub/)).toBeNull();
  });
});

describe('Backup scenarios', () => {
  it('[SB-27] typing in the search box leaves the Backup view as it is, and the scroll area swaps views', async () => {
    const onNavigate = vi.fn();
    const props = (route: Route) => ({
      specs: [spec('a')],
      route,
      onNavigate,
      onAddFolder: () => {},
      syncStatus: null,
      onRemoveFailed: () => {},
      github: idle,
      onConnect: () => {},
      query: '',
      onQuery: () => {},
      width: 260,
      onWidthChange: () => {},
      onWidthCommit: () => {},
    });
    const { rerender } = render(
      <Sidebar {...props({ page: 'spec', id: 'a' })} />,
    );
    await act(async () => {});
    expect(
      screen.getByRole('button', { name: 'Slash workflows' }),
    ).toBeTruthy();
    fireEvent.click(backupTile());
    expect(
      screen.queryByRole('button', { name: 'Slash workflows' }),
    ).toBeNull();
    expect(group('Backed up · 1')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search specs' }), {
      target: { value: 'a' },
    });
    rerender(<Sidebar {...props({ page: 'home' })} />);
    expect(backupTile().getAttribute('aria-pressed')).toBe('true');
    expect(group('Backed up · 1')).toBeTruthy();
  });

  it('[ONE-04] open and closed Backup groups last for the session only', async () => {
    await open([spec('pe', { syncStatus: 'pending' }), spec('o1')]);
    fireEvent.click(group('Backed up · 1'));
    fireEvent.click(group('Needs backing up'));
    expect(group('Backed up · 1').getAttribute('aria-expanded')).toBe('true');
    cleanup();
    await open([spec('pe', { syncStatus: 'pending' }), spec('o1')]);
    expect(group('Backed up · 1').getAttribute('aria-expanded')).toBe('false');
    expect(group('Needs backing up').getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('[SB-19] while GitHub is not connected the Backup view still lists locked specs', async () => {
    await open(
      [
        spec('secret', { syncStatus: 'local' }),
        spec('plain', { syncStatus: 'none' }),
      ],
      disconnected,
    );
    const view = within(screen.getByTestId('side-scroll'));
    expect(view.getByText('Not backed up yet')).toBeTruthy();
    expect(
      view
        .getByRole('button', { name: 'Locked' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(view.getByText('secret')).toBeTruthy();
  });

  it('[LOCK-02] focus stays inside the lock dialog while tabbing', async () => {
    await mount([spec('review', { syncStatus: 'ok' })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'On GitHub. Click to lock it to this Mac',
      }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Lock to this Mac?' });
    expect(dlg.contains(document.activeElement)).toBe(true);
    const cancel = within(dlg).getByRole('button', { name: 'Cancel' });
    const lock = within(dlg).getByRole('button', { name: 'Lock' });
    lock.focus();
    fireEvent.keyDown(lock, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(lock);
  });
});
