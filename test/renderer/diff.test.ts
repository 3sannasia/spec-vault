import { describe, expect, it } from 'vitest';
import { diffLines } from '../../src/renderer/lib/diff';

describe('diffLines', () => {
  it('marks removed and added lines around the common ones', () => {
    expect(diffLines('a\nb\nc', 'a\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
  });

  it('returns only same lines for identical inputs', () => {
    const out = diffLines('x\ny\n\nz', 'x\ny\n\nz');
    expect(out).toHaveLength(4);
    expect(out.every((l) => l.kind === 'same')).toBe(true);
  });

  it('handles an empty side', () => {
    expect(diffLines('', 'a')).toEqual([
      { kind: 'del', text: '' },
      { kind: 'add', text: 'a' },
    ]);
  });
});
