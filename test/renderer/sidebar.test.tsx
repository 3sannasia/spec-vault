// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Route } from '../../src/renderer/App';
import { Sidebar } from '../../src/renderer/components/Sidebar';
import { SidebarResizer } from '../../src/renderer/components/SidebarResizer';
import { SyncFooter } from '../../src/renderer/components/SyncFooter';
import type {
  GithubState,
  SpecSummary,
  SpecVaultApi,
  SyncStatus,
} from '../../src/shared/types';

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

let api: {
  [K in
    | 'getClosedFolders'
    | 'setFolderOpen'
    | 'setLocked'
    | 'getGithubState'
    | 'onGithubState']: ReturnType<typeof vi.fn>;
};
let closed: string[];

beforeEach(() => {
  onQuery = vi.fn();
  queryValue = '';
  routeValue = { page: 'home' };
  closed = [];
  api = {
    getClosedFolders: vi.fn(async () => closed),
    setFolderOpen: vi.fn(async () => undefined),
    setLocked: vi.fn(async () => undefined),
    getGithubState: vi.fn(async () => ({
      kind: 'idle',
      repo: 'me/r',
      lastPushAt: null,
    })),
    onGithubState: vi.fn(() => () => {}),
  };
  window.specVault = api as unknown as SpecVaultApi;
});
afterEach(cleanup);

const idle: GithubState = { kind: 'idle', repo: 'me/lib', lastPushAt: null };

const statusWith = (addedFolders: string[]): SyncStatus => ({
  state: 'watching',
  problems: [],
  unreachable: [],
  addedFolders,
  lastSavedAt: null,
  newFiles: [],
});

let onQuery = vi.fn();
let queryValue = '';
let routeValue: Route = { page: 'home' };

async function mount(
  specs: SpecSummary[],
  github: GithubState | null = idle,
  status: SyncStatus | null = statusWith(['/work/proj']),
  onRemoveFailed: (f: string) => void = () => {},
) {
  const onNavigate = vi.fn();
  render(
    <Sidebar
      specs={specs}
      route={routeValue}
      onNavigate={onNavigate}
      onAddFolder={() => {}}
      syncStatus={status}
      onRemoveFailed={onRemoveFailed}
      github={github}
      onConnect={() => {}}
      query={queryValue}
      onQuery={onQuery}
      width={260}
      onWidthChange={() => {}}
      onWidthCommit={() => {}}
    />,
  );
  await act(async () => {});
  return onNavigate;
}

