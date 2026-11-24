import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import git from 'isomorphic-git';
import type { FoundSpec, SpecFormat, StoredSpec, VersionInfo } from '../../shared/types';

export class VaultConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultConflictError';
  }
}

const MARKER = '.specvault';
const MARKER_CONTENT = 'spec-vault 1\n';
const README =
  'This folder is a Spec Vault. It keeps a version history of your AI tool spec files in a local git repository. It is managed by the Spec Vault app, so please do not edit it by hand.\n';
const AUTHOR = { name: 'Spec Vault', email: 'spec-vault@localhost' };
const EXT: Record<SpecFormat, string> = { markdown: 'md', toml: 'toml', json: 'json' };

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export class Vault {
  private tail: Promise<unknown> = Promise.resolve();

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
    if (entries && entries.includes(MARKER)) return new Vault(dir, false);
    if (entries && entries.length > 0) {
      throw new VaultConflictError(`${dir} already exists and is not a Spec Vault`);
    }
    await mkdir(dir, { recursive: true });
    await git.init({ fs, dir, defaultBranch: 'main' });
    await writeFile(path.join(dir, MARKER), MARKER_CONTENT);
    await writeFile(path.join(dir, 'README.md'), README);
    await git.add({ fs, dir, filepath: MARKER });
    await git.add({ fs, dir, filepath: 'README.md' });
    await git.commit({ fs, dir, message: 'Create vault', author: AUTHOR, ref: 'refs/heads/main' });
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
      return JSON.parse(await readFile(path.join(this.specDir(id), 'meta.json'), 'utf8')) as StoredSpec;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  private async commit(files: string[], message: string, at: Date): Promise<string> {
    for (const filepath of files) await git.add({ fs, dir: this.dir, filepath });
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

  save(input: { spec: FoundSpec; content: string; secretsHidden: boolean; at: Date }): Promise<string | null> {
    const { spec, content, secretsHidden, at } = input;
    return this.enqueue(async () => {
      const iso = at.toISOString(); // throws on an invalid date, before anything is written
      const hash = sha256(content);
      const prev = await this.readMeta(spec.id);
      if (prev && prev.contentHash === hash) return null;
      const rel = `specs/${spec.id}`;
      const specFile = `spec.${EXT[spec.format]}`;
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
        secretsHidden,
        updatedAt: iso,
        contentHash: hash,
      };
      await mkdir(this.specDir(spec.id), { recursive: true });
      await writeFile(path.join(this.specDir(spec.id), specFile), content);
      await writeFile(path.join(this.specDir(spec.id), 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
      const label = prev ? `Updated in ${spec.tool}` : `Added from ${spec.tool}`;
      return this.commit([`${rel}/${specFile}`, `${rel}/meta.json`], `${label}\n\nspec: ${spec.id}\n`, at);
    });
  }

  setSourceRemoved(id: string, removed: boolean, at: Date): Promise<void> {
    return this.enqueue(async () => {
      at.toISOString();
      const meta = await this.readMeta(id);
      if (!meta || meta.sourceRemoved === removed) return;
      meta.sourceRemoved = removed;
      await writeFile(path.join(this.specDir(id), 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
      const label = removed ? 'Source removed' : 'Source restored';
      await this.commit([`specs/${id}/meta.json`], `${label}\n\nspec: ${id}\n`, at);
    });
  }

  listSpecs(): Promise<StoredSpec[]> {
    return this.enqueue(async () => {
      let ids: string[];
      try {
        ids = await readdir(path.join(this.dir, 'specs'));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw e;
      }
      const metas = await Promise.all(ids.map((id) => this.readMeta(id)));
      return metas.filter((m): m is StoredSpec => m !== null);
    });
  }

  listVersions(id: string): Promise<VersionInfo[]> {
    return this.enqueue(async () => {
      const meta = await this.readMeta(id);
      if (!meta) return [];
      const commits = await git.log({
        fs,
        dir: this.dir,
        ref: 'refs/heads/main',
        filepath: `specs/${id}/spec.${EXT[meta.format]}`,
      });
      return commits.map((c) => ({
        oid: c.oid,
        label: c.commit.message.split('\n')[0],
        at: new Date(c.commit.committer.timestamp * 1000).toISOString(),
      }));
    });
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
}
