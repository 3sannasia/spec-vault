// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncFooter } from '../../src/renderer/components/SyncFooter';
import type { GithubState } from '../../src/shared/types';

const NOW = Date.parse('2026-11-25T12:00:00.000Z');
const later = (s: number) => new Date(NOW + s * 1000).toISOString();

function error(
  message: string,
  retryAt: string | null,
  signInAgain = false,
): GithubState {
  return {
    kind: 'error',
    repo: 'me/library',
    lastPushAt: null,
    message,
    signInAgain,
    retryAt,
  };
}

function renderFooter(state: GithubState) {
  return render(<SyncFooter state={state} onConnect={() => {}} />);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('SyncFooter error messages', () => {
  it('shows a refused push as branch protection, not as being offline', () => {
    renderFooter(
      error(
        "GitHub refused the push. Check the repo's branch protection settings.",
        null,
      ),
    );
    expect(
      screen.getByText(
        "GitHub refused the push. Check the repo's branch protection settings.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Can.t reach GitHub/)).toBeNull();
  });

  it('shows a failed status check with its own message and a live countdown', () => {
    renderFooter(
      error(
        "Spec Vault couldn't check what needs backing up. Retrying in 30s.",
        later(30),
      ),
    );
    expect(
      screen.getByText(
        "Spec Vault couldn't check what needs backing up. Retrying in 30s.",
      ),
    ).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(
      screen.getByText(
        "Spec Vault couldn't check what needs backing up. Retrying in 25s.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Can.t reach GitHub/)).toBeNull();
  });

  it('[SB-22] keeps the network message with a live countdown', () => {
    renderFooter(error("Can't reach GitHub. Retrying in 60s.", later(60)));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(
      screen.getByText("Can't reach GitHub. Retrying in 50s."),
    ).toBeTruthy();
  });

  it('[SB-22][BATCH-06] still asks to sign in again for an expired sign-in', () => {
    renderFooter(
      error('Sign in to GitHub again to keep backing up.', null, true),
    );
    expect(screen.getByText('Sign in to GitHub again')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeTruthy();
  });
});

describe('SyncFooter layout', () => {
  it('centers the disconnected, backed-up and backing-up states only', () => {
    const { container, rerender } = renderFooter({
      kind: 'disconnected',
      deviceSignIn: false,
    });
    expect(
      container.querySelector('.sync-footer')!.classList.contains('centered'),
    ).toBe(true);
    rerender(
      <SyncFooter
        state={{ kind: 'idle', repo: 'me/lib', lastPushAt: null }}
        onConnect={() => {}}
      />,
    );
    expect(
      container.querySelector('.sync-footer')!.classList.contains('centered'),
    ).toBe(true);
    rerender(
      <SyncFooter
        state={{ kind: 'pushing', repo: 'me/lib', lastPushAt: null }}
        onConnect={() => {}}
      />,
    );
    expect(
      container.querySelector('.sync-footer')!.classList.contains('centered'),
    ).toBe(true);
    rerender(<SyncFooter state={error('x', null)} onConnect={() => {}} />);
    expect(
      container.querySelector('.sync-footer')!.classList.contains('centered'),
    ).toBe(false);
  });
});

describe('SyncFooter backed-up layout', () => {
  it('[SB-21] centers "Backed up to GitHub" with the check after it, the time below, and GitHub settings', () => {
    const onSettings = vi.fn();
    const { container } = render(
      <SyncFooter
        state={{
          kind: 'idle',
          repo: 'me/library',
          lastPushAt: new Date(NOW - 5_000).toISOString(),
        }}
        onConnect={() => {}}
        onSettings={onSettings}
      />,
    );
    const footer = container.querySelector('.sync-footer')!;
    expect(footer.classList.contains('centered')).toBe(true);
    const title = screen.getByText('Backed up to GitHub');
    const check = footer.querySelector('svg')!;
    // the check mark comes after the title text
    expect(
      title.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText('Just now')).toBeTruthy();
    expect(screen.queryByText(/me\/library/)).toBeNull();
    screen.getByRole('button', { name: 'GitHub settings' }).click();
    expect(onSettings).toHaveBeenCalled();
  });
});

describe('SyncFooter scenarios', () => {
  it('[SB-21] the last backup time refreshes every 30 seconds', () => {
    renderFooter({
      kind: 'idle',
      repo: 'me/library',
      lastPushAt: new Date(NOW - 45_000).toISOString(),
    });
    expect(screen.getByText('Just now')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByText('1 minute ago')).toBeTruthy();
  });
});
