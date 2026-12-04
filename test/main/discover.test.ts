import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeTmpDir, writeAt } from '../helpers/tmp';
import { discover, matchSpec } from '../../src/main/sources/discover';
import { isRelevantPath, ruleFor } from '../../src/main/sources/toolPaths';
import { extract } from '../../src/main/sources/extract';
import type { Root } from '../../src/shared/types';

const userRoot = (p: string): Root => ({
  path: p,
  scope: 'user',
  userAdded: false,
});

const USER_FILES = [
  '.claude/skills/review-pr/SKILL.md',
  '.claude/commands/ship.md',
  '.claude/agents/helper.md',
  '.claude/CLAUDE.md',
  '.claude/settings.json',
  '.cursor/skills/lint/SKILL.md',
  '.cursor/commands/fmt.md',
  '.cursor/agents/cur.md',
  '.cursor/rules/style.mdc',
  '.cursor/hooks.json',
  '.agents/skills/cdx/SKILL.md',
  '.codex/agents/dev.toml',
  '.codex/AGENTS.md',
  '.codex/hooks.json',
];

describe('discover', () => {
  it('finds one spec per rule', async () => {
    const home = await makeTmpDir();
    for (const f of USER_FILES) await writeAt(home, f, 'x');
    const { specs } = await discover([userRoot(home)]);
    expect(specs).toHaveLength(14);
    const by = (rel: string) =>
      specs.find((s) => s.sourcePath === path.join(home, rel))!;
    expect(by('.claude/commands/ship.md')).toMatchObject({
      tool: 'Claude Code',
      type: 'workflow',
      format: 'markdown',
      name: 'ship',
    });
    expect(by('.claude/settings.json')).toMatchObject({
      tool: 'Claude Code',
      type: 'hooks',
      format: 'json',
      hooksOnly: true,
      name: 'Hooks (~)',
    });
    expect(by('.cursor/rules/style.mdc')).toMatchObject({
      tool: 'Cursor',
      type: 'instruction',
      name: 'style',
    });
    expect(by('.codex/agents/dev.toml')).toMatchObject({
      tool: 'Codex',
      type: 'subagent',
      format: 'toml',
      name: 'dev',
    });
    expect(by('.codex/AGENTS.md')).toMatchObject({
      tool: 'Codex',
      type: 'instruction',
      name: 'AGENTS.md (~)',
    });
    expect(by('.claude/CLAUDE.md').name).toBe('CLAUDE.md (~)');
    expect(by('.agents/skills/cdx/SKILL.md').tool).toBe('Codex');
    expect(new Set(specs.map((s) => s.id)).size).toBe(14);
    expect(specs.every((s) => s.id.length === 16)).toBe(true);
  });

  it('names skills by folder', async () => {
    const home = await makeTmpDir();
    await writeAt(home, '.claude/skills/review-pr/SKILL.md', 'x');
    const { specs } = await discover([userRoot(home)]);
    expect(specs).toHaveLength(1);
    expect(specs[0].name).toBe('review-pr');
    expect(specs[0].type).toBe('workflow');
  });

  it('ignores unrelated files', async () => {
    const home = await makeTmpDir();
    await writeAt(home, '.claude/projects/x/y.jsonl', 'x');
    await writeAt(home, '.claude/skills/a/notes.md', 'x');
    await writeAt(home, '.cursor/rules/sub/deep.mdc', 'x');
    const { specs } = await discover([userRoot(home)]);
    expect(specs).toEqual([]);
  });

  it('isRelevantPath prunes big folders', async () => {
    const home = await makeTmpDir();
    const root = userRoot(home);
    expect(isRelevantPath(root, home + '/.claude/projects')).toBe(false);
    expect(isRelevantPath(root, home + '/.claude/projects/x/y.jsonl')).toBe(
      false,
    );
    expect(isRelevantPath(root, home + '/.claude/skills')).toBe(true);
    expect(isRelevantPath(root, home + '/.claude/skills/a')).toBe(true);
    expect(isRelevantPath(root, home + '/.claude/skills/a/SKILL.md')).toBe(
      true,
    );
    expect(isRelevantPath(root, home + '/.claude/skills/a/notes.md')).toBe(
      true,
    ); // supporting file of a skill
    expect(isRelevantPath(root, home)).toBe(true);
    expect(isRelevantPath(root, path.dirname(home))).toBe(false);
    // project-only rule does not count for a user root
    expect(isRelevantPath(root, home + '/CLAUDE.md')).toBe(false);
    expect(
      isRelevantPath({ ...root, scope: 'project' }, home + '/CLAUDE.md'),
    ).toBe(true);
    // user-only rule does not count for a project root
    expect(
      isRelevantPath({ ...root, scope: 'project' }, home + '/.codex/AGENTS.md'),
    ).toBe(false);
    expect(isRelevantPath(root, home + '/.codex/AGENTS.md')).toBe(true);
  });

  it('tracks a symlinked file once', async () => {
    const home = await makeTmpDir();
    await writeAt(home, '.claude/skills/s/SKILL.md', 'x');
    await fs.mkdir(path.join(home, '.cursor/skills'), { recursive: true });
    await fs.symlink(
      path.join(home, '.claude/skills/s'),
      path.join(home, '.cursor/skills/s'),
    );
    const { specs } = await discover([userRoot(home)]);
    expect(specs).toHaveLength(1);
    expect(specs[0].tool).toBe('Claude Code');
    expect(specs[0].resolvedPath).toBe(
      await fs.realpath(path.join(home, '.claude/skills/s/SKILL.md')),
    );
  });

  it('survives a symlink loop', async () => {
    const home = await makeTmpDir();
    await writeAt(home, '.claude/skills/a/SKILL.md', 'x');
    await writeAt(home, '.claude/commands/c.md', 'x');
    await fs.symlink(
      path.join(home, '.claude/skills'),
      path.join(home, '.claude/skills/loop'),
    );
    const t0 = Date.now();
    const { specs } = await discover([userRoot(home)]);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(specs.map((s) => s.name).sort()).toEqual(['a', 'c']);
  });

  it('reports unreachable added folders', async () => {
    const home = await makeTmpDir();
    await writeAt(home, '.claude/commands/c.md', 'x');
    const missing = path.join(home, 'gone');
    const { specs, unreachable } = await discover([
      userRoot(home),
      { path: missing, scope: 'project', userAdded: true },
    ]);
    expect(unreachable).toEqual([missing]);
    expect(specs).toHaveLength(1);
  });

  it('project scope', async () => {
    const base = await makeTmpDir();
    const proj = path.join(base, 'myproj');
    await writeAt(proj, 'CLAUDE.md', 'x');
    await writeAt(proj, 'AGENTS.md', 'x');
    const { specs } = await discover([
      { path: proj, scope: 'project', userAdded: true },
    ]);
    expect(specs.map((s) => s.name).sort()).toEqual([
      'AGENTS.md (myproj)',
      'CLAUDE.md (myproj)',
    ]);
  });
});

