// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../../src/renderer/components/Home';
import type { SearchHit, SpecSummary } from '../../src/shared/types';

function spec(id: string, name: string, updatedAt: string): SpecSummary {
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
  spec('b', 'Newest', '2026-11-20T10:00:00.000Z'),
  spec('c', 'Middle', '2026-11-10T10:00:00.000Z'),
];

afterEach(cleanup);

const markdownSpec = (): SpecSummary => ({
  ...spec('m', 'daily/news-digest', '2026-11-21T10:00:00.000Z'),
  tool: 'Markdown',
  type: 'instruction',
  scope: 'project',
  rootPath: '/work/grok-routines',
});

/** Main-process search is mocked: a fake that matches names, with optional matching lines. */
function mockSearch(lines: Record<string, SearchHit['line']> = {}) {
  const searchSpecs = vi.fn(async (q: string): Promise<SearchHit[]> => {
    const all = [...specs, lockedSpec, deletedSpec];
    return all
      .filter((s) => s.name.toLowerCase().includes(q.toLowerCase()))
      .map((s) => ({ id: s.id, line: lines[s.id] ?? null }));
  });
  window.specVault = { searchSpecs } as never;
  return searchSpecs;
}

const lockedSpec = {
  ...spec('l', 'Secret', '2026-11-05T10:00:00.000Z'),
  syncStatus: 'local' as const,
};

