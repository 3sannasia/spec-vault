import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  mkdir,
  readdir,
  readFile,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import git, { type ReadCommitResult } from 'isomorphic-git';
import type {
  FoundSpec,
  SkippedFile,
  SpecFormat,
  StoredSpec,
  VersionInfo,
} from '../../shared/types';

/** Refuses a Date that holds no time (new Date(NaN)), so no commit gets a broken time. */
function assertValidDate(at: Date): void {
  if (!(at instanceof Date) || Number.isNaN(at.getTime()))
    throw new RangeError('Invalid date');
}

export class VaultConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultConflictError';
  }
}

const MARKER = '.specvault';
const DELETED = 'Deleted from Spec Vault';
/** Commits that change a spec's folder without being one of its versions. */
const NOT_A_VERSION = /^(Source (removed|restored)|Deleted from Spec Vault)\n/;
const MARKER_CONTENT = 'spec-vault 1\n';
const README =
  'This folder is a Spec Vault. It keeps a version history of your AI tool spec files in a local git repository. It is managed by the Spec Vault app, so please do not edit it by hand.\n';
const AUTHOR = { name: 'Spec Vault', email: 'spec-vault@localhost' };
const EXT: Record<SpecFormat, string> = {
  markdown: 'md',
  toml: 'toml',
  json: 'json',
};

/**
 * Hash of everything a version holds: content, then each file in sorted order, then the skipped
 * list. With no files and nothing skipped it is exactly v1's sha256(content), so v1 specs stay unchanged.
 */
function hashVersion(
  content: string,
  files: Record<string, string>,
  skipped: SkippedFile[],
): string {
  const h = createHash('sha256').update(content);
  for (const p of Object.keys(files).sort()) h.update(`\0${p}\0${files[p]}`);
  if (skipped.length > 0) h.update(`\0skipped\0${JSON.stringify(skipped)}`);
  return h.digest('hex');
}

/** v1 records lack some fields. */
function normalizeMeta(m: StoredSpec): StoredSpec {
  return {
    ...m,
    files: m.files ?? [],
    skipped: m.skipped ?? [],
    alsoUsedBy: m.alsoUsedBy ?? [],
  };
}

/** One version of one spec as of a vault commit, for replaying history into the library. */
export interface VaultChange {
  oid: string;
  at: string;
  meta: StoredSpec;
  content: string;
  files: Record<string, string>;
}

export class Vault {
  private tail: Promise<unknown> = Promise.resolve();
  /** Spec ids whose meta.json could not be read by the last listSpecs(). */
  private unreadable: string[] = [];

  private constructor(
    private readonly dir: string,
    readonly isNew: boolean,
  ) {}