describe('discover Devin and shared files', () => {
  it('marks Codex skills as also used by Devin', async () => {
    const home = await makeTmpDir();
    await writeAt(home, '.config/devin/skills/a/SKILL.md', 'x');
    await writeAt(home, '.agents/skills/b/SKILL.md', 'x');
    const { specs } = await discover([userRoot(home)]);
    expect(specs).toHaveLength(2);
    const a = specs.find((s) => s.name === 'a')!;
    const b = specs.find((s) => s.name === 'b')!;
    expect(a).toMatchObject({
      tool: 'Devin',
      alsoUsedBy: [],
      libraryRel: 'skills/a/SKILL.md',
    });
    expect(b).toMatchObject({
      tool: 'Codex',
      alsoUsedBy: ['Devin'],
      libraryRel: 'skills/b/SKILL.md',
    });
  });
});

describe('library path collisions', () => {
  const projectRoot = (p: string): Root => ({
    path: p,
    scope: 'project',
    userAdded: true,
  });

  it('keeps only the earlier rule when two files share a library path', async () => {
    const dir = await makeTmpDir();
    await writeAt(dir, '.devin/global_rules.md', 'a');
    await writeAt(dir, '.windsurf/global_rules.md', 'b');
    const { specs } = await discover([projectRoot(dir)]);
    expect(specs).toHaveLength(1);
    expect(specs[0].sourcePath).toBe(path.join(dir, '.devin/global_rules.md'));
  });

  it('matchSpec returns null for the losing file only while the winner exists', async () => {
    const dir = await makeTmpDir();
    const lose = await writeAt(dir, '.windsurf/global_rules.md', 'b');
    const win = await writeAt(dir, '.devin/global_rules.md', 'a');
    const roots = [projectRoot(dir)];
    expect(await matchSpec(roots, lose)).toBeNull();
    expect(await matchSpec(roots, win)).not.toBeNull();
    await fs.rm(win);
    expect(await matchSpec(roots, lose)).toMatchObject({
      libraryRel: 'global_rules.md',
    });
  });

  it('stores .devin/hooks.v1.json and .devin/config.json as two specs', async () => {
    const dir = await makeTmpDir();
    await writeAt(dir, '.devin/hooks.v1.json', '{}');
    await writeAt(dir, '.devin/config.json', '{"hooks":{}}');
    const { specs } = await discover([projectRoot(dir)]);
    expect(specs.map((s) => s.libraryRel).sort()).toEqual([
      'config-hooks.json',
      'hooks.json',
    ]);
  });

  it.each([
    [
      'skills/x/SKILL.md',
      '.devin/skills/x/SKILL.md',
      '.windsurf/skills/x/SKILL.md',
    ],
    ['workflows/w.md', '.devin/workflows/w.md', '.windsurf/workflows/w.md'],
  ])('%s: .devin wins over .windsurf', async (lib, winRel, loseRel) => {
    const dir = await makeTmpDir();
    const lose = await writeAt(dir, loseRel, 'b');
    const win = await writeAt(dir, winRel, 'a');
    const roots = [projectRoot(dir)];
    const { specs } = await discover(roots);
    expect(specs.map((s) => s.sourcePath)).toEqual([win]);
    expect(specs[0].libraryRel).toBe(lib);
    expect(await matchSpec(roots, lose)).toBeNull();
    expect(await matchSpec(roots, win)).not.toBeNull();
  });

  it('matchSpec tries later roots when the file loses in an earlier one, like discover', async () => {
    const dir = await makeTmpDir();
    const inner = path.join(dir, '.claude');
    // In root `inner`, CLAUDE.md loses to .claude/CLAUDE.md; in root `dir` the same file wins.
    await writeAt(inner, '.claude/CLAUDE.md', 'a');
    const file = await writeAt(inner, 'CLAUDE.md', 'b');
    const roots = [projectRoot(inner), projectRoot(dir)];
    const { specs } = await discover(roots);
    const fromDiscover = specs.find((s) => s.sourcePath === file)!;
    expect(fromDiscover.rootPath).toBe(dir);
    const matched = await matchSpec(roots, file);
    expect(matched).not.toBeNull();
    expect(matched!.rootPath).toBe(dir);
    expect(matched!.id).toBe(fromDiscover.id);
  });
});

