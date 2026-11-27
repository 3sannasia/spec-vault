import { describe, expect, it } from 'vitest';
import { relativeTime } from '../../src/renderer/lib/relativeTime';

const now = new Date(2026, 10, 24, 15, 0);
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe('relativeTime', () => {
  it('says Just now under a minute', () => {
    expect(relativeTime(ago(30_000), now)).toBe('Just now');
  });

  it('counts minutes under an hour', () => {
    expect(relativeTime(ago(60_000), now)).toBe('1 minute ago');
    expect(relativeTime(ago(5 * 60_000), now)).toBe('5 minutes ago');
  });

  it('counts hours on the same calendar day', () => {
    expect(relativeTime(ago(60 * 60_000), now)).toBe('1 hour ago');
    expect(relativeTime(ago(2 * 60 * 60_000), now)).toBe('2 hours ago');
  });

  it('says Yesterday for the previous calendar day', () => {
    expect(relativeTime(new Date(2026, 10, 23, 23, 0).toISOString(), now)).toBe(
      'Yesterday',
    );
  });

  it('shows month and day in the same year', () => {
    expect(relativeTime(new Date(2026, 10, 3).toISOString(), now)).toBe(
      'Nov 3',
    );
  });

  it('adds the year for other years', () => {
    expect(relativeTime(new Date(2025, 10, 3).toISOString(), now)).toBe(
      'Nov 3, 2025',
    );
  });
});
