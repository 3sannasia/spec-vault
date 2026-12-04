// `npm run start:demo` must point the app at sample specs only, never at the real home.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareDemo } from '../../scripts/start-demo.mjs';
import { makeTmpDir } from '../helpers/tmp';

describe('start:demo', () => {
  it('copies the sample home into a fresh folder and points every path there', async () => {
    const dir = await makeTmpDir();
    const env = prepareDemo(dir);
    expect(env.SPEC_VAULT_HOME).toBe(join(dir, 'home'));
    expect(env.SPEC_VAULT_DIR).toBe(join(dir, 'vault'));
    expect(env.SPEC_VAULT_USER_DATA).toBe(join(dir, 'data'));
    expect(existsSync(join(dir, 'home/.claude/CLAUDE.md'))).toBe(true);
    expect(
      existsSync(join(dir, 'home/.claude/skills/release-notes/SKILL.md')),
    ).toBe(true);
    const settings = JSON.parse(
      readFileSync(join(dir, 'data/settings.json'), 'utf8'),
    );
    expect(settings.addedFolders).toEqual([
      join(dir, 'home/projects/docs-site'),
    ]);
  });

  it('the demo has a grok-routines folder that is not added yet', async () => {
    const dir = await makeTmpDir();
    prepareDemo(dir);
    const routines = join(dir, 'home/projects/grok-routines');
    for (const f of [
      'README.md',
      'daily/news-digest.md',
      'daily/market-open.md',
      'weekly/recap.md',
    ])
      expect(existsSync(join(routines, f))).toBe(true);
    const settings = JSON.parse(
      readFileSync(join(dir, 'data/settings.json'), 'utf8'),
    );
    expect(settings.addedFolders).not.toContain(routines);
  });
});
