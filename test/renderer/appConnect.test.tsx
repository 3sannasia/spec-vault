// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/App';
import type {
  GithubState,
  SpecVaultApi,
  SyncStatus,
} from '../../src/shared/types';

const SPEC = {
  id: 'a',
  name: 'Reviewer',
  type: 'subagent',
  tool: 'Codex',
  format: 'toml',
  sourcePath: '/f/a.toml',
  resolvedPath: '/f/a.toml',
  rootPath: '/f',
  sourceRemoved: false,
  updatedAt: '2026-11-20T10:00:00.000Z',
  contentHash: 'h',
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
const conflictState: GithubState = {
  kind: 'paused',
  repo: 'you/lib',
  reason: 'conflict',
  message: 'Edited on GitHub.',
  lastPushAt: null,
  conflict: {
    path: 'p/review.md',
    specId: 'a',
    specName: 'review',
    githubText: 'G',
    macText: 'M',
  },
};
const openSpec = () =>
  fireEvent.click(
    screen.getAllByText('Reviewer').find((el) => el.closest('main'))!,
  );

let listeners: ((g: GithubState) => void)[];
const push = (g: GithubState) => listeners.forEach((l) => l(g));
let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  listeners = [];
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'));
  api = {
    whenReady: vi.fn(async () => ({ vaultError: null })),
    listSpecs: vi.fn(async () => [SPEC]),
    listVersions: vi.fn(async () => []),
    readVersion: vi.fn(async () => 'body'),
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
    getGithubState: vi.fn(async () => ({
      kind: 'disconnected',
      deviceSignIn: true,
    })),
    onRemoveFailed: vi.fn(() => () => {}),
    onGithubState: vi.fn((cb: (g: GithubState) => void) => {
      listeners.push(cb);
      return () => {
        listeners = listeners.filter((l) => l !== cb);
      };
    }),
    getClosedFolders: vi.fn(async () => []),
    getSidebarWidth: vi.fn(async () => 260),
    getHistoryPanel: vi.fn(async () => ({ open: true, width: 200 })),
    setHistoryPanel: vi.fn(async () => undefined),
    setMinWindowWidth: vi.fn(async () => undefined),
    searchSpecs: vi.fn(async () => []),
    onSpecsChanged: vi.fn(() => () => {}),
    onStatus: vi.fn(() => () => {}),
    onChooseFiles: vi.fn(() => () => {}),
    beginDeviceSignIn: vi.fn(async () => undefined),
    cancelConnect: vi.fn(async () => undefined),
    confirmTakeover: vi.fn(async () => undefined),
    disconnectGithub: vi.fn(async () => undefined),
    pushNow: vi.fn(async () => undefined),
    openExternalGithub: vi.fn(async () => undefined),
  };
  window.specVault = api as unknown as SpecVaultApi;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function boot() {
  render(<App />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
}
const setState = (g: GithubState) => act(() => push(g));

describe('App connect wiring', () => {
  it('Connect GitHub opens the dialog without starting sign-in', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(
      screen.getByRole('dialog', { name: 'Back up your library to GitHub' }),
    ).toBeTruthy();
    expect(api.beginDeviceSignIn).not.toHaveBeenCalled();
  });

  it('Cancel closes the dialog through cancelConnect', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.cancelConnect).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the footer Continue reopens the dialog mid-sign-in without restarting it', async () => {
    await boot();
    await setState({
      kind: 'signing-in',
      userCode: 'AAAA-BBBB',
      verificationUri: 'u',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('AAAA-BBBB')).toBeTruthy();
    expect(api.beginDeviceSignIn).not.toHaveBeenCalled();
  });

  it('[CONN-07] shows the takeover dialog when asked to confirm, and closes when connected', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    await setState({
      kind: 'confirm-takeover',
      repo: 'you/lib',
      macName: 'Old Mac',
      lastPushAt: null,
      specCount: 2,
      versionCount: 5,
    });
    expect(
      screen.getByRole('dialog', {
        name: 'Continue this library on this Mac?',
      }),
    ).toBeTruthy();
    await setState({ kind: 'uploading', repo: 'you/lib', lastPushAt: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sign in again from an expired-token error opens the dialog', async () => {
    await boot();
    await setState({
      kind: 'error',
      repo: 'you/lib',
      message: 'Token expired',
      signInAgain: true,
      retryAt: null,
      lastPushAt: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(
      screen.getByRole('dialog', { name: 'Back up your library to GitHub' }),
    ).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Token expired');
  });

  it('[SB-20] shows no countdown banner above the pages while waiting', async () => {
    await boot();
    await setState({
      kind: 'waiting',
      repo: 'you/lib',
      pushAt: '2026-11-25T12:00:30.000Z',
      count: 2,
      locked: 0,
      lastPushAt: null,
    });
    expect(screen.queryByText(/Pushing \d+ change/)).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Waiting to push' }),
    ).toBeNull();
    // the footer says it; the Backup tile carries it in its name
    expect(screen.getAllByText(/^Backing up/)).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Backup, backing up' }),
    ).toBeTruthy();
  });

  it('See details shows the paused panel', async () => {
    await boot();
    await setState({
      kind: 'paused',
      repo: 'you/lib',
      reason: 'public',
      message: 'This repo is now public.',
      conflict: null,
      lastPushAt: null,
    });
    expect(screen.queryByText('This repo is now public.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See details' }));
    expect(screen.getByText('This repo is now public.')).toBeTruthy();
  });

  it('See details from a spec page shows the panel', async () => {
    await boot();
    openSpec();
    await setState({
      kind: 'paused',
      repo: 'you/lib',
      reason: 'public',
      message: 'Now public.',
      conflict: null,
      lastPushAt: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'See details' }));
    expect(screen.getByText('Now public.')).toBeTruthy();
  });

  it('[BATCH-11] a conflict opens the panel by itself on Home and on a spec page; dismiss then See details reopens', async () => {
    await boot();
    await setState(conflictState);
    expect(
      screen.getByRole('button', { name: "Use my Mac's version" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(
      screen.queryByRole('button', { name: "Use my Mac's version" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See details' }));
    expect(
      screen.getByRole('button', { name: "Use my Mac's version" }),
    ).toBeTruthy();

    cleanup();
    await boot();
    openSpec();
    await setState(conflictState);
    expect(
      screen.getByRole('button', { name: "Use my Mac's version" }),
    ).toBeTruthy();
  });

  it.each<[string, GithubState]>([
    ['idle', { kind: 'idle', repo: 'you/lib', lastPushAt: null }],
    [
      'error',
      {
        kind: 'error',
        repo: 'you/lib',
        message: 'x',
        signInAgain: false,
        retryAt: null,
        lastPushAt: null,
      },
    ],
  ])(
    '[SET-01] GitHub settings offers Disconnect (after a confirm) from %s',
    async (_name, state) => {
      await boot();
      await setState(state);
      expect(
        screen.queryByRole('button', { name: 'GitHub settings' }),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'GitHub settings' }));
      expect(
        screen.getByRole('dialog', { name: 'GitHub backup' }),
      ).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', { name: 'Open repo on GitHub' }),
      );
      expect(api.openExternalGithub).toHaveBeenCalledWith('repo');
      fireEvent.click(
        screen.getByRole('button', { name: 'Disconnect GitHub' }),
      );
      expect(api.disconnectGithub).not.toHaveBeenCalled();
      expect(
        screen.getByText(
          'Stop backing up to you/lib? Your specs stay on this Mac.',
        ),
      ).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
      });
      expect(api.disconnectGithub).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it('[SET-01] GitHub settings names the connected repo', async () => {
    await boot();
    await setState({ kind: 'idle', repo: 'you/lib', lastPushAt: null });
    fireEvent.click(screen.getByRole('button', { name: 'GitHub settings' }));
    const dlg = screen.getByRole('dialog', { name: 'GitHub backup' });
    expect(dlg.textContent).toContain('Backing up to you/lib.');
  });

  it('no GitHub settings control while disconnected', async () => {
    await boot();
    expect(
      screen.queryByRole('button', { name: 'GitHub settings' }),
    ).toBeNull();
  });
});
