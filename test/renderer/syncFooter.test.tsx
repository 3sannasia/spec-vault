// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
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
  const css = readFileSync('src/renderer/styles.css', 'utf8');
  const rule = (sel: string) =>
    css.match(
      new RegExp(`(?:^|\\n)${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`),
    )?.[1] ?? '';

  const paused: GithubState = {
    kind: 'paused',
    repo: 'me/lib',
    reason: 'public',
    message: 'm',
    conflict: null,
    lastPushAt: null,
  };
  const cases: [string, GithubState, string, string][] = [
    [
      'not connected',
      { kind: 'disconnected', deviceSignIn: false },
      'Not backed up yet',
      'Connect GitHub',
    ],
    [
      'connecting',
      { kind: 'signing-in', userCode: 'X', verificationUri: 'u' },
      'Connecting to GitHub',
      'Continue',
    ],
    [
      'backing up',
      { kind: 'pushing', repo: 'me/lib', lastPushAt: null },
      'Backing up…',
      'GitHub settings',
    ],
    [
      'backed up',
      { kind: 'idle', repo: 'me/lib', lastPushAt: later(-5) },
      'Backed upJust now',
      'GitHub settings',
    ],
    [
      'error',
      error("Can't reach GitHub. Retrying in 30s.", null),
      "Can't reach GitHub. Retrying in 30s.",
      'GitHub settings',
    ],
    [
      'sign in again',
      error('x', null, true),
      'Sign in to GitHub again',
      'Sign in again',
    ],
    ['paused', paused, 'Sync paused', 'See details'],
  ];

  it.each(cases)(
    '[SB-33] %s: status on the left, one action on the right, on one row with no box',
    (_n, state, left, action) => {
      const { container } = render(
        <SyncFooter
          state={state}
          onConnect={() => {}}
          onDetails={() => {}}
          onSettings={() => {}}
        />,
      );
      const row = container.querySelector('.sync-footer .footer-row')!;
      expect(row.children).toHaveLength(2);
      expect(row.children[0].classList.contains('footer-status')).toBe(true);
      expect(row.children[0].textContent).toBe(left);
      const btn = row.children[1];
      expect(btn.tagName).toBe('BUTTON');
      expect(btn.classList.contains('footer-action')).toBe(true);
      expect(btn.textContent).toBe(action);
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expect(container.textContent).not.toContain('me/lib');
    },
  );

  it('[SB-33] actions call their handlers', () => {
    const onConnect = vi.fn();
    const onDetails = vi.fn();
    const onSettings = vi.fn();
    for (const st of [
      { kind: 'disconnected', deviceSignIn: false } as GithubState,
      paused,
      { kind: 'idle', repo: 'r', lastPushAt: null } as GithubState,
    ]) {
      const { unmount } = render(
        <SyncFooter
          state={st}
          onConnect={onConnect}
          onDetails={onDetails}
          onSettings={onSettings}
        />,
      );
      screen.getByRole('button').click();
      unmount();
    }
    expect(onConnect).toHaveBeenCalledTimes(1);
    expect(onDetails).toHaveBeenCalledTimes(1);
    expect(onSettings).toHaveBeenCalledTimes(1);
  });

  it('[SB-33] the row keeps the action whole and lets the status wrap', () => {
    const row = rule('.footer-row');
    expect(row).toContain('display: flex');
    expect(row).toContain('justify-content: space-between');
    expect(rule('.footer-status')).toContain('min-width: 0');
    const action = rule('.footer-action');
    expect(action).toContain('flex: none');
    expect(action).toContain('white-space: nowrap');
    expect(action).toContain('#b5562f');
    expect(action).toContain('font-weight: 600');
    expect(rule('.footer-action:hover')).toContain(
      'text-decoration: underline',
    );
  });

  it('[SB-33] failures are red, backed up has a green check and a muted time, nothing has a box', () => {
    const { container, unmount } = renderFooter(error('Boom.', null, true));
    expect(
      container.querySelector('.sync-footer')!.classList.contains('tone-error'),
    ).toBe(true);
    expect(rule('.tone-error .footer-status')).toContain('#a2321a');
    unmount();
    const ok = renderFooter({ kind: 'idle', repo: 'r', lastPushAt: later(-5) });
    expect(ok.container.querySelector('.footer-status svg')).not.toBeNull();
    expect(rule('.footer-status svg')).toContain('#3f6b2a');
    expect(rule('.footer-when')).toContain('var(--muted)');
    const box = rule('.sync-footer');
    expect(box).toContain('border-top: 1px solid #ddd9cc');
    expect(box).not.toMatch(/background|border-radius/);
  });

  it('[SB-33] Add folder is a full-width dashed outline button, 34 px tall', () => {
    const add = rule('.add-folder');
    expect(add).toContain('1px dashed #b5562f');
    expect(add).toContain('border-radius: 8px');
    expect(add).toContain('background: none');
    expect(add).toContain('font-size: 12px');
    expect(add).toContain('height: 34px');
  });

  it('[SB-33] the backed-up time refreshes every 30 seconds', () => {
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

describe('SyncFooter backing up', () => {
  const css = readFileSync('src/renderer/styles.css', 'utf8');

  it('[ANIM-02] "Backing up" with its dots in a kept space, read as "Backing up…"', () => {
    const { container } = renderFooter({
      kind: 'pushing',
      repo: 'me/lib',
      lastPushAt: null,
    });
    const status = container.querySelector('.footer-status')!;
    const dots = status.querySelector('.dots')!;
    expect(dots.getAttribute('aria-hidden')).toBe('true');
    expect(dots.textContent).toBe('');
    expect(status.textContent).toBe('Backing up…');
    expect(screen.getByText('…').className).toContain('sr-only');
    // the dots keep their own width so the words never move
    expect(css).toMatch(
      /\.dots \{[^}]*display: inline-block;[^}]*width: 1\.1em/,
    );
  });

  it('[ANIM-02] adds the dots one per 0.4 s and stays still with Reduce motion', () => {
    expect(css).toMatch(
      /\.dots::after \{[^}]*animation: dots 1\.6s steps\(1,\s*end\) infinite/,
    );
    const frames = css.match(/@keyframes dots \{([\s\S]*?)\n\}/)![1];
    expect(frames).toMatch(/0%[^}]*content: ''/);
    expect(frames).toMatch(/25%[^}]*content: '\.'/);
    expect(frames).toMatch(/50%[^}]*content: '\.\.'/);
    expect(frames).toMatch(/75%[^}]*content: '\.\.\.'/);
    const reduced = css.match(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.dots::after \{([^}]*)\}/,
    )![1];
    expect(reduced).toContain('animation: none');
    expect(reduced).toContain("content: '…'");
  });
});
