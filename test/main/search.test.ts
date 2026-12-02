import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (...a: unknown[]) => unknown>();
vi.mock('electron', () => ({
  app: {
    getVersion: () => '0',
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: () => undefined,
  },
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
  clipboard: { writeText: () => undefined },
  dialog: {},
  Menu: { getApplicationMenu: () => null, buildFromTemplate: () => ({}) },
  shell: { openExternal: async () => undefined },
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) =>
      handlers.set(ch, fn),
  },
}));
import { registerIpc } from '../../src/main/ipc';
import { searchSpecs } from '../../src/main/search';
import { userRoot } from '../../src/main/sources/toolPaths';
import { toSummaries } from '../../src/main/summaries';
import { Vault } from '../../src/main/vault/vault';
import type {
  FoundSpec,
  SpecSummary,
  StoredSpec,
} from '../../src/shared/types';
import { makeTmpDir } from '../helpers/tmp';

function summary(id: string, over: Partial<SpecSummary> = {}): SpecSummary {
  return {
    id,
    name: id,
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `/fake/${id}.md`,
    resolvedPath: `/fake/${id}.md`,
    rootPath: '/fake',
    sourceRemoved: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    contentHash: 'h',
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
    scope: 'project',
    syncStatus: 'none',
    deleted: null,
    onGithub: false,
    githubUrl: null,
    ...over,
  };
}
const item = (
  s: SpecSummary,
  content = '',
  files: Record<string, string> = {},
) => ({ summary: s, content, files });

describe('searchSpecs', () => {
  it('[SRCH-02] matches name, tool, type, tags and latest text ignoring case', () => {
    const items = [
      item(summary('alpha-review')),
      item(summary('b1', { tool: 'Codex' })),
      item(summary('c1', { type: 'subagent' })),
      item(summary('d1', { alsoUsedBy: ['Cursor'] })),
      item(summary('e1'), 'Run the Linter first'),
      item(summary('f1')),
    ];
    const ids = (q: string) => searchSpecs(items, q).map((h) => h.id);
    expect(ids('ALPHA')).toEqual(['alpha-review']);
    expect(ids('codex')).toEqual(['b1']);
    expect(ids('subagents')).toEqual(['c1']);
    expect(ids('also used by cursor')).toEqual(['d1']);
    expect(ids('linter')).toEqual(['e1']);
    expect(ids('nothing here')).toEqual([]);
  });

  it('[SRCH-03] returns the first matching line with its number and match bounds', () => {
    const [hit] = searchSpecs(
      [item(summary('a'), 'one\ntwo needle here\nneedle again')],
      'NEEDLE',
    );
    expect(hit.line).toEqual({
      file: null,
      number: 2,
      text: 'two needle here',
      start: 4,
      end: 10,
    });
  });

  it('[SRCH-03] shortens a long line to about 80 characters around the match', () => {
    const long = `${'x'.repeat(100)} needle ${'y'.repeat(100)}`;
    const [hit] = searchSpecs([item(summary('a'), long)], 'needle');
    const l = hit.line!;
    expect(l.text.length).toBeLessThanOrEqual(84);
    expect(l.text.startsWith('…')).toBe(true);
    expect(l.text.endsWith('…')).toBe(true);
    expect(l.text.slice(l.start, l.end)).toBe('needle');
  });

  it('[SRCH-03] a match in a skill file names the file', () => {
    const [hit] = searchSpecs(
      [
        item(summary('a'), 'nothing', {
          'z.md': 'zzz needle',
          'b/notes.md': 'first\nneedle',
        }),
      ],
      'needle',
    );
    expect(hit.line).toMatchObject({ file: 'b/notes.md', number: 2 });
  });

  it('[SRCH-03] a name-only match has no line', () => {
    const hits = searchSpecs([item(summary('needle-spec'), 'body')], 'needle');
    expect(hits).toEqual([{ id: 'needle-spec', line: null }]);
  });

  it('[SRCH-04] "locked" and "deleted" find tagged specs', () => {
    const items = [
      item(summary('a', { syncStatus: 'local' })),
      item(summary('b', { deleted: 'file' })),
      item(summary('c', { deleted: 'project' })),
      item(summary('d')),
    ];
    expect(searchSpecs(items, 'locked').map((h) => h.id)).toEqual(['a']);
    expect(searchSpecs(items, 'deleted').map((h) => h.id)).toEqual(['b', 'c']);
  });

  it('spaces only returns everything', () => {
    const items = [item(summary('a'), 'x'), item(summary('b'))];
    expect(searchSpecs(items, '   ')).toEqual([
      { id: 'a', line: null },
      { id: 'b', line: null },
    ]);
  });

  it('regex characters match as plain text', () => {
    const items = [
      item(summary('a'), 'call .*( now'),
      item(summary('b'), 'abc'),
    ];
    expect(searchSpecs(items, '.*(').map((h) => h.id)).toEqual(['a']);
    expect(searchSpecs(items, '[')).toEqual([]);
  });
});

