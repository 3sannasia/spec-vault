import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

type Seen = Record<string, string>;

function parseSeen(raw: string): Seen {
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data))
      return {};
    const seen = (data as { seen?: unknown }).seen;
    if (typeof seen !== 'object' || seen === null || Array.isArray(seen))
      return {};
    const out: Seen = {};
    for (const [k, v] of Object.entries(seen)) {
      if (typeof v !== 'string') return {};
      out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export class ReadState {
  private queue: Promise<void> = Promise.resolve();
  private counter = 0;

  private constructor(
    private readonly file: string,
    private seen: Seen,
  ) {}

  static async load(file: string): Promise<ReadState> {
    let raw = '';
    try {
      raw = await readFile(file, 'utf8');
    } catch {
      return new ReadState(file, {});
    }
    return new ReadState(file, parseSeen(raw));
  }

  isUnread(id: string, contentHash: string): boolean {
    return this.seen[id] !== contentHash;
  }

  markSeen(id: string, contentHash: string): Promise<void> {
    return this.markAllSeen([{ id, contentHash }]);
  }

  markAllSeen(entries: { id: string; contentHash: string }[]): Promise<void> {
    for (const e of entries) this.seen[e.id] = e.contentHash;
    const run = this.queue.then(() => this.write());
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(): Promise<void> {
    const dir = path.dirname(this.file);
    await mkdir(dir, { recursive: true });
    const tmp = path.join(
      dir,
      `.${path.basename(this.file)}.${process.pid}.${this.counter++}.tmp`,
    );
    await writeFile(tmp, JSON.stringify({ seen: this.seen }, null, 2) + '\n');
    await rename(tmp, this.file);
  }
}
