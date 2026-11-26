import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { toSummaries } from '../../src/main/summaries';
import { ReadState } from '../../src/main/state/readState';
import type { StoredSpec } from '../../src/shared/types';
import { makeTmpDir } from '../helpers/tmp';

function spec(id: string, updatedAt: string, contentHash: string): StoredSpec {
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
    updatedAt,
    contentHash,
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
  };
}

describe('toSummaries', () => {
  it('sets unread from ReadState and sorts newest first', async () => {
    const rs = await ReadState.load(path.join(await makeTmpDir(), 'read-state.json'));
    await rs.markSeen('b', 'hb');
    await rs.markSeen('c', 'old');
    const out = toSummaries(
      [
        spec('a', '2026-01-01T00:00:00.000Z', 'ha'),
        spec('b', '2026-03-01T00:00:00.000Z', 'hb'),
        spec('c', '2026-02-01T00:00:00.000Z', 'hc'),
      ],
      rs,
    );
    expect(out.map((s) => [s.id, s.unread])).toEqual([
      ['b', false],
      ['c', true],
      ['a', true],
    ]);
  });

  it('fills GitHub status and link from the sync info, or none and null without it', async () => {
    const rs = await ReadState.load(path.join(await makeTmpDir(), 'read-state.json'));
    const input = [spec('a', '2026-01-01T00:00:00.000Z', 'ha'), spec('b', '2026-03-01T00:00:00.000Z', 'hb')];
    expect(toSummaries(input, rs).map((s) => [s.id, s.syncStatus, s.githubUrl])).toEqual([
      ['b', 'none', null],
      ['a', 'none', null],
    ]);
    const out = toSummaries(input, rs, {
      statuses: new Map([['a', 'ok'], ['b', 'local']]),
      githubUrl: (m) => (m.id === 'a' ? 'https://github.com/me/lib/blob/main/x.md' : null),
    });
    expect(out.map((s) => [s.id, s.syncStatus, s.githubUrl])).toEqual([
      ['b', 'local', null],
      ['a', 'ok', 'https://github.com/me/lib/blob/main/x.md'],
    ]);
  });

  it('does not mutate its input', async () => {
    const rs = await ReadState.load(path.join(await makeTmpDir(), 'read-state.json'));
    const input = [spec('a', '2026-01-01T00:00:00.000Z', 'ha'), spec('b', '2026-03-01T00:00:00.000Z', 'hb')];
    toSummaries(input, rs);
    expect(input.map((s) => s.id)).toEqual(['a', 'b']);
    expect('unread' in input[0]).toBe(false);
  });
});
