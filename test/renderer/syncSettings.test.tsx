// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../../src/renderer/components/Sidebar';
import type { GithubState, SpecSummary, SpecVaultApi } from '../../src/shared/types';

function spec(id: string, over: Partial<SpecSummary> = {}): SpecSummary {
  return {
    id, name: id, type: 'workflow', tool: 'Claude Code', format: 'markdown', sourcePath: `/home/${id}.md`,
    resolvedPath: `/home/${id}.md`, rootPath: '/home', sourceRemoved: false, updatedAt: '2026-11-20T10:00:00.000Z',
    contentHash: `h-${id}`, unread: false, scope: 'user', syncStatus: 'ok', removing: false, githubUrl: null,
    alsoUsedBy: [], libraryRel: 'x.md', files: [], skipped: [], ...over,
  };
}

const NOW = Date.parse('2026-11-25T12:00:00.000Z');
const idle: GithubState = { kind: 'idle', repo: 'me/lib', lastPushAt: new Date(NOW - 5_000).toISOString() };
const disconnected: GithubState = { kind: 'disconnected', deviceSignIn: false };

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  api = {
    getClosedFolders: vi.fn(async () => []),
    setFolderOpen: vi.fn(async () => undefined),
    setLocked: vi.fn(async () => undefined),
    pushNow: vi.fn(async () => undefined),
  };
  window.specVault = api as unknown as SpecVaultApi;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function mount(specs: SpecSummary[], github: GithubState | null = idle, extra: { onConnect?: () => void } = {}) {
  const onNavigate = vi.fn();
  render(
    <Sidebar
      specs={specs}
      route={{ page: 'home' }}
      onNavigate={onNavigate}
      onAddFolder={() => {}}
      github={github}
      onConnect={extra.onConnect ?? (() => {})}
      width={260}
      onWidthChange={() => {}}
      onWidthCommit={() => {}}
    />,
  );
  await act(async () => {});
  return onNavigate;
}

const tile = () => screen.getByRole('button', { name: /^(Backing up…|Backed up|Not backed up|Needs attention)$/ });
const open = async (specs: SpecSummary[], github: GithubState | null = idle) => {
  const nav = await mount(specs, github);
  fireEvent.click(tile());
  return nav;
};

