import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import git from 'isomorphic-git';
import { describe, expect, it } from 'vitest';
import {
  Library,
  LIBRARY_MARKER,
  type LibraryMarker,
  UnsafeLibraryError,
} from '../../src/main/library/library';
import type { VaultChange } from '../../src/main/vault/vault';
import type { StoredSpec } from '../../src/shared/types';
import { makeTmpDir } from '../helpers/tmp';

const USER = '/Users/me';
const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();

function change(
  over: Partial<StoredSpec>,
  content: string,
  when: number,
  files: Record<string, string> = {},
): VaultChange {
  const meta: StoredSpec = {
    id: 'review0000000000',
    name: 'review',
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `${USER}/.claude/commands/review.md`,
    resolvedPath: `${USER}/.claude/commands/review.md`,
    rootPath: USER,
    sourceRemoved: false,
    updatedAt: at(when),
    contentHash: content,
    alsoUsedBy: [],
    libraryRel: 'commands/review.md',
    files: Object.keys(files).sort(),
    skipped: [],
    ...over,
  };
  return { oid: `oid${when}`, at: at(when), meta, content, files };
}

const skill = (
  over: Partial<StoredSpec>,
  content: string,
  when: number,
  files: Record<string, string>,
) =>
  change(
    {
      id: 'deploy0000000000',
      name: 'deploy',
      tool: 'Codex',
      sourcePath: `${USER}/.agents/skills/deploy/SKILL.md`,
      resolvedPath: `${USER}/.agents/skills/deploy/SKILL.md`,
      libraryRel: 'skills/deploy/SKILL.md',
      ...over,
    },
    content,
    when,
    files,
  );

const newMarker = (): LibraryMarker => ({
  version: 1,
  macId: 'mac-1',
  macName: 'Test Mac',
  paths: {},
  projectNames: {},
});

async function fresh() {
  const dir = path.join(await makeTmpDir(), 'library');
  return { dir, lib: await Library.open(dir, { userRootPath: USER }) };
}

const log = (dir: string) => git.log({ fs, dir, ref: 'refs/heads/main' });
const files = (dir: string) =>
  git.listFiles({ fs, dir, ref: 'refs/heads/main' });
const subject = (m: string) => m.split('\n')[0];