describe('toSummaries deleted and onGithub', () => {
  const stored = (id: string, over: Partial<StoredSpec> = {}): StoredSpec => {
    const { scope, syncStatus, deleted, onGithub, githubUrl, ...rest } =
      summary(id);
    void [scope, syncStatus, deleted, onGithub, githubUrl];
    return { ...rest, ...over };
  };
  it('marks file and project deletions and what is on GitHub', () => {
    const out = toSummaries(
      [
        stored('live'),
        stored('file', { sourceRemoved: true, rootPath: userRoot().path }),
        stored('proj', { sourceRemoved: true, rootPath: '/gone' }),
        stored('kept', { sourceRemoved: true, rootPath: '/added' }),
      ],
      {
        statuses: new Map(),
        githubUrl: () => null,
        onGithub: (id) => id === 'live',
      },
      ['/added'],
      {},
    );
    const by = Object.fromEntries(out.map((s) => [s.id, s]));
    expect(by.live).toMatchObject({ deleted: null, onGithub: true });
    expect(by.proj.deleted).toBe('project');
    expect(by.kept.deleted).toBe('file');
    expect(by.file.deleted).toBe('file');
  });
});

describe('searchSpecs IPC', () => {
  const found = (): FoundSpec => ({
    id: '0123456789abcdef',
    sourcePath: '/x/SKILL.md',
    resolvedPath: '/x/SKILL.md',
    rootPath: '/x',
    tool: 'Claude Code',
    type: 'workflow',
    format: 'markdown',
    name: 'spec',
    hooksOnly: false,
    alsoUsedBy: [],
    libraryRel: 'skills/x/SKILL.md',
    skill: true,
  });

  it("[SRCH-02] an earlier version's text does not match", async () => {
    const vault = await Vault.open(path.join(await makeTmpDir(), 'vault'));
    await vault.save({
      spec: found(),
      content: 'old banana',
      at: new Date(1e12),
    });
    await vault.save({
      spec: found(),
      content: 'new cherry',
      at: new Date(1e12 + 1000),
    });
    handlers.clear();
    registerIpc({
      vault,
      engine: null,
      settings: { lockedSpecs: [], addedFolders: [] } as never,
      githubSync: null,
      ready: Promise.resolve({ vaultError: null }),
    });
    const call = (q: string) =>
      handlers.get('spec-vault:searchSpecs')!({}, q) as Promise<
        { id: string; line: { number: number } | null }[]
      >;
    expect(await call('banana')).toEqual([]);
    expect((await call('cherry')).map((h) => h.line?.number)).toEqual([1]);
    // a newer version shows up even though results are cached by head
    await vault.save({
      spec: found(),
      content: 'newest banana',
      at: new Date(1e12 + 2000),
    });
    expect((await call('banana')).length).toBe(1);
  });
});