describe('sync tile', () => {
  it.each<[string, GithubState | null, string]>([
    ['uploading', { kind: 'uploading', repo: 'r', lastPushAt: null }, 'Backing up…'],
    ['waiting', { kind: 'waiting', repo: 'r', pushAt: 'x', count: 2, locked: 0, lastPushAt: null }, 'Backing up…'],
    ['pushing', { kind: 'pushing', repo: 'r', lastPushAt: null }, 'Backing up…'],
    ['idle', idle, 'Backed up'],
    ['disconnected', disconnected, 'Not backed up'],
    ['connecting', { kind: 'signing-in', userCode: 'A', verificationUri: 'u' }, 'Not backed up'],
    ['error', { kind: 'error', repo: 'r', message: 'm', signInAgain: false, retryAt: null, lastPushAt: null }, 'Needs attention'],
    ['paused', { kind: 'paused', repo: 'r', reason: 'public', message: 'm', conflict: null, lastPushAt: null }, 'Needs attention'],
  ])('labels %s as "%s"', async (_n, github, label) => {
    await mount([spec('a')], github);
    expect(screen.getByRole('button', { name: label })).toBeTruthy();
  });

  it('sits beside Home and shows a red dot only when it needs attention', async () => {
    await mount([spec('a')], { kind: 'error', repo: 'r', message: 'm', signInAgain: false, retryAt: null, lastPushAt: null });
    const home = screen.getByRole('button', { name: 'Home' });
    expect(home.parentElement).toBe(tile().parentElement);
    expect(tile().querySelector('.attention-dot')).toBeTruthy();
    cleanup();
    await mount([spec('a')], idle);
    expect(tile().querySelector('.attention-dot')).toBeNull();
  });

  it('is a toggle button that swaps the folder tree for Sync settings and back', async () => {
    await mount([spec('a')]);
    expect(tile().getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Claude Code' })).toBeTruthy();
    fireEvent.click(tile());
    expect(tile().getAttribute('aria-pressed')).toBe('true');
    expect(tile().classList.contains('sel')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Sync settings' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Claude Code' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add folder' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to folders' }));
    expect(screen.getByRole('button', { name: 'Claude Code' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sync settings' })).toBeNull();
    fireEvent.click(tile());
    fireEvent.click(tile());
    expect(screen.getByRole('button', { name: 'Claude Code' })).toBeTruthy();
  });

  it('is not remembered across mounts', async () => {
    await mount([spec('a')]);
    fireEvent.click(tile());
    cleanup();
    await mount([spec('a')]);
    expect(screen.queryByRole('heading', { name: 'Sync settings' })).toBeNull();
  });
});

describe('Sync settings view', () => {
  it('lists waiting specs with Push now under the title', async () => {
    await open([spec('p1', { syncStatus: 'pending' }), spec('o', { syncStatus: 'ok' })]);
    const section = screen.getByRole('region', { name: 'Waiting to back up' });
    expect(within(section).getByRole('button', { name: 'p1' })).toBeTruthy();
    expect(within(section).queryByRole('button', { name: 'o' })).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: 'Push now' }));
    expect(api.pushNow).toHaveBeenCalled();
  });

  it('lists locked specs still on GitHub under Removing from GitHub, with an unlock switch', async () => {
    await open([spec('gone', { syncStatus: 'local', removing: true }), spec('kept', { syncStatus: 'local' })]);
    const removing = screen.getByRole('region', { name: 'Removing from GitHub' });
    expect(within(removing).getByRole('button', { name: 'gone' })).toBeTruthy();
    expect(within(removing).queryByRole('button', { name: 'kept' })).toBeNull();
    const locked = screen.getByRole('region', { name: 'Locked to this Mac' });
    expect(within(locked).getByRole('button', { name: 'kept' })).toBeTruthy();
    expect(within(locked).queryByRole('button', { name: 'gone' })).toBeNull();
    fireEvent.click(within(locked).getByRole('button', { name: 'Locked to this Mac. Click to push it' }));
    expect(api.setLocked).toHaveBeenCalledWith('kept', false);
  });

  it("lists failures under Couldn't back up", async () => {
    await open([spec('bad', { syncStatus: 'error' })]);
    const section = screen.getByRole('region', { name: "Couldn't back up" });
    expect(within(section).getByRole('button', { name: 'bad' })).toBeTruthy();
  });

  it('summarises backed-up specs in one line, not a list', async () => {
    await open([spec('a'), spec('b'), spec('c', { syncStatus: 'pending' })]);
    expect(screen.getByText('2 specs · last backup Just now')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Backed up' })?.querySelector('button')).toBeFalsy();
    cleanup();
    await open([spec('a')]);
    expect(screen.getByText('1 spec · last backup Just now')).toBeTruthy();
  });

  it('hides empty sections', async () => {
    await open([spec('a')]);
    for (const name of ['Waiting to back up', 'Removing from GitHub', "Couldn't back up", 'Locked to this Mac']) {
      expect(screen.queryByRole('region', { name })).toBeNull();
    }
  });

  it('rows open the spec on any click, are bold when unread, and nest no buttons', async () => {
    const nav = await open([spec('p1', { syncStatus: 'pending', unread: true })]);
    const section = screen.getByRole('region', { name: 'Waiting to back up' });
    const row = section.querySelector('li')!;
    expect(within(row).getByText('p1').style.fontWeight).toBe('700');
    fireEvent.click(row);
    expect(nav).toHaveBeenCalledWith({ page: 'spec', id: 'p1' });
    expect(row.querySelector('button button')).toBeNull();
    nav.mockClear();
    fireEvent.click(within(row).getByRole('button', { name: 'Waiting to push. Click to lock it to this Mac' }));
    expect(nav).not.toHaveBeenCalled();
    expect(api.setLocked).toHaveBeenCalledWith('p1', true);
  });

  it('when disconnected shows one line with Connect GitHub', async () => {
    const onConnect = vi.fn();
    await mount([spec('a', { syncStatus: 'none' })], disconnected, { onConnect });
    fireEvent.click(tile());
    const view = screen.getByRole('heading', { name: 'Sync settings' }).parentElement!;
    expect(within(view).getByText('Not backed up yet')).toBeTruthy();
    fireEvent.click(within(view).getByRole('button', { name: 'Connect GitHub' }));
    expect(onConnect).toHaveBeenCalled();
    expect(within(view).queryByText(/last backup/)).toBeNull();
  });
});