describe('Library', () => {
  it('opens an empty repo on main with no head', async () => {
    const { dir, lib } = await fresh();
    expect(await lib.head()).toBeNull();
    expect(await lib.readMarker()).toBeNull();
    expect(await git.currentBranch({ fs, dir })).toBe('main');
    const again = await Library.open(dir, { userRootPath: USER });
    expect(await again.head()).toBeNull();
  });

  it('[LIB-04] apply writes one commit per change with the change time', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const one = await lib.apply(change({}, 'v1\n', 1), marker);
    const two = await lib.apply(change({}, 'v2\n', 2), marker);
    expect(one).not.toBeNull();
    expect(two).not.toBeNull();
    expect(await lib.head()).toBe(two);
    const commits = await log(dir);
    expect(commits.map((c) => subject(c.commit.message))).toEqual([
      'Updated review (Claude Code)',
      'Added review (Claude Code)',
    ]);
    expect(commits[0].commit.author.timestamp).toBe(Date.parse(at(2)) / 1000);
    expect(commits[1].commit.committer.timestamp).toBe(
      Date.parse(at(1)) / 1000,
    );
    expect(commits[0].commit.author).toMatchObject({
      name: 'Spec Vault',
      email: 'spec-vault@localhost',
    });
    expect(
      await readFile(path.join(dir, 'claude-code/commands/review.md'), 'utf8'),
    ).toBe('v2\n');
    expect(marker.paths['review0000000000']).toBe(
      'claude-code/commands/review.md',
    );
    // the same version again changes nothing
    expect(await lib.apply(change({}, 'v2\n', 3), marker)).toBeNull();
    expect(await log(dir)).toHaveLength(2);
  });

  it('apply writes a skill folder with its files and drops files the skill no longer has', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    await lib.apply(
      skill({}, 'skill v1\n', 1, {
        'scripts/run.sh': 'echo 1\n',
        'notes.md': 'n\n',
      }),
      marker,
    );
    expect(
      (await files(dir)).filter((f) => f.startsWith('codex/')).sort(),
    ).toEqual([
      'codex/skills/deploy/SKILL.md',
      'codex/skills/deploy/notes.md',
      'codex/skills/deploy/scripts/run.sh',
    ]);
    await lib.apply(
      skill({}, 'skill v2\n', 2, { 'scripts/run.sh': 'echo 2\n' }),
      marker,
    );
    expect(
      (await files(dir)).filter((f) => f.startsWith('codex/')).sort(),
    ).toEqual([
      'codex/skills/deploy/SKILL.md',
      'codex/skills/deploy/scripts/run.sh',
    ]);
    expect(existsSync(path.join(dir, 'codex/skills/deploy/notes.md'))).toBe(
      false,
    );
  });

  it('[LIB-03] apply moves a spec to no-longer-in-use when its source is removed', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    await lib.apply(skill({}, 'skill\n', 1, { 'a.txt': 'a\n' }), marker);
    const before = (await log(dir))[0].oid;
    const oid = await lib.apply(
      skill({ sourceRemoved: true }, 'skill\n', 2, { 'a.txt': 'a\n' }),
      marker,
    );
    expect(oid).not.toBeNull();
    const commits = await log(dir);
    expect(subject(commits[0].commit.message)).toBe(
      'Removed source of deploy (Codex)',
    );
    expect(commits[0].commit.parent).toEqual([before]);
    const now = await files(dir);
    expect(now).toContain('no-longer-in-use/codex/skills/deploy/SKILL.md');
    expect(now).toContain('no-longer-in-use/codex/skills/deploy/a.txt');
    expect(now.some((f) => f.startsWith('codex/'))).toBe(false);
    expect(existsSync(path.join(dir, 'codex'))).toBe(false);
    expect(marker.paths['deploy0000000000']).toBe(
      'no-longer-in-use/codex/skills/deploy',
    );
    expect((await lib.readMarker())?.paths['deploy0000000000']).toBe(
      'no-longer-in-use/codex/skills/deploy',
    );
  });

  it('[LIB-02] gives two specs that land on the same path a suffix', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const a = change(
      {
        id: 'a000000000000000',
        rootPath: '/one/my-app',
        sourcePath: '/one/my-app/CLAUDE.md',
        libraryRel: 'CLAUDE.md',
        name: 'CLAUDE.md',
        type: 'instruction',
      },
      'a\n',
      1,
    );
    const b = change(
      {
        id: 'b000000000000000',
        rootPath: '/two/my-app',
        sourcePath: '/two/my-app/CLAUDE.md',
        libraryRel: 'CLAUDE.md',
        name: 'CLAUDE.md',
        type: 'instruction',
      },
      'b\n',
      2,
    );
    await lib.apply(a, marker);
    await lib.apply(b, marker);
    expect(
      await readFile(
        path.join(dir, 'projects/my-app/claude-code/CLAUDE.md'),
        'utf8',
      ),
    ).toBe('a\n');
    expect(
      await readFile(
        path.join(dir, 'projects/my-app-2/claude-code/CLAUDE.md'),
        'utf8',
      ),
    ).toBe('b\n');
    expect((await lib.readMarker())?.projectNames).toEqual({
      '/one/my-app': 'my-app',
      '/two/my-app': 'my-app-2',
    });
  });

  it('[LOCK-06] reconcile removes a locked spec and keeps history', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const review = change({}, 'v1\n', 1);
    const deploy = skill({}, 'skill\n', 2, { 'a.txt': 'a\n' });
    await lib.apply(review, marker);
    await lib.apply(deploy, marker);
    const oid = await lib.reconcile(
      [review, deploy],
      new Set(['deploy0000000000']),
      marker,
      new Date(at(10)),
    );
    expect(oid).not.toBeNull();
    const now = await files(dir);
    expect(now.some((f) => f.startsWith('codex/'))).toBe(false);
    expect(now).toContain('claude-code/commands/review.md');
    expect(now).toContain('README.md');
    expect(now).toContain(LIBRARY_MARKER);
    expect(marker.paths['deploy0000000000']).toBeUndefined();
    const commits = await log(dir);
    expect(commits).toHaveLength(3);
    expect(commits[0].commit.committer.timestamp).toBe(
      Date.parse(at(10)) / 1000,
    );
    // earlier versions remain in history
    const old = await git.listFiles({ fs, dir, ref: commits[1].oid });
    expect(old).toContain('codex/skills/deploy/SKILL.md');
    const readme = await readFile(path.join(dir, 'README.md'), 'utf8');
    expect(readme).not.toContain('deploy');
    const saved = await lib.readMarker();
    expect(saved).toEqual(marker);
  });

  it('reconcile writes README index sorted by tool, type, name', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const current = [
      change(
        {
          id: 'z000000000000000',
          name: 'zeta',
          sourcePath: `${USER}/.claude/commands/zeta.md`,
          libraryRel: 'commands/zeta.md',
        },
        '---\ndescription: Last one\n---\nbody\n',
        1,
      ),
      change(
        {
          id: 'c000000000000000',
          name: 'CLAUDE.md',
          type: 'instruction',
          sourcePath: `${USER}/.claude/CLAUDE.md`,
          libraryRel: 'CLAUDE.md',
        },
        '# rules\ndescription: not frontmatter\n',
        2,
      ),
      change(
        {
          id: 'a000000000000000',
          name: 'alpha',
          sourcePath: `${USER}/.claude/commands/alpha.md`,
          libraryRel: 'commands/alpha.md',
        },
        '---\nname: alpha\ndescription: "Does | things"\ndescription: second\n---\n',
        3,
      ),
      skill({}, '---\ndescription: Ship it\n---\n', 4, { 'run.sh': 'x\n' }),
    ];
    const oid = await lib.reconcile(
      current,
      new Set(),
      marker,
      new Date(at(20)),
    );
    expect(oid).not.toBeNull();
    const readme = await readFile(path.join(dir, 'README.md'), 'utf8');
    const rows = readme
      .split('\n')
      .filter(
        (l) =>
          l.startsWith('| ') &&
          !l.startsWith('| Name') &&
          !l.startsWith('| ---'),
      );
    expect(rows).toEqual([
      '| CLAUDE.md | Claude Code | Instructions |  | [claude-code/CLAUDE.md](claude-code/CLAUDE.md) |',
      '| alpha | Claude Code | Slash workflows | Does \\| things | [claude-code/commands/alpha.md](claude-code/commands/alpha.md) |',
      '| zeta | Claude Code | Slash workflows | Last one | [claude-code/commands/zeta.md](claude-code/commands/zeta.md) |',
      '| deploy | Codex | Slash workflows | Ship it | [codex/skills/deploy/SKILL.md](codex/skills/deploy/SKILL.md) |',
    ]);
    expect(
      await readFile(path.join(dir, 'codex/skills/deploy/run.sh'), 'utf8'),
    ).toBe('x\n');
    expect(
      JSON.parse(await readFile(path.join(dir, LIBRARY_MARKER), 'utf8')),
    ).toEqual(marker);
    expect(lib.managedPaths(marker)).toEqual(
      new Set([
        'README.md',
        LIBRARY_MARKER,
        'claude-code/commands/zeta.md',
        'claude-code/CLAUDE.md',
        'claude-code/commands/alpha.md',
        'codex/skills/deploy',
        'codex/skills/deploy/SKILL.md',
        'codex/skills/deploy/run.sh',
      ]),
    );
  });

  it('reconcile is a no-op when nothing changed (returns null)', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const current = [
      change({}, 'v1\n', 1),
      skill({}, 's\n', 2, { 'a.txt': 'a\n' }),
    ];
    expect(
      await lib.reconcile(current, new Set(), marker, new Date(at(5))),
    ).not.toBeNull();
    expect(
      await lib.reconcile(current, new Set(), marker, new Date(at(6))),
    ).toBeNull();
    expect(await log(dir)).toHaveLength(1);
  });

  it('a failed apply leaves the caller marker and HEAD unchanged, and a retry still moves the spec', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    await lib.apply(skill({}, 's\n', 1, { 'a.txt': 'a\n' }), marker);
    const head = await lib.head();
    const before = structuredClone(marker);
    // a supporting file that would land outside the library: the path guard refuses the commit
    const bad = skill({ sourceRemoved: true }, 's\n', 2, {
      '../../../../escape.txt': 'x\n',
    });
    await expect(lib.apply(bad, marker)).rejects.toThrow(/outside the library/);
    expect(marker).toEqual(before);
    expect(await lib.head()).toBe(head);
    expect(existsSync(path.join(dir, 'no-longer-in-use'))).toBe(false);
    // the valid retry removes the old path and is labelled as a move, not an add
    expect(
      await lib.apply(
        skill({ sourceRemoved: true }, 's\n', 3, { 'a.txt': 'a\n' }),
        marker,
      ),
    ).not.toBeNull();
    const now = await files(dir);
    expect(now.some((f) => f.startsWith('codex/'))).toBe(false);
    expect(now).toContain('no-longer-in-use/codex/skills/deploy/a.txt');
    expect(subject((await log(dir))[0].commit.message)).toBe(
      'Removed source of deploy (Codex)',
    );
  });

  it('a failed apply does not keep a new project name in the caller marker', async () => {
    const { lib } = await fresh();
    const marker = newMarker();
    const bad = change(
      {
        rootPath: '/p/my-app',
        sourcePath: '/p/my-app/CLAUDE.md',
        libraryRel: '../../../../../escape.md',
      },
      'x\n',
      1,
    );
    await expect(lib.apply(bad, marker)).rejects.toThrow();
    expect(marker).toEqual(newMarker());
    expect(await lib.head()).toBeNull();
  });

  it('a reconcile that fails then succeeds still removes a locked spec', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const review = change({}, 'v1\n', 1);
    const deploy = skill({}, 's\n', 2, { 'a.txt': 'a\n' });
    await lib.apply(review, marker);
    await lib.apply(deploy, marker);
    const head = await lib.head();
    const before = structuredClone(marker);
    const bad = change({ libraryRel: '../../../../escape.md' }, 'v2\n', 3);
    await expect(
      lib.reconcile(
        [bad, deploy],
        new Set(['deploy0000000000']),
        marker,
        new Date(at(10)),
      ),
    ).rejects.toThrow(/outside the library/);
    expect(marker).toEqual(before);
    expect(await lib.head()).toBe(head);
    expect(existsSync(path.join(dir, 'codex/skills/deploy/SKILL.md'))).toBe(
      true,
    );
    expect(
      await lib.reconcile(
        [review, deploy],
        new Set(['deploy0000000000']),
        marker,
        new Date(at(11)),
      ),
    ).not.toBeNull();
    expect((await files(dir)).some((f) => f.startsWith('codex/'))).toBe(false);
    expect(marker.paths['deploy0000000000']).toBeUndefined();
  });

  it('resetTo moves main and the work tree, and resetTo(null) empties the branch', async () => {
    const { dir, lib } = await fresh();
    const marker = newMarker();
    const first = await lib.apply(change({}, 'v1\n', 1), marker);
    await lib.apply(skill({}, 's\n', 2, { 'a.txt': 'a\n' }), marker);
    await lib.resetTo(first);
    expect(await lib.head()).toBe(first);
    expect(existsSync(path.join(dir, 'codex'))).toBe(false);
    expect(
      await readFile(path.join(dir, 'claude-code/commands/review.md'), 'utf8'),
    ).toBe('v1\n');
    await lib.resetTo(null);
    expect(await lib.head()).toBeNull();
    expect(await lib.readMarker()).toBeNull();
    expect(fs.readdirSync(dir)).toEqual(['.git']);
    // and it can be built again from scratch
    const fresh2 = newMarker();
    expect(await lib.apply(change({}, 'v1\n', 1), fresh2)).not.toBeNull();
    expect(await log(dir)).toHaveLength(1);
  });
  it('[BATCH-09] refuses to write through a symlinked folder inside the library', async () => {
    const { dir, lib } = await fresh();
    const outside = await makeTmpDir();
    const marker = newMarker();
    await lib.apply(change({}, 'v1\n', 1), marker);
    // A link where a tool folder goes, as an outside commit could have checked out.
    fs.rmSync(path.join(dir, 'claude-code'), { recursive: true, force: true });
    fs.symlinkSync(outside, path.join(dir, 'claude-code'));
    await expect(lib.apply(change({}, 'v2\n', 2), marker)).rejects.toThrow(
      /link/,
    );
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it('resetTo refuses a commit holding a symlink and checks nothing out', async () => {
    const { dir, lib } = await fresh();
    const outside = await makeTmpDir();
    const work = await makeTmpDir();
    await git.init({ fs, dir: work, defaultBranch: 'main' });
    fs.symlinkSync(outside, path.join(work, 'devin'));
    await git.add({ fs, dir: work, filepath: 'devin' });
    const oid = await git.commit({
      fs,
      dir: work,
      message: 'link',
      author: { name: 'x', email: 'x@x' },
    });
    // Copy the objects over the plain way: clone the commit into the library's object store.
    for (const f of fs.readdirSync(path.join(work, '.git', 'objects'))) {
      fs.cpSync(
        path.join(work, '.git', 'objects', f),
        path.join(dir, '.git', 'objects', f),
        { recursive: true },
      );
    }
    await expect(lib.resetTo(oid)).rejects.toBeInstanceOf(UnsafeLibraryError);
    expect(fs.readdirSync(dir)).toEqual(['.git']);
    expect(await lib.head()).toBeNull();
  });
});