describe('Devin discovery scenarios', () => {
  const projectRoot = (p: string): Root => ({
    path: p,
    scope: 'project',
    userAdded: true,
  });
  const pick = (
    specs: Awaited<ReturnType<typeof discover>>['specs'],
    abs: string,
  ) => specs.find((s) => s.sourcePath === abs);

  it('[DISC-01] a global Devin skill appears under Devin as a slash workflow', async () => {
    const home = await makeTmpDir();
    const f = await writeAt(
      home,
      '.config/devin/skills/notes/SKILL.md',
      '# notes',
    );
    const { specs } = await discover([userRoot(home)]);
    expect(pick(specs, f)).toMatchObject({
      tool: 'Devin',
      type: 'workflow',
      name: 'notes',
    });
  });

  it('[DISC-02] global Devin rules appear under Devin as instructions', async () => {
    const home = await makeTmpDir();
    const g = await writeAt(home, '.devin/global_rules.md', 'g');
    const s = await writeAt(home, '.devin/rules/style.md', 's');
    const { specs } = await discover([userRoot(home)]);
    expect(pick(specs, g)).toMatchObject({
      tool: 'Devin',
      type: 'instruction',
    });
    expect(pick(specs, s)).toMatchObject({
      tool: 'Devin',
      type: 'instruction',
      name: 'style',
    });
  });

  it('[DISC-03] a global Windsurf workflow appears under Devin as a slash workflow', async () => {
    const home = await makeTmpDir();
    const f = await writeAt(
      home,
      '.codeium/windsurf/global_workflows/deploy.md',
      'd',
    );
    const { specs } = await discover([userRoot(home)]);
    expect(pick(specs, f)).toMatchObject({
      tool: 'Devin',
      type: 'workflow',
      name: 'deploy',
    });
  });

  it('[DISC-04] the Devin config.json is one hooks spec holding only the hooks section', async () => {
    const home = await makeTmpDir();
    const f = await writeAt(
      home,
      '.config/devin/config.json',
      JSON.stringify({
        model: 'x',
        theme: 'dark',
        hooks: { pre: [{ command: 'echo' }] },
      }),
    );
    const { specs } = await discover([userRoot(home)]);
    const hooks = specs.filter((s) => s.tool === 'Devin' && s.type === 'hooks');
    expect(hooks).toHaveLength(1);
    expect(hooks[0].sourcePath).toBe(f);
    const r = await extract(hooks[0]);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(JSON.parse(r.content)).toEqual({
      hooks: { pre: [{ command: 'echo' }] },
    });
  });

  it('[DISC-05] Devin files in an added project folder appear in that project with their types', async () => {
    const base = await makeTmpDir();
    const proj = path.join(base, 'my-app');
    const files = {
      skill: await writeAt(proj, '.devin/skills/s/SKILL.md', 's'),
      rule: await writeAt(proj, '.devin/rules/r.md', 'r'),
      workflow: await writeAt(proj, '.devin/workflows/w.md', 'w'),
      hooksV1: await writeAt(proj, '.devin/hooks.v1.json', '{"pre":[]}'),
      config: await writeAt(
        proj,
        '.devin/config.json',
        '{"hooks":{},"model":"x"}',
      ),
    };
    const { specs } = await discover([projectRoot(proj)]);
    const want: Record<keyof typeof files, string> = {
      skill: 'workflow',
      rule: 'instruction',
      workflow: 'workflow',
      hooksV1: 'hooks',
      config: 'hooks',
    };
    for (const [k, abs] of Object.entries(files)) {
      expect(pick(specs, abs), k).toMatchObject({
        tool: 'Devin',
        type: want[k as keyof typeof files],
        rootPath: proj,
      });
    }
    expect(specs).toHaveLength(5);
  });

  it('[DISC-06] older Windsurf locations in a project are found as Devin specs', async () => {
    const base = await makeTmpDir();
    const proj = path.join(base, 'old-app');
    const files = [
      await writeAt(proj, '.windsurf/skills/s/SKILL.md', 's'),
      await writeAt(proj, '.windsurf/rules/r.md', 'r'),
      await writeAt(proj, '.windsurf/workflows/w.md', 'w'),
      await writeAt(proj, '.windsurfrules', 'x'),
      await writeAt(proj, '.windsurf/global_rules.md', 'g'),
    ];
    const { specs } = await discover([projectRoot(proj)]);
    for (const abs of files)
      expect(pick(specs, abs), abs).toMatchObject({
        tool: 'Devin',
        rootPath: proj,
      });
    expect(specs).toHaveLength(5);
  });

  it('[DISC-07] shared files appear once, under the owning tool, also used by Devin', async () => {
    const home = await makeTmpDir();
    const skill = await writeAt(home, '.agents/skills/deploy/SKILL.md', 'd');
    const proj = path.join(await makeTmpDir(), 'my-app');
    const claude = await writeAt(proj, 'CLAUDE.md', 'c');
    const agents = await writeAt(proj, 'AGENTS.md', 'a');
    const { specs } = await discover([userRoot(home), projectRoot(proj)]);
    expect(specs).toHaveLength(3);
    expect(pick(specs, skill)).toMatchObject({
      tool: 'Codex',
      alsoUsedBy: ['Devin'],
    });
    expect(pick(specs, claude)).toMatchObject({
      tool: 'Claude Code',
      alsoUsedBy: ['Devin'],
    });
    expect(pick(specs, agents)).toMatchObject({
      tool: 'Codex',
      alsoUsedBy: ['Devin'],
    });
    expect(specs.some((s) => s.tool === 'Devin')).toBe(false);
  });

  describe('chosen folder files', () => {
    const projectRoot = (p: string, choice?: Root['choice']): Root => ({
      path: p,
      scope: 'project',
      userAdded: true,
      ...(choice ? { choice } : {}),
    });
    const setup = async () => {
      const dir = await makeTmpDir();
      await writeAt(dir, 'daily/news-digest.md', '# digest');
      await writeAt(dir, 'README.md', '# readme');
      return dir;
    };
    const choice = {
      included: ['daily/news-digest.md'],
      skipped: ['README.md'],
    };

    it('[PICK-04] discover finds only included files of a root with a choice', async () => {
      const dir = await setup();
      const { specs } = await discover([projectRoot(dir, choice)]);
      expect(specs).toHaveLength(1);
      expect(specs[0].tool).toBe('Markdown');
      expect(specs[0].name).toBe('daily/news-digest');
      expect(specs[0].libraryRel).toBe('daily/news-digest.md');
      const roots = [projectRoot(dir, choice)];
      expect(
        (await matchSpec(roots, path.join(dir, 'daily/news-digest.md')))?.tool,
      ).toBe('Markdown');
      expect(await matchSpec(roots, path.join(dir, 'README.md'))).toBeNull();
    });

    it('[PICK-06] a root without a choice finds no plain Markdown', async () => {
      const dir = await setup();
      const { specs } = await discover([projectRoot(dir)]);
      expect(specs).toHaveLength(0);
    });

    it('isRelevantPath with a choice sees new folders and Markdown files', async () => {
      const dir = await setup();
      const withChoice = projectRoot(dir, choice);
      expect(isRelevantPath(withChoice, path.join(dir, 'daily'))).toBe(true);
      expect(isRelevantPath(withChoice, path.join(dir, 'new.md'))).toBe(true);
      expect(isRelevantPath(withChoice, path.join(dir, '.git/x.md'))).toBe(
        false,
      );
      expect(
        isRelevantPath(withChoice, path.join(dir, 'node_modules/a.md')),
      ).toBe(false);
      expect(isRelevantPath(projectRoot(dir), path.join(dir, 'new.md'))).toBe(
        false,
      );
    });

    it('isRelevantPath with a choice skips files with another extension', async () => {
      const dir = await setup();
      const withChoice = projectRoot(dir, choice);
      expect(isRelevantPath(withChoice, path.join(dir, 'a.png'))).toBe(false);
      expect(
        isRelevantPath(withChoice, path.join(dir, 'daily/notes.txt')),
      ).toBe(false);
      expect(isRelevantPath(withChoice, path.join(dir, 'daily'))).toBe(true);
      expect(isRelevantPath(withChoice, path.join(dir, 'new.MD'))).toBe(true);
      expect(isRelevantPath(withChoice, path.join(dir, 'x.mdc'))).toBe(true);
    });

    it('a tool rule wins over a chosen file', async () => {
      const dir = await setup();
      const root = projectRoot(dir, { included: ['CLAUDE.md'], skipped: [] });
      expect(ruleFor(root, path.join(dir, 'CLAUDE.md'))?.tool).toBe(
        'Claude Code',
      );
    });

    it('ruleFor finds chosen .mdc and upper-case .MD files', async () => {
      const dir = await setup();
      const root = projectRoot(dir, {
        included: ['x.mdc', 'Y.MD'],
        skipped: [],
      });
      expect(ruleFor(root, path.join(dir, 'x.mdc'))?.tool).toBe('Markdown');
      expect(ruleFor(root, path.join(dir, 'Y.MD'))?.tool).toBe('Markdown');
      expect(ruleFor(root, path.join(dir, 'z.md'))).toBeNull();
    });
  });
});
