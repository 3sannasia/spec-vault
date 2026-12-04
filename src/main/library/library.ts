import fs from 'node:fs';
import {
  lstat,
  mkdir,
  readdir,
  rm,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import git from 'isomorphic-git';
import type { StoredSpec } from '../../shared/types';
import type { VaultChange } from '../vault/vault';
import {
  assignPath,
  basePath,
  isSkillRel,
  libraryRelOf,
  TYPE_LABELS,
} from './layout';

export const LIBRARY_MARKER = '.specvault-library';
const README = 'README.md';
const AUTHOR = { name: 'Spec Vault', email: 'spec-vault@localhost' };
const MAIN = 'refs/heads/main';

export interface LibraryMarker {
  version: 1;
  macId: string;
  macName: string;
  /** spec id → library path (a file, or a skill's folder) */
  paths: Record<string, string>;
  /** project root path → folder name below projects/ */
  projectNames: Record<string, string>;
}

/** A fetched tree holds a symlink or a submodule link, which Spec Vault never checks out. */
export class UnsafeLibraryError extends Error {
  constructor(readonly path: string) {
    super(`The library holds a link Spec Vault can't safely use: ${path}`);
  }
}

const SYMLINK_MODE = 0o120000;
const GITLINK_MODE = 0o160000;

/** The first symlink or gitlink entry in the tree of commit oid, or null. */
export async function unsafeEntryAt(
  dir: string,
  oid: string,
): Promise<string | null> {
  let found: string | null = null;
  await git.walk({
    fs,
    dir,
    trees: [git.TREE({ ref: oid })],
    map: async (filepath, [entry]) => {
      if (found !== null || !entry || filepath === '.')
        return found === null ? undefined : null;
      const [mode, type] = await Promise.all([entry.mode(), entry.type()]);
      if (mode === SYMLINK_MODE || mode === GITLINK_MODE || type === 'commit') {
        found = filepath;
        return null;
      }
      return undefined;
    },
  });
  return found;
}

const sortedRecord = (r: Record<string, string>) =>
  Object.fromEntries(
    Object.keys(r)
      .sort()
      .map((k) => [k, r[k]]),
  );

function serializeMarker(m: LibraryMarker): string {
  const out = {
    version: m.version,
    macId: m.macId,
    macName: m.macName,
    paths: sortedRecord(m.paths),
    projectNames: sortedRecord(m.projectNames),
  };
  return JSON.stringify(out, null, 2) + '\n';
}

/** The first `description:` value in a leading frontmatter block, or ''. */
export function frontmatterDescription(content: string): string {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return '';
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '---') return '';
    const m = /^description:\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[1].trim();
    if (value === '' || /^[|>][+-]?$/.test(value)) {
      const parts: string[] = [];
      for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j++)
        parts.push(lines[j].trim());
      value = parts.join(' ');
    } else if (/^".*"$/.test(value) || /^'.*'$/.test(value)) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return '';
}

const cell = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');

/** The files a spec version occupies at library path p. */
function specFiles(
  p: string,
  rel: string,
  change: VaultChange,
): Record<string, string> {
  if (!isSkillRel(rel)) return { [p]: change.content };
  const out: Record<string, string> = { [`${p}/SKILL.md`]: change.content };
  for (const [f, text] of Object.entries(change.files)) out[`${p}/${f}`] = text;
  return out;
}

/** The library file a README row links to. */
const entryFile = (p: string, rel: string) =>
  isSkillRel(rel) ? `${p}/SKILL.md` : p;

/**
 * The library: a second git repo laid out for people to read on GitHub, rebuilt from vault
 * versions. Only ever writes inside its own folder.
 */
export class Library {
  private tail: Promise<unknown> = Promise.resolve();
  /** Files tracked at HEAD, kept for managedPaths. */
  private tracked: string[] = [];

  private constructor(
    private readonly dir: string,
    private readonly userRootPath: string,
  ) {}

  /** The library's folder (the git repo remote fetches go into). */
  get directory(): string {
    return this.dir;
  }

