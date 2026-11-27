// The specs' scenarios are the acceptance checklist: every one needs a test that names its ID,
// for example it('[LOCK-03] unlocking while disconnected …'). Scenarios marked "(checked by hand)"
// are checked by running the app before each pull request instead.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SPEC_DIR = join(ROOT, 'docs/superpowers/specs');
const LAYOUT_DIR = join(ROOT, 'test/layout');
const ID = /^- \*\*([A-Z]+-\d{2})\b/;

interface Scenario {
  id: string;
  byHand: boolean;
}

function specFiles(): string[] {
  return readdirSync(SPEC_DIR)
    .filter((name) => name.endsWith('-design.md'))
    .map((name) => join(SPEC_DIR, name));
}

function scenarios(): Scenario[] {
  return specFiles().flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line) => {
        const m = ID.exec(line);
        return m
          ? [{ id: m[1], byHand: line.includes('(checked by hand') }]
          : [];
      }),
  );
}

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return testFiles(p);
    return /\.test\.tsx?$/.test(e.name) && p !== __filename ? [p] : [];
  });
}

/** The layout checks under test/layout/. The directory may not exist yet. */
function layoutFiles(): string[] {
  if (!existsSync(LAYOUT_DIR)) return [];
  return readdirSync(LAYOUT_DIR)
    .filter((name) => name.endsWith('.layout.mjs'))
    .map((name) => join(LAYOUT_DIR, name));
}

/** Every [ID] named in a test or layout check, with the files that name it. */
function referenced(): Map<string, string[]> {
  const refs = new Map<string, string[]>();
  for (const file of [...testFiles(join(ROOT, 'test')), ...layoutFiles()]) {
    for (const m of readFileSync(file, 'utf8').matchAll(
      /\[([A-Z]+-\d{2})\]/g,
    )) {
      refs.set(m[1], [...(refs.get(m[1]) ?? []), file]);
    }
  }
  return refs;
}

describe('spec scenarios', () => {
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
