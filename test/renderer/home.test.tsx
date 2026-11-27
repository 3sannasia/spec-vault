// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../../src/renderer/components/Home';
import type { SpecSummary } from '../../src/shared/types';

function spec(
  id: string,
  name: string,
  updatedAt: string,
  unread = false,
): SpecSummary {
  return {
    id,
    name,
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `/fake/${id}.md`,
    resolvedPath: `/fake/${id}.md`,
    rootPath: '/fake',
    sourceRemoved: false,
    updatedAt,
    contentHash: `h-${id}`,
    deleted: null,
    ...({ unread } as object),
    scope: 'user',
    syncStatus: 'none',
    onGithub: false,
    githubUrl: null,
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
  };
}

const specs = [
  spec('a', 'Oldest', '2026-11-01T10:00:00.000Z'),
  spec('b', 'Newest', '2026-11-20T10:00:00.000Z', true),
  spec('c', 'Middle', '2026-11-10T10:00:00.000Z'),
];

afterEach(cleanup);

const lockedSpec = {
  ...spec('l', 'Secret', '2026-11-05T10:00:00.000Z'),
  syncStatus: 'local' as const,
};

/** The lock confirmation reads the GitHub state; connected keeps its usual wording. */
const github = {
  getGithubState: async () => ({
    kind: 'idle',
    repo: 'me/r',
    lastPushAt: null,
  }),
  onGithubState: () => () => {},
};

describe('Home', () => {
  it('lists rows newest first', () => {
    render(<Home specs={specs} onOpen={() => {}} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.row-name')?.textContent)).toEqual([
      'Newest',
      'Middle',
      'Oldest',
    ]);
  });

  it('[SB-13] shows the unread spec name in bold with hidden text and no dot', () => {
    render(<Home specs={specs} onOpen={() => {}} />);
    expect(screen.queryByRole('img')).toBeNull();
    const hidden = screen.getAllByText(/changed since you last opened it/);
    expect(hidden).toHaveLength(1);
    expect(hidden[0].closest('li')?.textContent).toContain('Newest');
    expect(screen.getByText('Newest').style.fontWeight).toBe('700');
    expect(screen.getByText('Middle').style.fontWeight).toBe('');
  });

  it('calls onOpen with the row id when clicked', () => {
    const onOpen = vi.fn();
    render(<Home specs={specs} onOpen={onOpen} />);
    fireEvent.click(screen.getByText('Middle'));
    expect(onOpen).toHaveBeenCalledWith('c');
  });

  it('filters rows by name as you type, ignoring case', () => {
    render(<Home specs={specs} onOpen={() => {}} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search specs' }), {
      target: { value: 'mid' },
    });
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.row-name')?.textContent)).toEqual([
      'Middle',
    ]);
  });

  it('matches the tool and type label too', () => {
    const mixed = [
      {
        ...spec('x', 'Alpha', '2026-11-02T10:00:00.000Z'),
        tool: 'Cursor' as const,
      },
      {
        ...spec('y', 'Beta', '2026-11-03T10:00:00.000Z'),
        type: 'instruction' as const,
      },
    ];
    render(<Home specs={mixed} onOpen={() => {}} />);
    const box = screen.getByRole('searchbox', { name: 'Search specs' });
    fireEvent.change(box, { target: { value: 'cursor' } });
    expect(
      screen
        .getAllByRole('listitem')
        .map((r) => r.querySelector('.row-name')?.textContent),
    ).toEqual(['Alpha']);
    fireEvent.change(box, { target: { value: 'instruction' } });
    expect(
      screen
        .getAllByRole('listitem')
        .map((r) => r.querySelector('.row-name')?.textContent),
    ).toEqual(['Beta']);
  });

  it('says when nothing matches the search', () => {
    render(<Home specs={specs} onOpen={() => {}} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search specs' }), {
      target: { value: 'zzz' },
    });
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByText('No specs match "zzz".')).toBeTruthy();
  });

  it('shows every row again when the search is cleared', () => {
    render(<Home specs={specs} onOpen={() => {}} />);
    const box = screen.getByRole('searchbox', { name: 'Search specs' });
    fireEvent.change(box, { target: { value: 'mid' } });
    fireEvent.change(box, { target: { value: '  ' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows the empty state', () => {
    render(<Home specs={[]} onOpen={() => {}} />);
    expect(screen.getByText(/^No specs found yet\./)).toBeTruthy();
  });

  it('[LOCK-09] searching "local" finds locked specs', () => {
    render(<Home specs={[...specs, lockedSpec]} onOpen={() => {}} />);
    const box = screen.getByRole('searchbox', { name: 'Search specs' });
    fireEvent.change(box, { target: { value: 'local' } });
    expect(
      screen
        .getAllByRole('listitem')
        .map((r) => r.querySelector('.row-name')?.textContent),
    ).toEqual(['Secret']);
    fireEvent.change(box, { target: { value: 'local only' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Local only')).toBeTruthy();
  });

  it('[SB-23][LOCK-02] home status switch locks a spec without opening it', async () => {
    const setLocked = vi.fn(async () => undefined);
    window.specVault = { setLocked, ...github } as never;
    const onOpen = vi.fn();
    const ok = {
      ...spec('o', 'Pushed', '2026-11-05T10:00:00.000Z'),
      syncStatus: 'ok' as const,
    };
    render(<Home specs={[ok]} onOpen={onOpen} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Click to lock it to this Mac/ }),
    );
    expect(setLocked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(setLocked).toHaveBeenCalledWith('o', true);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('[SB-23] home status switch unlocks a locked spec and survives a rejection', async () => {
    const setLocked = vi.fn(async () => {
      throw new Error('nope');
    });
    window.specVault = { setLocked, ...github } as never;
    render(<Home specs={[lockedSpec]} onOpen={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Click to push it/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Back up' }));
    expect(setLocked).toHaveBeenCalledWith('l', false);
    await Promise.resolve();
  });

  it('also-used-by tag shows', () => {
    const s = {
      ...spec('s', 'Shared', '2026-11-05T10:00:00.000Z'),
      alsoUsedBy: ['Cursor' as const, 'Codex' as const],
    };
    render(<Home specs={[s]} onOpen={() => {}} />);
    expect(screen.getByText('Also used by Cursor')).toBeTruthy();
    expect(screen.getByText('Also used by Codex')).toBeTruthy();
  });
});