const deletedSpec = {
  ...spec('d', 'Gone', '2026-11-04T10:00:00.000Z'),
  sourceRemoved: true,
  deleted: 'file' as const,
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

const names = () =>
  screen
    .getAllByRole('listitem')
    .map((r) => r.querySelector('.row-name')?.textContent);

describe('Home', () => {
  it('[SRCH-01] the heading is Recent for a blank query and Results for it otherwise', async () => {
    const searchSpecs = mockSearch();
    const view = render(<Home query="" specs={specs} onOpen={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Recent' })).toBeTruthy();
    expect(searchSpecs).not.toHaveBeenCalled();
    view.rerender(<Home query="mid" specs={specs} onOpen={() => {}} />);
    expect(
      screen.getByRole('heading', { name: 'Results for \u201Cmid\u201D' }),
    ).toBeTruthy();
    await waitFor(() => expect(names()).toEqual(['Middle']));
    expect(searchSpecs).toHaveBeenCalledWith('mid');
    view.rerender(<Home query="" specs={specs} onOpen={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Recent' })).toBeTruthy();
    expect(names()).toEqual(['Newest', 'Middle', 'Oldest']);
    view.rerender(<Home query="   " specs={specs} onOpen={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Recent' })).toBeTruthy();
    expect(searchSpecs).toHaveBeenCalledTimes(1);
  });

  it('[SRCH-01] typing is debounced by 100 ms and only the last query is searched', async () => {
    vi.useFakeTimers();
    const searchSpecs = mockSearch();
    const view = render(<Home query="m" specs={specs} onOpen={() => {}} />);
    view.rerender(<Home query="mi" specs={specs} onOpen={() => {}} />);
    await vi.advanceTimersByTimeAsync(99);
    expect(searchSpecs).not.toHaveBeenCalled();
    view.rerender(<Home query="mid" specs={specs} onOpen={() => {}} />);
    await vi.advanceTimersByTimeAsync(100);
    expect(searchSpecs).toHaveBeenCalledTimes(1);
    expect(searchSpecs).toHaveBeenCalledWith('mid');
    vi.useRealTimers();
  });

  it('[SRCH-03] a hit shows the line number and the match highlighted, with the file name first', async () => {
    mockSearch({
      b: {
        file: null,
        number: 12,
        text: 'use the Reviewer here',
        start: 8,
        end: 16,
      },
      c: {
        file: 'notes/extra.md',
        number: 3,
        text: 'a middle line',
        start: 2,
        end: 8,
      },
    });
    render(<Home query="e" specs={specs} onOpen={() => {}} />);
    await waitFor(() => expect(names()).toContain('Newest'));
    const rows = screen.getAllByRole('listitem');
    const rowOf = (n: string) =>
      rows.find((r) => r.querySelector('.row-name')?.textContent === n)!;
    const first = rowOf('Newest').querySelector('.row-hit') as HTMLElement;
    expect(first.querySelector('mark')?.textContent).toBe('Reviewer');
    expect(first.textContent).toBe('12 use the Reviewer here');
    expect(first.textContent).not.toContain('.md');
    const second = rowOf('Middle').querySelector('.row-hit') as HTMLElement;
    expect(second.textContent).toBe('notes/extra.md 3 a middle line');
    expect(second.querySelector('mark')?.textContent).toBe('middle');
  });

  it('[SRCH-03] a name-only match shows no line', async () => {
    mockSearch();
    render(<Home query="mid" specs={specs} onOpen={() => {}} />);
    await waitFor(() => expect(names()).toEqual(['Middle']));
    expect(document.querySelector('.row-hit')).toBeNull();
  });

  it('[SRCH-04] locked and deleted specs show their tags and deleted rows have no status icon', async () => {
    mockSearch();
    render(
      <Home
        query="e"
        specs={[...specs, lockedSpec, deletedSpec]}
        onOpen={() => {}}
      />,
    );
    await waitFor(() => expect(names()).toContain('Secret'));
    const rows = screen.getAllByRole('listitem');
    const row = (n: string) =>
      rows.find((r) => r.querySelector('.row-name')?.textContent === n)!;
    expect(row('Secret').textContent).toContain('Locked');
    expect(row('Secret').textContent).not.toContain('Local only');
    expect(row('Gone').textContent).toContain('Deleted');
    expect(row('Gone').querySelector('.status-switch')).toBeNull();
    expect(row('Secret').querySelector('.status-switch')).not.toBeNull();
  });

  it('[SRCH-05] says when nothing matches the search', async () => {
    mockSearch();
    render(<Home query="zzz" specs={specs} onOpen={() => {}} />);
    await waitFor(() =>
      expect(screen.getByText('No specs match \u201Czzz\u201D.')).toBeTruthy(),
    );
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('lists rows newest first', () => {
    render(<Home query="" specs={specs} onOpen={() => {}} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.row-name')?.textContent)).toEqual([
      'Newest',
      'Middle',
      'Oldest',
    ]);
  });

  it('[SB-30] the search page never shows names in bold or says a spec changed', () => {
    render(<Home specs={specs} query="" onOpen={() => {}} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText(/changed since you last opened it/)).toBeNull();
    expect(screen.getByText('Newest').style.fontWeight).toBe('');
    expect(screen.getByText('Middle').style.fontWeight).toBe('');
  });

  it('calls onOpen with the row id when clicked', () => {
    const onOpen = vi.fn();
    render(<Home query="" specs={specs} onOpen={onOpen} />);
    fireEvent.click(screen.getByText('Middle'));
    expect(onOpen).toHaveBeenCalledWith('c');
  });

  it('shows the empty state', () => {
    render(<Home query="" specs={[]} onOpen={() => {}} />);
    expect(screen.getByText(/^No specs found yet\./)).toBeTruthy();
  });

  it('[SB-23][LOCK-02] home status switch locks a spec without opening it', async () => {
    const setLocked = vi.fn(async () => undefined);
    window.specVault = { setLocked, ...github } as never;
    const onOpen = vi.fn();
    const ok = {
      ...spec('o', 'Pushed', '2026-11-05T10:00:00.000Z'),
      syncStatus: 'ok' as const,
    };
    render(<Home query="" specs={[ok]} onOpen={onOpen} />);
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
    render(<Home query="" specs={[lockedSpec]} onOpen={() => {}} />);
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
    render(<Home query="" specs={[s]} onOpen={() => {}} />);
    expect(screen.getByText('Also used by Cursor')).toBeTruthy();
    expect(screen.getByText('Also used by Codex')).toBeTruthy();
  });

  it('[PICK-15] home shows Markdown with the document icon and the path without extension', () => {
    render(<Home query="" specs={[markdownSpec()]} onOpen={() => {}} />);
    const row = screen.getByRole('button', { name: /daily\/news-digest/ });
    expect(row.querySelector('.row-name')?.textContent).toBe(
      'daily/news-digest',
    );
    const meta = row.querySelector('.row-meta');
    expect(meta?.textContent).toBe('Markdown · grok-routines');
    expect(meta?.querySelector('svg.md-icon')).not.toBeNull();
  });
});
