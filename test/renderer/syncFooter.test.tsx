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

  it('[SB-33] every state is centered text with no box', () => {
    const states: GithubState[] = [
      { kind: 'disconnected', deviceSignIn: false },
      { kind: 'idle', repo: 'me/lib', lastPushAt: null },
      { kind: 'pushing', repo: 'me/lib', lastPushAt: null },
      error('x', null),
      error('x', null, true),
      {
        kind: 'paused',
        repo: 'me/lib',
        reason: 'public',
        message: 'm',
        conflict: null,
        lastPushAt: null,
      },
    ];
    for (const st of states) {
      const { container, unmount } = renderFooter(st);
      expect(
        container.querySelector('.sync-footer')!.classList.contains('centered'),
      ).toBe(true);
      unmount();
    }
    const box = rule('.sync-footer');
    expect(box).toContain('border-top: 1px solid #ddd9cc');
    expect(box).not.toMatch(/background|border-radius/);
    expect(css).not.toMatch(/\.sync-footer\.tone-(ok|wait|error) \{/);
  });

  it('[SB-33] "Backed up to GitHub" is the normal text color with a green check', () => {
    const { container } = renderFooter({
      kind: 'idle',
      repo: 'me/lib',
      lastPushAt: null,
    });
    expect(container.querySelector('.sync-footer')!.className).not.toContain(
      'tone-error',
    );
    expect(rule('.sync-line.backed-up strong')).toContain('var(--text)');
    expect(rule('.tone-ok .sync-line svg')).toContain('#3f6b2a');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('[SB-33] failures are red text without a box, a mark or a colored fill, buttons below', () => {
    const { container } = renderFooter(error('Boom.', null, true));
    const footer = container.querySelector('.sync-footer')!;
    expect(footer.classList.contains('tone-error')).toBe(true);
    expect(footer.querySelector('svg')).toBeNull();
    expect(rule('.tone-error .sync-line')).toContain('#a2321a');
    const text = screen.getByText('Sign in to GitHub again');
    const btn = screen.getByRole('button', { name: 'Sign in again' });
    expect(
      text.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('[SB-33] a pause is red text with See details under it', () => {
    const { container } = renderFooter({
      kind: 'paused',
      repo: 'me/lib',
      reason: 'public',
      message: 'm',
      conflict: null,
      lastPushAt: null,
    });
    expect(
      container.querySelector('.sync-footer')!.classList.contains('tone-error'),
    ).toBe(true);
    expect(screen.getByText('Sync paused')).toBeTruthy();
    expect(screen.getByText('See details')).toBeTruthy();
  });

  it('[SB-33] "Not backed up yet" keeps the normal text color, with Connect GitHub', () => {
    const { container } = renderFooter({
      kind: 'disconnected',
      deviceSignIn: false,
    });
    expect(container.querySelector('.sync-footer')!.className).not.toMatch(
      /tone-(error|wait|ok)/,
    );
    expect(screen.getByText('Not backed up yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect GitHub' })).toBeTruthy();
  });

  it('[SB-33] the footer has a thin line above and Add folder is a dashed outline button', () => {
    const add = rule('.add-folder');
    expect(add).toContain('1px dashed #b5562f');
    expect(add).toContain('border-radius: 8px');
    expect(add).toContain('background: none');
    expect(add).toContain('font-size: 12px');
  });
});

describe('SyncFooter backing up', () => {
  const css = readFileSync('src/renderer/styles.css', 'utf8');

  it('[ANIM-02] centers "Backing up" with the dots hanging after it, read as "Backing up…"', () => {
    const { container } = renderFooter({
      kind: 'pushing',
      repo: 'me/lib',
      lastPushAt: null,
    });
    const hang = container.querySelector('.sync-footer .hang')!;
    const dots = hang.querySelector('.dots')!;
    expect(dots.getAttribute('aria-hidden')).toBe('true');
    expect(dots.textContent).toBe('');
    expect(hang.firstChild!.textContent).toBe('Backing up');
    expect(container.querySelector('.sync-footer')!.textContent).toBe(
      'Backing up…',
    );
    expect(screen.getByText('…').className).toContain('sr-only');
    expect(css).toMatch(/\.dots \{[^}]*position: absolute;[^}]*left: 100%/);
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
