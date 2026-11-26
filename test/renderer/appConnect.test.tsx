// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/App';
import type { GithubState, SpecVaultApi, SyncStatus } from '../../src/shared/types';

let push: (g: GithubState) => void;
let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'));
  api = {
    whenReady: vi.fn(async () => ({ vaultError: null })),
    listSpecs: vi.fn(async () => []),
    getStatus: vi.fn(async () => ({ state: 'watching', problems: [], lastSavedAt: null }) as SyncStatus),
    getGithubState: vi.fn(async () => ({ kind: 'disconnected', deviceSignIn: true })),
    onGithubState: vi.fn((cb: (g: GithubState) => void) => {
      push = cb;
      return () => {};
    }),
    getClosedFolders: vi.fn(async () => []),
    getSidebarWidth: vi.fn(async () => 260),
    onSpecsChanged: vi.fn(() => () => {}),
    onStatus: vi.fn(() => () => {}),
    beginDeviceSignIn: vi.fn(async () => undefined),
    cancelConnect: vi.fn(async () => undefined),
    confirmTakeover: vi.fn(async () => undefined),
    disconnectGithub: vi.fn(async () => undefined),
    pushNow: vi.fn(async () => undefined),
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
    expect(screen.getByRole('dialog', { name: 'Back up your library to GitHub' })).toBeTruthy();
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
    await setState({ kind: 'signing-in', userCode: 'AAAA-BBBB', verificationUri: 'u' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('AAAA-BBBB')).toBeTruthy();
    expect(api.beginDeviceSignIn).not.toHaveBeenCalled();
  });

  it('shows the takeover dialog when asked to confirm, and closes when connected', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    await setState({ kind: 'confirm-takeover', repo: 'you/lib', macName: 'Old Mac', lastPushAt: null, specCount: 2, versionCount: 5 });
    expect(screen.getByRole('dialog', { name: 'Continue this library on this Mac?' })).toBeTruthy();
    await setState({ kind: 'uploading', repo: 'you/lib', lastPushAt: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sign in again from an expired-token error opens the dialog', async () => {
    await boot();
    await setState({ kind: 'error', repo: 'you/lib', message: 'Token expired', signInAgain: true, retryAt: null, lastPushAt: null });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(screen.getByRole('dialog', { name: 'Back up your library to GitHub' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Token expired');
  });

  it('shows the batch banner above the list while waiting', async () => {
    await boot();
    await setState({ kind: 'waiting', repo: 'you/lib', pushAt: '2026-11-25T12:00:30.000Z', count: 2, locked: 0, lastPushAt: null });
    expect(screen.getByText('Pushing 2 changes to GitHub in 28s')).toBeTruthy();
    await setState({ kind: 'idle', repo: 'you/lib', lastPushAt: null });
    expect(screen.queryByRole('button', { name: 'Push now' })).toBeNull();
  });

  it('See details shows the paused panel', async () => {
    await boot();
    await setState({ kind: 'paused', repo: 'you/lib', reason: 'public', message: 'This repo is now public.', conflict: null, lastPushAt: null });
    expect(screen.queryByText('This repo is now public.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See details' }));
    expect(screen.getByText('This repo is now public.')).toBeTruthy();
  });
});
