// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchBanner } from '../../src/renderer/components/BatchBanner';
import { SyncPausedPanel } from '../../src/renderer/components/SyncPausedPanel';
import type { GithubState, SpecVaultApi } from '../../src/shared/types';

type Paused = Extract<GithubState, { kind: 'paused' }>;
let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'));
  api = {
    useMacVersion: vi.fn(async () => undefined),
    disconnectGithub: vi.fn(async () => undefined),
    pushNow: vi.fn(async () => undefined),
  };
  window.specVault = api as unknown as SpecVaultApi;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const conflict: Paused = {
  kind: 'paused',
  repo: 'you/lib',
  reason: 'conflict',
  message: 'Someone changed review.md directly on GitHub.',
  lastPushAt: null,
  conflict: { path: 'claude-code/commands/review.md', specId: 's', specName: 'review', githubText: 'GH TEXT', macText: 'MAC TEXT' },
};

describe('SyncPausedPanel', () => {
  it('conflict panel calls useMacVersion', async () => {
    render(<SyncPausedPanel state={conflict} />);
    expect(screen.getByText('Someone changed review.md directly on GitHub.')).toBeTruthy();
    expect(screen.getByText('GH TEXT')).toBeTruthy();
    expect(screen.getByText('MAC TEXT')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: "Use my Mac's version" })));
    expect(api.useMacVersion).toHaveBeenCalled();
  });

  it('Disconnect GitHub calls disconnectGithub and shows a rejection', async () => {
    api.disconnectGithub.mockRejectedValue(new Error('nope'));
    render(<SyncPausedPanel state={conflict} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Disconnect GitHub' })));
    expect(screen.getByRole('alert').textContent).toBe('nope');
  });

  it('without a conflict it shows the message and only Disconnect', () => {
    render(<SyncPausedPanel state={{ ...conflict, reason: 'public', conflict: null, message: 'This repo is now public.' }} />);
    expect(screen.getByText('This repo is now public.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Use my Mac's version" })).toBeNull();
    expect(screen.getByRole('button', { name: 'Disconnect GitHub' })).toBeTruthy();
  });

  it('an unsafe link pause shows its message and only Disconnect', () => {
    const message = "Your library repo on GitHub contains a link Spec Vault can't safely use (devin). Remove it on GitHub to keep syncing.";
    render(<SyncPausedPanel state={{ ...conflict, reason: 'unsafe', conflict: null, message }} />);
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Use my Mac's version" })).toBeNull();
  });
});

describe('BatchBanner', () => {
  const waiting = (locked: number, count = 3): Extract<GithubState, { kind: 'waiting' }> => ({
    kind: 'waiting',
    repo: 'you/lib',
    pushAt: '2026-11-25T12:00:42.000Z',
    count,
    locked,
    lastPushAt: null,
  });

  it('batch banner counts down and Push now calls pushNow', async () => {
    render(<BatchBanner state={waiting(2)} />);
    expect(screen.getByText('Pushing 3 changes to GitHub in 42s · 2 locked')).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText('Pushing 3 changes to GitHub in 32s · 2 locked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Push now' }));
    expect(api.pushNow).toHaveBeenCalled();
  });

  it('uses the singular and omits locked when none', () => {
    render(<BatchBanner state={waiting(0, 1)} />);
    expect(screen.getByText('Pushing 1 change to GitHub in 42s')).toBeTruthy();
  });
});