  static async open(dir: string): Promise<Vault> {
    let entries: string[] | null = null;
    try {
      entries = await readdir(dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    if (entries && entries.includes(MARKER)) {
      try {
        await git.resolveRef({ fs, dir, ref: 'refs/heads/main' });
      } catch {
        throw new Error(
          `${dir} is a Spec Vault but its history (.git) is missing or damaged`,
        );
      }
      return new Vault(dir, false);
    }
    if (entries && entries.length > 0) {
      throw new VaultConflictError(
        `${dir} already exists and is not a Spec Vault`,
      );
    }
    await mkdir(dir, { recursive: true });
    await git.init({ fs, dir, defaultBranch: 'main' });
    await writeFile(path.join(dir, MARKER), MARKER_CONTENT);
    await writeFile(path.join(dir, 'README.md'), README);
    await git.add({ fs, dir, filepath: MARKER });
    await git.add({ fs, dir, filepath: 'README.md' });
    await git.commit({
      fs,
      dir,
      message: 'Create vault',
      author: AUTHOR,
      ref: 'refs/heads/main',
    });
    return new Vault(dir, true);
  }

  /** Runs fn after all earlier operations; a failure does not block later ones. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private specDir(id: string) {
    return path.join(this.dir, 'specs', id);
  }

  private async readMeta(id: string): Promise<StoredSpec | null> {
    try {
      return normalizeMeta(
        JSON.parse(
          await readFile(path.join(this.specDir(id), 'meta.json'), 'utf8'),
        ) as StoredSpec,
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  /** meta.json as of the last commit: what a save is compared with, so a failed commit is retried. */
  private async readCommittedMeta(id: string): Promise<StoredSpec | null> {
    try {
      const oid = await git.resolveRef({
        fs,
        dir: this.dir,
        ref: 'refs/heads/main',
      });
      const { blob } = await git.readBlob({
        fs,
        dir: this.dir,
        oid,
        filepath: `specs/${id}/meta.json`,
      });
      return normalizeMeta(
        JSON.parse(new TextDecoder().decode(blob)) as StoredSpec,
      );
    } catch (e) {
      if (
        (e as { code?: string }).code === 'NotFoundError' ||
        e instanceof SyntaxError
      )
        return null;
      throw e;
    }
  }

  /**
   * Writes files (vault-relative path → content) and commits them. If anything fails, the
   * files and their index entries go back to how they were, so nothing half-done is shown by
   * listSpecs or swept into the next commit, and the caller can simply retry.
   */
  private async writeAndCommit(
    files: Record<string, string>,
    message: string,
    at: Date,
    deletes: string[] = [],
  ): Promise<string> {
    const paths = [...Object.keys(files), ...deletes];
    const before = new Map<string, string | null>();
    for (const rel of paths) {
      try {
        before.set(rel, await readFile(path.join(this.dir, rel), 'utf8'));
      } catch {
        before.set(rel, null);
      }
    }
    try {
      for (const rel of Object.keys(files)) {
        await mkdir(path.dirname(path.join(this.dir, rel)), {
          recursive: true,
        });
        await writeFile(path.join(this.dir, rel), files[rel]);
      }
      for (const rel of deletes)
        await unlink(path.join(this.dir, rel)).catch(() => undefined);
      return await this.commit(Object.keys(files), deletes, message, at);
    } catch (e) {
      for (const rel of paths) {
        const old = before.get(rel);
        await git
          .resetIndex({ fs, dir: this.dir, filepath: rel })
          .catch(() => undefined);
        if (old === null || old === undefined)
          await unlink(path.join(this.dir, rel)).catch(() => undefined);
        else {
          await mkdir(path.dirname(path.join(this.dir, rel)), {
            recursive: true,
          }).catch(() => undefined);
          await writeFile(path.join(this.dir, rel), old).catch(() => undefined);
        }
      }
      throw e;
    }
  }

  private async commit(
    files: string[],
    deletes: string[],
    message: string,
    at: Date,
  ): Promise<string> {
    for (const filepath of files)
      await git.add({ fs, dir: this.dir, filepath });
    for (const filepath of deletes)
      await git.remove({ fs, dir: this.dir, filepath });
    const timestamp = Math.floor(at.getTime() / 1000);
    return git.commit({
      fs,
      dir: this.dir,
      message,
      ref: 'refs/heads/main',
      author: { ...AUTHOR, timestamp },
      committer: { ...AUTHOR, timestamp },
    });
  }

  save(input: {
    spec: FoundSpec;
    content: string;
    files?: Record<string, string>;
    skipped?: SkippedFile[];
    at: Date;
  }): Promise<string | null> {
    const { spec, content, at } = input;
    const files = input.files ?? {};
    const skipped = input.skipped ?? [];
    return this.enqueue(async () => {
      const iso = at.toISOString(); // throws on an invalid date, before anything is written
      const hash = hashVersion(content, files, skipped);
      const filePaths = Object.keys(files).sort();
      const rel = `specs/${spec.id}`;
      const specFile = `spec.${EXT[spec.format]}`;
      const metaPath = path.join(this.specDir(spec.id), 'meta.json');
      const prev = await this.readCommittedMeta(spec.id);
      this.unreadable = this.unreadable.filter((x) => x !== spec.id); // this save rewrites the record
      if (prev && prev.contentHash === hash) {
        // Already committed. Repair a damaged working copy of the record, if any.
        const working = await this.readMeta(spec.id).catch(() => null);
        if (working?.contentHash !== hash) {
          await mkdir(this.specDir(spec.id), { recursive: true });
          await writeFile(path.join(this.specDir(spec.id), specFile), content);
          for (const p of filePaths) {
            await mkdir(
              path.dirname(path.join(this.specDir(spec.id), 'files', p)),
              { recursive: true },
            );
            await writeFile(
              path.join(this.specDir(spec.id), 'files', p),
              files[p],
            );
          }
          await writeFile(metaPath, JSON.stringify(prev, null, 2) + '\n');
        }
        return null;
      }
      const meta: StoredSpec = {
        id: spec.id,
        name: spec.name,
        type: spec.type,
        tool: spec.tool,
        format: spec.format,
        sourcePath: spec.sourcePath,
        resolvedPath: spec.resolvedPath,
        rootPath: spec.rootPath,
        sourceRemoved: false,
        updatedAt: iso,
        contentHash: hash,
        alsoUsedBy: spec.alsoUsedBy,
        libraryRel: spec.libraryRel,
        files: filePaths,
        skipped,
      };
      const label = prev
        ? `Updated in ${spec.tool}`
        : `Added from ${spec.tool}`;
      const toWrite: Record<string, string> = {
        [`${rel}/${specFile}`]: content,
        [`${rel}/meta.json`]: JSON.stringify(meta, null, 2) + '\n',
      };
      for (const p of filePaths) toWrite[`${rel}/files/${p}`] = files[p];
      const gone = (prev?.files ?? [])
        .filter((p) => !(p in files))
        .map((p) => `${rel}/files/${p}`);
      return this.writeAndCommit(
        toWrite,
        `${label}\n\nspec: ${spec.id}\n`,
        at,
        gone,
      );
    });
  }

  setSourceRemoved(id: string, removed: boolean, at: Date): Promise<void> {
    return this.enqueue(async () => {
      assertValidDate(at); // before anything is written
      const meta = await this.readCommittedMeta(id);
      if (!meta || meta.sourceRemoved === removed) return;
      meta.sourceRemoved = removed;
      const label = removed ? 'Source removed' : 'Source restored';
      await this.writeAndCommit(
        { [`specs/${id}/meta.json`]: JSON.stringify(meta, null, 2) + '\n' },
        `${label}\n\nspec: ${id}\n`,
        at,
      );
    });
  }

  /**
   * Delete from Spec Vault: removes specs/<id>/ in one commit. The earlier versions stay in the
   * vault's git history, so a later save of the same id shows them again.
   */
  deleteSpec(id: string, at: Date): Promise<void> {
    return this.enqueue(async () => {
      assertValidDate(at); // before anything is written
      const head = await git.resolveRef({
        fs,
        dir: this.dir,
        ref: 'refs/heads/main',
      });
      const prefix = `specs/${id}/`;
      const gone = (
        await git.listFiles({ fs, dir: this.dir, ref: head })
      ).filter((f) => f.startsWith(prefix));
      if (gone.length === 0) return;
      await this.writeAndCommit({}, `${DELETED}\n\nspec: ${id}\n`, at, gone);
      await rm(this.specDir(id), { recursive: true, force: true });
      this.unreadable = this.unreadable.filter((x) => x !== id);
    });
  }

  listSpecs(): Promise<StoredSpec[]> {
    return this.enqueue(async () => {
      let ids: string[];
      try {
        const entries = await readdir(path.join(this.dir, 'specs'), {
          withFileTypes: true,
        });
        ids = entries.filter((e) => e.isDirectory()).map((e) => e.name); // never .DS_Store and the like
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw e;
      }
      const unreadable: string[] = [];
      const metas = await Promise.all(
        ids.map((id) =>
          this.readMeta(id).catch(() => {
            unreadable.push(id); // corrupt or unreadable: skip it, the next save repairs it
            return null;
          }),
        ),
      );
      this.unreadable = unreadable.sort();
      return metas.filter((m): m is StoredSpec => m !== null);
    });
  }

  /** Spec ids skipped by the last listSpecs() because their meta.json could not be read. */
  unreadableSpecs(): string[] {
    return [...this.unreadable];
  }

  listVersions(id: string): Promise<VersionInfo[]> {
    return this.enqueue(async () => {
      const meta = await this.readMeta(id);
      if (!meta) return [];
      const commits = await this.folderLog(id);
      // The folder also changes when only its source-removed flag does; that is not a version.
      return commits
        .filter((c) => !NOT_A_VERSION.test(c.commit.message))
        .map((c) => ({
          oid: c.oid,
          label: c.commit.message.split('\n')[0],
          at: new Date(c.commit.committer.timestamp * 1000).toISOString(),
          pushed: false, // the vault doesn't know; GithubSync.markPushed sets it
        }));
    });
  }

  /**
   * Commits that touched specs/<id>, newest first. git's path log stops where the folder was
   * deleted from Spec Vault, so it continues below each such deletion.
   */
  private async folderLog(id: string): Promise<ReadCommitResult[]> {
    const dir = this.dir;
    const filepath = `specs/${id}`;
    let all: ReadCommitResult[] | null = null;
    const out: ReadCommitResult[] = [];
    let ref = 'refs/heads/main';
    let searched = -1; // index in `all` already looked past
    for (;;) {
      out.push(...(await git.log({ fs, dir, ref, filepath })));
      all ??= await git.log({ fs, dir, ref: 'refs/heads/main' });
      const last = out.length
        ? all.findIndex((c) => c.oid === out[out.length - 1].oid)
        : -1;
      const from = Math.max(last, searched) + 1;
      const k = all.findIndex(
        (c, i) =>
          i >= from &&
          c.commit.message.startsWith(`${DELETED}\n`) &&
          c.commit.message.includes(`\nspec: ${id}\n`),
      );
      if (k < 0 || all[k].commit.parent.length === 0) return out;
      searched = k;
      ref = all[k].commit.parent[0];
    }
  }

  readVersion(id: string, oid: string): Promise<string> {
    return this.enqueue(async () => {
      const meta = await this.readMeta(id);
      if (!meta) throw new Error(`Unknown spec ${id}`);
      const { blob } = await git.readBlob({
        fs,
        dir: this.dir,
        oid,
        filepath: `specs/${id}/spec.${EXT[meta.format]}`,
      });
      return new TextDecoder().decode(blob);
    });
  }

  /** A version's main content and supporting files (a skill's other files; empty otherwise). */
  readVersionFiles(
    id: string,
    oid: string,
  ): Promise<{ content: string; files: Record<string, string> }> {
    return this.enqueue(async () => {
      const listed = await git.listFiles({ fs, dir: this.dir, ref: oid });
      const { content, files } = await this.versionAt(oid, id, listed);
      return { content, files };
    });
  }

  headOid(): Promise<string> {
    return this.enqueue(() =>
      git.resolveRef({ fs, dir: this.dir, ref: 'refs/heads/main' }),
    );
  }

  /** Every commit's position in the history, oldest = 0. */
  commitOrder(): Promise<Map<string, number>> {
    return this.enqueue(async () => {
      const newestFirst = await git.log({
        fs,
        dir: this.dir,
        ref: 'refs/heads/main',
      });
      const n = newestFirst.length;
      return new Map(newestFirst.map((c, i) => [c.oid, n - 1 - i]));
    });
  }

  /** Every version commit after oid (oldest first); null means all history. */
  changesSince(oid: string | null): Promise<VaultChange[]> {
    return this.enqueue(async () => {
      const dir = this.dir;
      const newestFirst = await git.log({ fs, dir, ref: 'refs/heads/main' });
      let commits = newestFirst;
      if (oid !== null) {
        const at = newestFirst.findIndex((c) => c.oid === oid);
        if (at < 0) throw new Error(`vault history does not contain ${oid}`);
        commits = newestFirst.slice(0, at);
      }
      const changes: VaultChange[] = [];
      for (const c of commits.reverse()) {
        const id = /^spec: (\S+)$/m.exec(c.commit.message)?.[1];
        if (!id || c.commit.message.startsWith(`${DELETED}\n`)) continue;
        const listed = await git.listFiles({ fs, dir, ref: c.oid });
        const at = new Date(c.commit.committer.timestamp * 1000).toISOString();
        changes.push({ ...(await this.versionAt(c.oid, id, listed)), at });
      }
      return changes;
    });
  }

  /** Every stored spec's version as of oid (default: the head), with at = meta.updatedAt. */
  currentVersions(oid?: string): Promise<VaultChange[]> {
    return this.enqueue(async () => {
      const ref =
        oid ??
        (await git.resolveRef({ fs, dir: this.dir, ref: 'refs/heads/main' }));
      const listed = await git.listFiles({ fs, dir: this.dir, ref });
      const ids = listed
        .map((f) => /^specs\/([^/]+)\/meta\.json$/.exec(f)?.[1])
        .filter((x): x is string => !!x);
      const out: VaultChange[] = [];
      for (const id of ids.sort()) {
        const v = await this.versionAt(ref, id, listed);
        out.push({ ...v, at: v.meta.updatedAt });
      }
      return out;
    });
  }

  /** One spec's stored version at commit oid; `listed` is that commit's file list. */
  private async versionAt(
    oid: string,
    id: string,
    listed: string[],
  ): Promise<Omit<VaultChange, 'at'>> {
    const dir = this.dir;
    const dec = new TextDecoder();
    const read = async (filepath: string) =>
      dec.decode((await git.readBlob({ fs, dir, oid, filepath })).blob);
    const meta = normalizeMeta(
      JSON.parse(await read(`specs/${id}/meta.json`)) as StoredSpec,
    );
    const content = await read(`specs/${id}/spec.${EXT[meta.format]}`);
    const prefix = `specs/${id}/files/`;
    const files: Record<string, string> = {};
    for (const f of listed)
      if (f.startsWith(prefix)) files[f.slice(prefix.length)] = await read(f);
    return { oid, meta, content, files };
  }
}