  static async open(
    dir: string,
    opts: { userRootPath: string },
  ): Promise<Library> {
    await mkdir(dir, { recursive: true });
    if (!fs.existsSync(path.join(dir, '.git')))
      await git.init({ fs, dir, defaultBranch: 'main' });
    const lib = new Library(dir, opts.userRootPath);
    lib.tracked = await lib.filesAt(await lib.headNow());
    return lib;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async headNow(): Promise<string | null> {
    try {
      return await git.resolveRef({ fs, dir: this.dir, ref: MAIN });
    } catch (e) {
      if ((e as { code?: string }).code === 'NotFoundError') return null;
      throw e;
    }
  }

  private async filesAt(oid: string | null): Promise<string[]> {
    return oid ? git.listFiles({ fs, dir: this.dir, ref: oid }) : [];
  }

  private async readAt(oid: string, filepath: string): Promise<string | null> {
    try {
      return new TextDecoder().decode(
        (await git.readBlob({ fs, dir: this.dir, oid, filepath })).blob,
      );
    } catch (e) {
      if ((e as { code?: string }).code === 'NotFoundError') return null;
      throw e;
    }
  }

  /** Absolute path of a library-relative path; refuses anything that would leave the library. */
  private abs(rel: string): string {
    const out = path.resolve(this.dir, rel);
    const bad = rel
      .split('/')
      .some(
        (seg) => seg === '' || seg === '.' || seg === '..' || seg === '.git',
      );
    if (bad || !out.startsWith(this.dir + path.sep)) {
      throw new Error(`refusing to write outside the library: ${rel}`);
    }
    return out;
  }

  /**
   * abs(), and refuses when the path or any folder above it inside the library is a symlink, so a
   * link checked out from GitHub can never lead a write into another folder (a tool folder, say).
   */
  private async safeAbs(rel: string): Promise<string> {
    const out = this.abs(rel);
    let cur = this.dir;
    for (const seg of rel.split('/')) {
      cur = path.join(cur, seg);
      let st;
      try {
        st = await lstat(cur);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') break; // nothing below exists yet
        throw e;
      }
      if (st.isSymbolicLink())
        throw new Error(
          `refusing to write through a link in the library: ${rel}`,
        );
    }
    return out;
  }

  head(): Promise<string | null> {
    return this.enqueue(() => this.headNow());
  }

  resetTo(oid: string | null): Promise<void> {
    return this.enqueue(() => this.resetNow(oid));
  }

  private async resetNow(oid: string | null): Promise<void> {
    const dir = this.dir;
    for (const entry of await readdir(dir)) {
      if (entry !== '.git')
        await rm(path.join(dir, entry), { recursive: true, force: true });
    }
    await rm(path.join(dir, '.git', 'index'), { force: true });
    if (oid === null) {
      await git.deleteRef({ fs, dir, ref: MAIN }).catch(() => undefined);
    } else {
      // Never check out a symlink or a submodule link (nothing is written to the work tree first).
      const unsafe = await unsafeEntryAt(dir, oid);
      if (unsafe !== null) {
        await git.deleteRef({ fs, dir, ref: MAIN }).catch(() => undefined);
        this.tracked = [];
        throw new UnsafeLibraryError(unsafe);
      }
      await git.writeRef({ fs, dir, ref: MAIN, value: oid, force: true });
      await git.checkout({ fs, dir, ref: 'main', force: true });
    }
    this.tracked = await this.filesAt(oid);
  }

  readMarker(): Promise<LibraryMarker | null> {
    return this.enqueue(async () => {
      const head = await this.headNow();
      this.tracked = await this.filesAt(head);
      if (!head) return null;
      const text = await this.readAt(head, LIBRARY_MARKER);
      if (text === null) return null;
      try {
        const m = JSON.parse(text) as LibraryMarker;
        if (m.version !== 1) return null;
        return {
          ...m,
          paths: m.paths ?? {},
          projectNames: m.projectNames ?? {},
        };
      } catch {
        return null;
      }
    });
  }

  /** Takeover: one commit that rewrites the marker for this Mac, keeping everything else. */
  continueOn(macId: string, macName: string): Promise<string | null> {
    return this.enqueue(async () => {
      const head = await this.headNow();
      this.tracked = await this.filesAt(head);
      const text = head ? await this.readAt(head, LIBRARY_MARKER) : null;
      if (text === null) return null;
      const m = JSON.parse(text) as LibraryMarker;
      const markerText = serializeMarker({
        ...m,
        paths: m.paths ?? {},
        projectNames: m.projectNames ?? {},
        macId,
        macName,
      });
      if (markerText === text) return null;
      return this.commit(
        head,
        { [LIBRARY_MARKER]: markerText },
        [],
        `Continue library on ${macName}`,
        new Date(),
      );
    });
  }

  /** Files at HEAD that belong to library path p (the file itself, or everything in its folder). */
  private owned(p: string): string[] {
    return this.tracked.filter((f) => f === p || f.startsWith(`${p}/`));
  }

  /**
   * Tells whether library path p (a file, or a skill's folder) holds tracked files that no spec in
   * the marker owns, such as the file of a spec deleted with the x. Compared without case (APFS).
   */
  private unmanagedAt(marker: LibraryMarker): (p: string) => boolean {
    const owners = Object.values(marker.paths).map((p) => p.toLowerCase());
    const unmanaged = this.tracked
      .map((f) => f.toLowerCase())
      .filter(
        (f) =>
          !owners.some((o) => f === o || f.startsWith(`${o}/`)) &&
          f !== README.toLowerCase() &&
          f !== LIBRARY_MARKER,
      );
    return (p) => {
      const lp = p.toLowerCase();
      return unmanaged.some((f) => f === lp || f.startsWith(`${lp}/`));
    };
  }

  /** Places one spec version: updates marker.paths and adds its writes and deletes. */
  private place(
    change: VaultChange,
    marker: LibraryMarker,
    writes: Record<string, string>,
    deletes: Set<string>,
  ) {
    const meta: StoredSpec = change.meta;
    const rel = libraryRelOf(meta, this.userRootPath);
    const old = marker.paths[meta.id];
    const p = assignPath(
      meta.id,
      basePath(meta, this.userRootPath, marker.projectNames),
      marker.paths,
      this.unmanagedAt(marker),
    );
    const files = specFiles(p, rel, change);
    if (old !== undefined) for (const f of this.owned(old)) deletes.add(f);
    for (const f of this.owned(p)) deletes.add(f);
    Object.assign(writes, files);
    marker.paths[meta.id] = p;
    return { path: p, rel };
  }

  /** The writes and deletes that actually differ from HEAD. */
  private async diff(
    head: string | null,
    writes: Record<string, string>,
    deletes: Set<string>,
  ) {
    const w: Record<string, string> = {};
    for (const f of [...Object.keys(writes), ...deletes]) this.abs(f); // refuse before reading anything
    for (const [f, text] of Object.entries(writes)) {
      if (!head || (await this.readAt(head, f)) !== text) w[f] = text;
    }
    const d = [...deletes].filter(
      (f) => !(f in writes) && this.tracked.includes(f),
    );
    return {
      writes: w,
      deletes: d,
      empty: Object.keys(w).length === 0 && d.length === 0,
    };
  }

  private async commit(
    head: string | null,
    writes: Record<string, string>,
    deletes: string[],
    message: string,
    at: Date,
  ): Promise<string> {
    const dir = this.dir;
    const timestamp = Math.floor(at.getTime() / 1000);
    if (!Number.isFinite(timestamp)) throw new Error('invalid commit time');
    try {
      for (const [f, text] of Object.entries(writes)) {
        const abs = await this.safeAbs(f);
        await mkdir(path.dirname(abs), { recursive: true });
        await writeFile(abs, text);
        await git.add({ fs, dir, filepath: f });
      }
      for (const f of deletes) {
        const abs = await this.safeAbs(f);
        await unlink(abs).catch(() => undefined);
        await git.remove({ fs, dir, filepath: f });
        for (
          let d = path.dirname(abs);
          d !== dir && d.startsWith(dir);
          d = path.dirname(d)
        ) {
          try {
            await rmdir(d);
          } catch {
            break; // not empty
          }
        }
      }
      const oid = await git.commit({
        fs,
        dir,
        message,
        ref: MAIN,
        author: { ...AUTHOR, timestamp },
        committer: { ...AUTHOR, timestamp },
      });
      this.tracked = await this.filesAt(oid);
      return oid;
    } catch (e) {
      await this.resetNow(head).catch(() => undefined);
      throw e;
    }
  }

  /**
   * One commit for one vault version, dated with the version's time. Moves the spec's files when
   * its path changed and records the path in marker (updated in place only after the commit lands,
   * and written to the repo).
   * Returns null when the library already holds this version.
   */
  apply(change: VaultChange, marker: LibraryMarker): Promise<string | null> {
    return this.enqueue(async () => {
      const at = new Date(change.at);
      const head = await this.headNow();
      this.tracked = await this.filesAt(head);
      const next = structuredClone(marker); // the caller's marker changes only once the commit lands
      const isNew = next.paths[change.meta.id] === undefined;
      const writes: Record<string, string> = {};
      const deletes = new Set<string>();
      this.place(change, next, writes, deletes);
      const d = await this.diff(head, writes, deletes);
      if (d.empty) return adopt(marker, next, null);
      const label = change.meta.sourceRemoved
        ? 'Removed source of'
        : isNew
          ? 'Added'
          : 'Updated';
      const markerText = serializeMarker(next);
      if (!head || (await this.readAt(head, LIBRARY_MARKER)) !== markerText)
        d.writes[LIBRARY_MARKER] = markerText;
      const message = `${label} ${change.meta.name} (${change.meta.tool})\n\nspec: ${change.meta.id}\nvault: ${change.oid}\n`;
      return adopt(
        marker,
        next,
        await this.commit(head, d.writes, d.deletes, message, at),
      );
    });
  }

  /**
   * One commit that brings the library to the current state: every unlocked spec's current version
   * written where it differs, README.md regenerated and the marker written. A locked spec keeps its
   * path and its files as they are (GitHub keeps the last pushed copy), and its README row is built
   * from that copy. An id the marker places but `current` lacks (deleted from Spec Vault) leaves
   * the marker with its files untouched, so it is no longer managed. With `only`, just those ids
   * are written and README.md is left as it is. Returns null when nothing differs.
   */
  reconcile(
    current: VaultChange[],
    locked: Set<string>,
    marker: LibraryMarker,
    at: Date,
    opts: { only?: Set<string> } = {},
  ): Promise<string | null> {
    return this.enqueue(async () => {
      const head = await this.headNow();
      this.tracked = await this.filesAt(head);
      const writes: Record<string, string> = {};
      const deletes = new Set<string>();
      const next = structuredClone(marker); // the caller's marker changes only once the commit lands
      const present = new Set(current.map((c) => c.meta.id));
      for (const id of Object.keys(next.paths))
        if (!present.has(id)) delete next.paths[id];
      const rows: {
        name: string;
        tool: string;
        type: string;
        description: string;
        file: string;
      }[] = [];
      for (const change of current) {
        const meta = change.meta;
        let p: string;
        let rel: string;
        let content: string | null;
        if (locked.has(meta.id)) {
          if (next.paths[meta.id] === undefined) continue; // never pushed: stays off GitHub
          p = next.paths[meta.id];
          rel = libraryRelOf(meta, this.userRootPath);
          // The row describes the copy on GitHub, never a version recorded while locked.
          content = head ? await this.readAt(head, entryFile(p, rel)) : null;
        } else if (opts.only && !opts.only.has(meta.id)) {
          continue;
        } else {
          ({ path: p, rel } = this.place(change, next, writes, deletes));
          content = change.content;
        }
        rows.push({
          name: meta.name,
          tool: meta.tool,
          type:
            meta.tool === 'Markdown'
              ? 'Markdown'
              : (TYPE_LABELS[meta.type] ?? meta.type),
          description:
            meta.format === 'markdown' && content !== null
              ? frontmatterDescription(content)
              : '',
          file: entryFile(p, rel),
        });
      }
      if (!opts.only) writes[README] = renderReadme(rows);
      writes[LIBRARY_MARKER] = serializeMarker(next);
      const d = await this.diff(head, writes, deletes);
      if (d.empty) return adopt(marker, next, null);
      return adopt(
        marker,
        next,
        await this.commit(
          head,
          d.writes,
          d.deletes,
          'Update library index\n',
          at,
        ),
      );
    });
  }

  /**
   * Every path Spec Vault manages: each spec's path with its files, README.md and the marker.
   * Paths of `exclude`d ids (locked specs) are left out, so edits to them on GitHub are kept.
   */
  managedPaths(marker: LibraryMarker, exclude?: Set<string>): Set<string> {
    const out = new Set<string>([README, LIBRARY_MARKER]);
    for (const [id, p] of Object.entries(marker.paths)) {
      if (exclude?.has(id)) continue;
      out.add(p);
      for (const f of this.owned(p)) out.add(f);
    }
    return out;
  }
}

/** Copies next's paths and project names onto the caller's marker (same objects), then returns result. */
function adopt<T>(marker: LibraryMarker, next: LibraryMarker, result: T): T {
  for (const key of ['paths', 'projectNames'] as const) {
    for (const k of Object.keys(marker[key])) delete marker[key][k];
    Object.assign(marker[key], next[key]);
  }
  return result;
}

function renderReadme(
  rows: {
    name: string;
    tool: string;
    type: string;
    description: string;
    file: string;
  }[],
): string {
  const sorted = [...rows].sort(
    (a, b) =>
      a.tool.localeCompare(b.tool, 'en') ||
      a.type.localeCompare(b.type, 'en') ||
      a.name.localeCompare(b.name, 'en'),
  );
  let out =
    '# Spec library\n\nAI tool specs kept by [Spec Vault](https://github.com/3sannasia/spec-vault). This file is generated, so edits to it are replaced.\n\n';
  if (sorted.length === 0) return out + 'No specs yet.\n';
  out +=
    '| Name | Tool | Type | Description | File |\n| --- | --- | --- | --- | --- |\n';
  for (const r of sorted) {
    const link = r.file.split('/').map(encodeURIComponent).join('/');
    out += `| ${cell(r.name)} | ${cell(r.tool)} | ${cell(r.type)} | ${cell(r.description)} | [${cell(r.file)}](${link}) |\n`;
  }
  return out;
}
