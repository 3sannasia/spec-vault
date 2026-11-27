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

  it('keeps a shared prefix and suffix as same lines', () => {
    const head = Array.from({ length: 50 }, (_, i) => `h${i}`);
    const tail = Array.from({ length: 50 }, (_, i) => `t${i}`);
    const out = diffLines(
      [...head, 'old', ...tail].join('\n'),
      [...head, 'new', ...tail].join('\n'),
    );
    expect(out).toHaveLength(102);
    expect(out.slice(0, 50).every((l) => l.kind === 'same')).toBe(true);
    expect(out.slice(50, 52)).toEqual([
      { kind: 'del', text: 'old' },
      { kind: 'add', text: 'new' },
    ]);
    expect(out.slice(52).every((l) => l.kind === 'same')).toBe(true);
  });

  it('falls back to delete-then-add for a huge changed middle', () => {
    // 10000 x 10000 changed lines would need a 100M-cell (400 MB) table.
    const n = 10000;
    const a = ['top', ...Array.from({ length: n }, (_, i) => `a${i}`), 'end'];
    const b = ['top', ...Array.from({ length: n }, (_, i) => `b${i}`), 'end'];
    const t0 = Date.now();
    const out = diffLines(a.join('\n'), b.join('\n'));
    expect(Date.now() - t0).toBeLessThan(300);
    expect(out).toHaveLength(2 * n + 2);
    expect(out[0]).toEqual({ kind: 'same', text: 'top' });
    expect(out.slice(1, n + 1).every((l) => l.kind === 'del')).toBe(true);
    expect(out.slice(n + 1, 2 * n + 1).every((l) => l.kind === 'add')).toBe(
      true,
    );
    expect(out[2 * n + 1]).toEqual({ kind: 'same', text: 'end' });
  });
});
