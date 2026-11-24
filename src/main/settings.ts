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

  /** Adds a folder (once) and saves. The folder is kept only once the file is written. */
  addFolder(folder: string): Promise<void> {
    const run = this.queue.then(async () => {
      if (this.data.addedFolders.includes(folder)) return;
      const next: SettingsData = { addedFolders: [...this.data.addedFolders, folder] };
      await this.write(next);
      this.data = next;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(data: SettingsData): Promise<void> {
    const dir = path.dirname(this.file);
    await mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `.${path.basename(this.file)}.${process.pid}.${this.counter++}.tmp`);
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n');
    await rename(tmp, this.file);
  }
}
