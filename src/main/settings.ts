import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

interface SettingsData {
  addedFolders: string[];
}

function parse(raw: string): SettingsData {
  try {
    const data: unknown = JSON.parse(raw);
    const folders = (data as { addedFolders?: unknown } | null)?.addedFolders;
    if (!Array.isArray(folders)) return { addedFolders: [] };
    return { addedFolders: folders.filter((f): f is string => typeof f === 'string') };
  } catch {
    return { addedFolders: [] };
  }
}

/** App settings stored as JSON in userData/settings.json. */
export class Settings {
  private queue: Promise<void> = Promise.resolve();
  private counter = 0;

  private constructor(
    private readonly file: string,
    private data: SettingsData,
  ) {}

  static async load(file: string): Promise<Settings> {
    let raw = '';
    try {
      raw = await readFile(file, 'utf8');
    } catch {
      return new Settings(file, { addedFolders: [] });
    }
    return new Settings(file, parse(raw));
  }

  get addedFolders(): string[] {
    return [...this.data.addedFolders];
  }

  /** Adds a folder (once) and saves. */
  addFolder(folder: string): Promise<void> {
    if (this.data.addedFolders.includes(folder)) return this.queue;
    this.data.addedFolders.push(folder);
    const run = this.queue.then(() => this.write());
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(): Promise<void> {
    const dir = path.dirname(this.file);
    await mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `.${path.basename(this.file)}.${process.pid}.${this.counter++}.tmp`);
    await writeFile(tmp, JSON.stringify(this.data, null, 2) + '\n');
    await rename(tmp, this.file);
  }
}
