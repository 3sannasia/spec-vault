// The v2 spec's scenarios are the acceptance checklist: every one needs a test that names its ID,
// for example it('[LOCK-03] unlocking while disconnected …'). Scenarios marked "(checked by hand)"
// are checked by running the app before each pull request instead.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SPEC = join(ROOT, 'docs/superpowers/specs/2026-11-25-spec-vault-v2-design.md');
const ID = /^- \*\*([A-Z]+-\d{2})\b/;

interface Scenario {
  id: string;
  byHand: boolean;
}

function scenarios(): Scenario[] {
  return readFileSync(SPEC, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const m = ID.exec(line);
      return m ? [{ id: m[1], byHand: line.includes('(checked by hand)') }] : [];
    });
}

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return testFiles(p);
    return /\.test\.tsx?$/.test(e.name) && p !== __filename ? [p] : [];
  });
}

/** Every [ID] named in a test file, with the files that name it. */
function referenced(): Map<string, string[]> {
  const refs = new Map<string, string[]>();
  for (const file of testFiles(join(ROOT, 'test'))) {
    for (const m of readFileSync(file, 'utf8').matchAll(/\[([A-Z]+-\d{2})\]/g)) {
      refs.set(m[1], [...(refs.get(m[1]) ?? []), file]);
    }
  }
  return refs;
}

describe('v2 spec scenarios', () => {
  it('the spec lists scenarios, each ID once', () => {
    const ids = scenarios().map((s) => s.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('every scenario not checked by hand has a test that names its ID', () => {
    const refs = referenced();
    const missing = scenarios()
      .filter((s) => !s.byHand && !refs.has(s.id))
      .map((s) => s.id);
    expect(missing).toEqual([]);
  });

  it('tests name only scenario IDs that exist in the spec', () => {
    const known = new Set(scenarios().map((s) => s.id));
    const unknown = [...referenced().keys()].filter((id) => !known.has(id));
    expect(unknown).toEqual([]);
  });
});
