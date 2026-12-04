import { describe, expect, it } from 'vitest';
import { groupByDay } from '../../src/renderer/lib/groupByDay';
import type { VersionInfo } from '../../src/shared/types';

const v = (oid: string, at: Date): VersionInfo => ({
  oid,
  label: `Updated ${oid}`,
  at: at.toISOString(),
  pushed: false,
});

describe('groupByDay', () => {
  const now = new Date(2026, 10, 24, 15, 0);

  it('groups versions into Today, Yesterday and month-day labels, newest first', () => {
    const versions = [
      v('old', new Date(2026, 10, 3, 9, 0)),
      v('today2', new Date(2026, 10, 24, 14, 0)),
      v('yest', new Date(2026, 10, 23, 22, 30)),
      v('today1', new Date(2026, 10, 24, 8, 0)),
    ];
    const groups = groupByDay(versions, now);
    expect(groups.map((g) => g.day)).toEqual(['Today', 'Yesterday', 'Nov 3']);
    expect(groups[0].versions.map((x) => x.oid)).toEqual(['today2', 'today1']);
    expect(groups[1].versions.map((x) => x.oid)).toEqual(['yest']);
    expect(groups[2].versions.map((x) => x.oid)).toEqual(['old']);
  });

  it('adds the year for a different year', () => {
    const groups = groupByDay([v('a', new Date(2025, 0, 5, 12, 0))], now);
    expect(groups[0].day).toBe('Jan 5, 2025');
  });

  it('returns no groups for no versions', () => {
    expect(groupByDay([], now)).toEqual([]);
  });
});