describe('Sidebar project folders', () => {
  const proj = (id: string) =>
    spec(id, { scope: 'project', rootPath: '/work/proj', tool: null as never });

  it('[DEL-02] the trash button removes the folder by its root path', async () => {
    const removeFolder = vi.fn(async () => ({ removed: true }));
    Object.assign(api, { removeFolder });
    const onNavigate = await mount([proj('a')]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove proj from Spec Vault' }),
    );
    expect(removeFolder).toHaveBeenCalledWith('/work/proj');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('[DEL-02] right-click on the folder row shows the folder menu; a rejection is caught', async () => {
    const showFolderMenu = vi.fn(async () => {
      throw new Error('boom');
    });
    Object.assign(api, { showFolderMenu });
    await mount([proj('a')]);
    const row = screen.getByRole('button', { name: /^proj$/ });
    const notPrevented = fireEvent.contextMenu(row);
    expect(notPrevented).toBe(false);
    expect(showFolderMenu).toHaveBeenCalledWith('/work/proj');
    await act(async () => {});
  });

  it('[PICK-15] a Markdown spec shows its path without the extension and the Markdown tool never gets a folder badge', async () => {
    await mount([
      spec('md', {
        name: 'daily/news-digest',
        scope: 'project',
        rootPath: '/work/proj',
        tool: 'Markdown',
        type: 'instruction',
      }),
    ]);
    expect(screen.getByText('daily/news-digest')).toBeTruthy();
  });

  it('[SB-25] only added folders show the trash icon and the folder menu', async () => {
    const showFolderMenu = vi.fn(async () => undefined);
    Object.assign(api, { showFolderMenu });
    const other = (id: string) =>
      spec(id, {
        scope: 'project',
        rootPath: '/work/other',
        tool: null as never,
      });
    await mount([proj('a'), other('b')]);
    expect(
      screen.getByRole('button', { name: 'Remove proj from Spec Vault' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Remove other from Spec Vault' }),
    ).toBeNull();
    fireEvent.contextMenu(screen.getByRole('button', { name: /^other$/ }));
    expect(showFolderMenu).not.toHaveBeenCalled();
    fireEvent.contextMenu(screen.getByRole('button', { name: /^proj$/ }));
    expect(showFolderMenu).toHaveBeenCalledWith('/work/proj');
  });

  it('[SB-25] a failed removal is reported to the app', async () => {
    const removeFolder = vi.fn(async () => {
      throw new Error('boom');
    });
    Object.assign(api, { removeFolder });
    const onRemoveFailed = vi.fn();
    await mount([proj('a')], idle, statusWith(['/work/proj']), onRemoveFailed);
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove proj from Spec Vault' }),
    );
    await act(async () => {});
    expect(onRemoveFailed).toHaveBeenCalledWith('/work/proj');
  });

  it('[DEL-02] tool folders have no remove button', async () => {
    await mount([spec('review')]);
    expect(
      screen.queryByRole('button', { name: /Remove .* from Spec Vault/ }),
    ).toBeNull();
  });
});

describe('Deleted group and the x', () => {
  const gone = (id: string, over: Partial<SpecSummary> = {}) =>
    spec(id, { sourceRemoved: true, deleted: 'file', ...over });
  const goneProj = (id: string, root = '/work/old') =>
    spec(id, {
      sourceRemoved: true,
      deleted: 'project',
      scope: 'project',
      rootPath: root,
    });

  it('[DEL-01] the Deleted group shows its note and the specs whose file is gone', async () => {
    await mount([spec('kept'), gone('old')]);
    const group = screen
      .getByRole('button', { name: 'Deleted' })
      .closest('li.folder') as HTMLElement;
    expect(
      within(group).getByText('Previous saved versions still exist'),
    ).toBeTruthy();
    expect(within(group).getByText('old')).toBeTruthy();
    expect(within(group).queryByText('kept')).toBeNull();
    expect(screen.queryByText('No longer in use')).toBeNull();
  });

  it('[DEL-02] specs of a removed project appear under a Deleted folder with its name', async () => {
    await mount([goneProj('a'), goneProj('b'), gone('loose')]);
    const group = screen
      .getByRole('button', { name: 'Deleted' })
      .closest('li.folder') as HTMLElement;
    const folder = within(group).getByRole('button', { name: /^old$/ });
    expect(folder.getAttribute('aria-expanded')).toBe('true');
    const items = within(
      folder.closest('.folder-row-wrap')!.parentElement as HTMLElement,
    );
    expect(items.getByText('a')).toBeTruthy();
    expect(items.getByText('b')).toBeTruthy();
    expect(items.queryByText('loose')).toBeNull();
    expect(within(group).getByText('loose')).toBeTruthy();
  });

  const xFor = (name: string) =>
    screen.getByRole('button', { name: `Delete ${name} from Spec Vault` });

  it('[DEL-03] every Deleted spec has an x that shows on hover and focus, at the right edge', async () => {
    await mount([spec('live'), gone('old')]);
    expect(
      screen.queryByRole('button', { name: 'Delete live from Spec Vault' }),
    ).toBeNull();
    const row = screen.getByText('old').closest('li')!;
    expect(row.contains(xFor('old'))).toBe(true);
    expect(row.querySelector('.status-switch')).toBeNull();
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    expect(css).toMatch(/\.spec-row:hover \.spec-delete/);
    expect(css).toMatch(/\.spec-delete:focus-visible/);
  });

  it('[DEL-03] the x asks first: Cancel is the default and leaves everything, Delete calls deleteSpecs', async () => {
    const deleteSpecs = vi.fn(async () => undefined);
    Object.assign(api, { deleteSpecs });
    const onNavigate = await mount([gone('old')]);
    fireEvent.click(xFor('old'));
    await act(async () => {});
    const dlg = screen.getByRole('dialog');
    expect(
      within(dlg).getByRole('heading', {
        name: 'Delete “old” from Spec Vault?',
      }),
    ).toBeTruthy();
    expect(within(dlg).getByText('Spec')).toBeTruthy();
    expect(within(dlg).getByText('It’s removed from Spec Vault.')).toBeTruthy();
    expect(
      within(dlg).getByText('The copy on GitHub stays as it is.'),
    ).toBeTruthy();
    expect(document.activeElement).toBe(dlg);
    expect(
      within(dlg)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cancel', 'Delete']);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Cancel' }));
    expect(deleteSpecs).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(xFor('old'));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(deleteSpecs).toHaveBeenCalledWith(['old']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('[DEL-03] the dialog leaves out the GitHub sentence while GitHub is not connected', async () => {
    Object.assign(api, {
      getGithubState: vi.fn(async () => ({
        kind: 'disconnected',
        deviceSignIn: false,
      })),
    });
    await mount([gone('old')], { kind: 'disconnected', deviceSignIn: false });
    fireEvent.click(xFor('old'));
    await act(async () => {});
    const dlg = screen.getByRole('dialog');
    expect(within(dlg).getByText('It’s removed from Spec Vault.')).toBeTruthy();
    expect(within(dlg).queryByText(/GitHub/)).toBeNull();
  });

  it('[DEL-04] the x on a removed project deletes every spec in it', async () => {
    const deleteSpecs = vi.fn(async () => undefined);
    Object.assign(api, { deleteSpecs });
    await mount([goneProj('a'), goneProj('b'), goneProj('c', '/work/other')]);
    fireEvent.click(xFor('old'));
    await act(async () => {});
    const dlg = screen.getByRole('dialog');
    expect(
      within(dlg).getByRole('heading', {
        name: 'Delete “old” from Spec Vault?',
      }),
    ).toBeTruthy();
    expect(within(dlg).getByText('Project and its specs')).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Delete' }));
    expect(deleteSpecs).toHaveBeenCalledTimes(1);
    const [ids] = deleteSpecs.mock.calls[0] as unknown as [string[]];
    expect(ids.slice().sort()).toEqual(['a', 'b']);
  });
});

describe('Sidebar', () => {
  it('[SB-08] clicking the spec row outside the name opens the spec; the status switch only toggles the lock', async () => {
    const onNavigate = await mount([spec('review')]);
    const row = screen.getByText('review').closest('li')!;
    fireEvent.click(row);
    expect(onNavigate).toHaveBeenCalledWith({ page: 'spec', id: 'review' });
    onNavigate.mockClear();
    fireEvent.click(within(row).getByRole('button', { name: /Click to/ }));
    expect(api.setLocked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(api.setLocked).toHaveBeenCalledWith('review', true);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('[SB-02][SB-03] clicking a folder closes it and calls setFolderOpen', async () => {
    await mount([spec('review')]);
    const folder = screen.getByRole('button', { name: /Slash workflows/ });
    expect(folder.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(folder);
    expect(api.setFolderOpen).toHaveBeenCalledWith(
      'type:Claude Code/workflow',
      false,
    );
    expect(screen.queryByText('review')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Slash workflows/ }));
    expect(api.setFolderOpen).toHaveBeenLastCalledWith(
      'type:Claude Code/workflow',
      true,
    );
    expect(screen.getByText('review')).toBeTruthy();
  });

  it('[SB-03] folders open from getClosedFolders on mount', async () => {
    closed = ['tool:Codex', 'removed'];
    await mount([
      spec('a'),
      spec('x', { tool: 'Codex' }),
      spec('old', { sourceRemoved: true }),
    ]);
    expect(
      screen
        .getByRole('button', { name: /Codex/ })
        .getAttribute('aria-expanded'),
    ).toBe('false');
    expect(
      screen
        .getByRole('button', { name: /Deleted/ })
        .getAttribute('aria-expanded'),
    ).toBe('false');
    expect(screen.queryByText('x')).toBeNull();
    expect(screen.queryByText('old')).toBeNull();
    expect(screen.getByText('a')).toBeTruthy();
  });

  it('[SB-07] only the folder tree scrolls: the sync footer and Add folder sit outside it', async () => {
    await mount([spec('review')]);
    const scroll = screen.getByTestId('side-scroll');
    expect(scroll.contains(screen.getByText('review'))).toBe(true);
    expect(scroll.contains(screen.getByText('Backed up'))).toBe(false);
    expect(
      scroll.contains(screen.getByRole('button', { name: 'Add folder' })),
    ).toBe(false);
  });

  it('[SB-08] clicking a spec name navigates to it', async () => {
    const onNavigate = await mount([spec('review')]);
    fireEvent.click(screen.getByText('review'));
    expect(onNavigate).toHaveBeenCalledWith({ page: 'spec', id: 'review' });
  });

  it('[LOCK-01][BATCH-02] clicking a check mark calls setLocked(id, true)', async () => {
    await mount([spec('review', { syncStatus: 'ok' })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'On GitHub. Click to lock it to this Mac',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(api.setLocked).toHaveBeenCalledWith('review', true);
  });

  it('[LOCK-01] clicking a lock calls setLocked(id, false)', async () => {
    await mount([spec('review', { syncStatus: 'local' })]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Locked to this Mac. Click to push it',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back up' }));
    expect(api.setLocked).toHaveBeenCalledWith('review', false);
  });

  it('[LOCK-01][BATCH-02] labels waiting and failed icons', async () => {
    await mount([
      spec('a', { syncStatus: 'pending' }),
      spec('b', { syncStatus: 'error' }),
    ]);
    expect(
      screen.getByRole('button', {
        name: 'Waiting to push. Click to lock it to this Mac',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Couldn’t push. Click to lock it to this Mac',
      }),
    ).toBeTruthy();
  });

  it('[LOCK-01][LOCK-04][SB-22] a lock-only switch when disconnected', async () => {
    await mount(
      [
        spec('review', { syncStatus: 'none' }),
        spec('kept', { syncStatus: 'local' }),
      ],
      {
        kind: 'disconnected',
        deviceSignIn: true,
      },
    );
    expect(
      screen.queryByRole('button', { name: /lock it to this Mac/ }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Not backed up. Click to keep it on this Mac only',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(api.setLocked).toHaveBeenCalledWith('review', true);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Locked to this Mac. Click to push it',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back up' }));
    expect(api.setLocked).toHaveBeenCalledWith('kept', false);
    expect(screen.getByRole('button', { name: 'Connect GitHub' })).toBeTruthy();
    expect(screen.getByText('Not backed up yet')).toBeTruthy();
  });
});

describe('SidebarResizer', () => {
  function setup(width = 260) {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(
      <SidebarResizer width={width} onChange={onChange} onCommit={onCommit} />,
    );
    return { sep: screen.getByRole('separator'), onChange, onCommit };
  }
  const ptr = (type: string, clientX: number) =>
    new MouseEvent(type, { bubbles: true, clientX }) as unknown as PointerEvent;

  it('[SB-06] exposes its range', () => {
    const { sep } = setup();
    expect(sep.getAttribute('aria-valuemin')).toBe('200');
    expect(sep.getAttribute('aria-valuemax')).toBe('420');
    expect(sep.getAttribute('aria-valuenow')).toBe('260');
    expect(sep.getAttribute('aria-orientation')).toBe('vertical');
    expect(sep.tabIndex).toBe(0);
  });

  it('[SB-06] dragging clamps to 200-420 and saves once on release', () => {
    const { sep, onChange, onCommit } = setup();
    fireEvent(sep, ptr('pointerdown', 100));
    fireEvent(sep, ptr('pointermove', 150));
    expect(onChange).toHaveBeenLastCalledWith(310);
    fireEvent(sep, ptr('pointermove', 900));
    expect(onChange).toHaveBeenLastCalledWith(420);
    fireEvent(sep, ptr('pointermove', -900));
    expect(onChange).toHaveBeenLastCalledWith(200);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent(sep, ptr('pointerup', -900));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(200);
    fireEvent(sep, ptr('pointermove', 500));
    expect(onChange).toHaveBeenLastCalledWith(200);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('[SB-06] double-click resets to 260', () => {
    const { sep, onChange, onCommit } = setup(380);
    fireEvent.doubleClick(sep);
    expect(onChange).toHaveBeenCalledWith(260);
    expect(onCommit).toHaveBeenCalledWith(260);
  });

  it('[SB-06] arrow keys resize by 16', () => {
    const { sep, onChange, onCommit } = setup(260);
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(276);
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(244);
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('[VIEW-08] the sidebar stops where the text column would go under 320 px', () => {
    const onChange = vi.fn();
    render(
      <SidebarResizer
        width={300}
        onChange={onChange}
        getMax={() => 310}
        onCommit={() => {}}
      />,
    );
    const sep = screen.getByRole('separator');
    fireEvent(sep, ptr('pointerdown', 100));
    fireEvent(sep, ptr('pointermove', 400));
    expect(onChange).toHaveBeenLastCalledWith(310);
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(310);
  });

  it('[SB-06] arrow keys stop at the limits', () => {
    const { sep, onChange } = setup(205);
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(200);
  });
});

describe('SyncFooter', () => {
  const NOW = Date.parse('2026-11-25T12:00:00.000Z');
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('[SB-33] shows backed up with the time of the last backup', () => {
    render(
      <SyncFooter
        state={{
          kind: 'idle',
          repo: 'me/lib',
          lastPushAt: '2026-11-25T11:58:00.000Z',
        }}
        onConnect={() => {}}
      />,
    );
    expect(screen.getByText('Backed up')).toBeTruthy();
    expect(screen.getByText('2 minutes ago')).toBeTruthy();
  });

  it.each<GithubState>([
    {
      kind: 'waiting',
      repo: 'me/lib',
      pushAt: new Date(NOW + 42_000).toISOString(),
      count: 3,
      locked: 1,
      lastPushAt: null,
    },
    { kind: 'pushing', repo: 'me/lib', lastPushAt: null },
    { kind: 'uploading', repo: 'me/lib', lastPushAt: null },
  ])('[SB-20] shows a calm "Backing up…" with no numbers for %o', (state) => {
    const onSettings = vi.fn();
    const { container } = render(
      <SyncFooter state={state} onConnect={() => {}} onSettings={onSettings} />,
    );
    const footer = container.querySelector('.sync-footer')!;
    expect(footer.classList.contains('tone-wait')).toBe(false);
    expect(footer.querySelector('svg')).toBeNull();
    expect(footer.textContent).toBe('Backing up…GitHub settings');
    act(() => void vi.advanceTimersByTime(5000));
    expect(footer.textContent).toBe('Backing up…GitHub settings');
    fireEvent.click(screen.getByRole('button', { name: 'GitHub settings' }));
    expect(onSettings).toHaveBeenCalled();
  });

  it('[SB-22] shows retry and paused lines', () => {
    const err: GithubState = {
      kind: 'error',
      repo: 'me/lib',
      message: "Can't reach GitHub. Retrying in 30s.",
      signInAgain: false,
      retryAt: new Date(NOW + 30_000).toISOString(),
      lastPushAt: null,
    };
    const { unmount } = render(<SyncFooter state={err} onConnect={() => {}} />);
    expect(
      screen.getByText("Can't reach GitHub. Retrying in 30s."),
    ).toBeTruthy();
    unmount();
    render(
      <SyncFooter
        state={{
          kind: 'paused',
          repo: 'me/lib',
          reason: 'conflict',
          message: 'm',
          conflict: null,
          lastPushAt: null,
        }}
        onConnect={() => {}}
      />,
    );
    expect(screen.getByText('Sync paused')).toBeTruthy();
    expect(screen.getByText('See details')).toBeTruthy();
  });

  it('[SB-22] calls onConnect from the Connect GitHub button', () => {
    const onConnect = vi.fn();
    render(
      <SyncFooter
        state={{ kind: 'disconnected', deviceSignIn: true }}
        onConnect={onConnect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
  });
});

describe('Sidebar scenarios', () => {
  it('[SB-02] a folder chevron shows whether it is open, and folder rows show no counts', async () => {
    await mount([spec('a'), spec('b'), spec('c', { type: 'instruction' })]);
    const folder = screen.getByRole('button', { name: 'Slash workflows' });
    const chev = () => folder.querySelector('.chev') as SVGElement;
    expect(chev().style.transform).toBe('rotate(90deg)');
    fireEvent.click(folder);
    expect(chev().style.transform).toBe('rotate(0deg)');
    fireEvent.click(folder);
    expect(chev().style.transform).toBe('rotate(90deg)');
    const rows = Array.from(document.querySelectorAll('.folder-row'));
    expect(
      rows.map((r) => r.querySelector('.folder-name')!.textContent),
    ).toEqual(['Claude Code', 'Slash workflows', 'Instructions']);
    expect(
      rows.every((r) => !/\d/.test(r.textContent!.replace('CC', ''))),
    ).toBe(true);
  });

  it('[SB-04] a gone spec whose file comes back returns to its normal folder', async () => {
    const props = (specs: SpecSummary[]) => ({
      specs,
      route: { page: 'home' } as const,
      onNavigate: () => {},
      onAddFolder: () => {},
      syncStatus: statusWith([]),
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
      <Sidebar
        {...props([spec('kept'), spec('back', { sourceRemoved: true })])}
      />,
    );
    await act(async () => {});
    const removed = screen
      .getByRole('button', { name: 'Deleted' })
      .closest('li.folder')!;
    expect(within(removed as HTMLElement).getByText('back')).toBeTruthy();
    rerender(
      <Sidebar
        {...props([spec('kept'), spec('back', { sourceRemoved: false })])}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Deleted' })).toBeNull();
    const workflows = screen.getByRole('button', {
      name: 'Slash workflows',
    }).parentElement!;
    expect(within(workflows).getByText('back')).toBeTruthy();
  });

  it('[SB-05] tool folders show their badge and brand color; Projects and Deleted are grey', async () => {
    await mount([
      spec('a'),
      spec('x', { tool: 'Codex' }),
      spec('p', { scope: 'project', rootPath: '/work/proj' }),
      spec('old', { sourceRemoved: true }),
    ]);
    const top = (name: string) =>
      screen.getByRole('button', { name }).closest('li.folder') as HTMLElement;
    const guide = (name: string) =>
      (top(name).querySelector(':scope > .guide') as HTMLElement).style
        .borderLeftColor;
    const subIcon = (folder: string, name: string) =>
      within(top(folder))
        .getByRole('button', { name })
        .querySelector('svg:not(.chev)')!
        .getAttribute('stroke');
    expect(top('Claude Code').querySelector('.tool-badge')!.textContent).toBe(
      'CC',
    );
    expect(top('Codex').querySelector('.tool-badge')!.textContent).toBe('Cx');
    expect(guide('Claude Code')).toBe('rgb(232, 180, 160)');
    expect(guide('Codex')).toBe('rgb(159, 211, 194)');
    expect(subIcon('Claude Code', 'Slash workflows')).toBe('#d97757');
    expect(top('Projects').querySelector('.tool-badge')).toBeNull();
    expect(guide('Projects')).toBe('rgb(207, 202, 189)');
    expect(subIcon('Projects', 'proj')).toBe('#7a776d');
    expect(guide('Deleted')).toBe('rgb(207, 202, 189)');
  });

  it('[SB-07] the search box and tiles also stay outside the scrolling folder tree', async () => {
    await mount([spec('review')]);
    const scroll = screen.getByTestId('side-scroll');
    expect(
      scroll.contains(screen.getByRole('searchbox', { name: 'Search specs' })),
    ).toBe(false);
    expect(
      scroll.contains(screen.getByRole('group', { name: 'Sidebar view' })),
    ).toBe(false);
  });

  it('[SB-08] the spec name is a focusable button that opens the spec', async () => {
    const onNavigate = await mount([spec('review')]);
    const name = screen.getByRole('button', { name: 'review' });
    expect(name.tagName).toBe('BUTTON');
    name.focus();
    expect(document.activeElement).toBe(name);
    fireEvent.click(name); // what Enter does on a focused button
    expect(onNavigate).toHaveBeenCalledWith({ page: 'spec', id: 'review' });
  });
});

describe('Sidebar header (v4)', () => {
  const box = () => screen.getByRole('searchbox', { name: 'Search specs' });

  it('[SB-27] shows a search box above Folders | Backup and no Recent tile', async () => {
    await mount([spec('a')]);
    expect(screen.queryByRole('button', { name: 'Recent' })).toBeNull();
    const group = screen.getByRole('group', { name: 'Sidebar view' });
    expect(
      box().compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText('⌘K')).toBeTruthy();
  });

  it('[SB-27] typing sends the query, Escape clears it', async () => {
    await mount([spec('a')]);
    fireEvent.change(box(), { target: { value: 'rev' } });
    expect(onQuery).toHaveBeenLastCalledWith('rev');
    cleanup();
    queryValue = 'rev';
    await mount([spec('a')]);
    expect((box() as HTMLInputElement).value).toBe('rev');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(onQuery).toHaveBeenLastCalledWith('');
  });

  it('[SB-27] focusing the box leaves the open spec alone', async () => {
    routeValue = { page: 'spec', id: 'a' };
    const onNavigate = await mount([spec('a')]);
    fireEvent.focus(box());
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('[SB-28] Folders has a folder icon and Backup an upload arrow, both hidden from readers', async () => {
    await mount([spec('a')]);
    const folders = screen.getByRole('button', { name: 'Folders' });
    const backup = screen.getByRole('button', { name: 'Backup' });
    const fIcon = folders.querySelector('svg')!;
    expect(fIcon.getAttribute('aria-hidden')).toBe('true');
    expect(fIcon.querySelector('path')!.getAttribute('d')).toMatch(/^M3 7a2 2/);
    const bIcon = backup.querySelector('svg')!;
    expect(bIcon.getAttribute('aria-hidden')).toBe('true');
    expect(bIcon.querySelector('path')!.getAttribute('d')).toBe(
      'M12 16V5M7 10l5-5 5 5M5 19h14',
    );
    expect(bIcon.classList.contains('spin')).toBe(false);
  });

  it('[SB-30] names are never bold, even for a spec that changed, and nothing says it changed', async () => {
    await mount([spec('fresh', { unread: true } as never), spec('seen')]);
    expect(screen.getByText('fresh').style.fontWeight).toBe('');
    expect(screen.getByText('seen').style.fontWeight).toBe('');
    expect(screen.queryByText(/changed since you last opened it/)).toBeNull();
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    const rule = (sel: string) =>
      css.match(new RegExp(`(^|\\n)${sel}\\s*\\{[^}]*\\}`))?.[0] ?? '';
    expect(rule('\\.spec-name')).not.toMatch(/font-weight/);
    expect(rule('\\.spec-row')).not.toMatch(/font-weight/);
  });

  it('[SB-31] the logo sits after the name, hidden from readers, with no coral dot', async () => {
    await mount([spec('a')]);
    const brand = document.querySelector('.brand')!;
    expect(brand.children).toHaveLength(2);
    expect(brand.children[0].tagName).toBe('SPAN');
    expect(brand.children[0].textContent).toBe('Spec Vault');
    const logo = brand.children[1];
    expect(logo.tagName.toLowerCase()).toBe('svg');
    expect(logo.getAttribute('aria-hidden')).toBe('true');
    expect(logo.getAttribute('width')).toBe('26');
    expect(logo.innerHTML).not.toContain('f3efe6');
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    expect(css).not.toMatch(/\.brand::before/);
  });

  it('[SB-34] the Projects row has the grey code-brackets icon and projects have a folder', async () => {
    await mount([
      spec('p', {
        scope: 'project',
        rootPath: '/work/proj',
        tool: null as never,
      }),
    ]);
    const top = screen.getByRole('button', { name: 'Projects' });
    const icon = top.querySelector('svg:not(.chev)')!;
    expect(icon.querySelector('path')!.getAttribute('d')).toBe(
      'M8 7l-5 5 5 5M16 7l5 5-5 5',
    );
    expect(icon.getAttribute('stroke')).toBe('#8a867b');
    const proj = screen.getByRole('button', { name: /^proj$/ });
    expect(
      proj.querySelector('svg:not(.chev) path')!.getAttribute('d'),
    ).toMatch(/^M3 7a2 2/);
  });

  it('[ANIM-01] a waiting spec shows a spinning arc, and Reduce motion stops it', async () => {
    await mount([spec('w', { syncStatus: 'pending' }), spec('o')]);
    const row = screen.getByText('w').closest('li')!;
    expect(row.querySelector('.status-switch svg')!.classList).toContain(
      'spin',
    );
    const other = screen.getByText('o').closest('li')!;
    expect(other.querySelector('.status-switch svg.spin')).toBeNull();
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    expect(css).toMatch(/@keyframes spin/);
    expect(css).toMatch(/animation:\s*spin 0\.9s linear infinite/);
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.spin\s*\{\s*animation: none/,
    );
  });

  it('[SB-28] a spec row ends with its status icon at the right edge, name first', async () => {
    await mount([spec('a')]);
    const row = screen.getByText('a').closest('li')!;
    expect(row.children[0].classList.contains('spec-name')).toBe(true);
    expect(row.lastElementChild!.classList.contains('status-switch')).toBe(
      true,
    );
  });
});
