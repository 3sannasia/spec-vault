import { readdir, stat } from 'node:fs/promises';
import type { Root } from '../shared/types';
import type { Settings } from './settings';
import { toolSpecsIn } from './sources/folderFiles';

const addedRoot = (p: string): Root => ({
  path: p,
  scope: 'project',
  userAdded: true,
});

/**
 * Folders added before file choices existed: a reachable one where no known tool finds specs
 * gets an empty choice, so its Markdown files are asked about. Code projects stay as they are.
 * Run before the engine starts.
 */
export async function giveOlderFoldersAChoice(
  settings: Settings,
): Promise<void> {
  const choices = settings.folderChoices;
  for (const p of settings.addedFolders) {
    if (choices[p]) continue;
    try {
      if (!(await stat(p)).isDirectory()) continue;
      // toolSpecsIn swallows access errors, so check the folder can be read at all.
      await readdir(p);
      if ((await toolSpecsIn(addedRoot(p))).count > 0) continue;
      await settings.setFolderChoice(p, { included: [], skipped: [] });
    } catch {
      // Unreachable or unreadable: leave it as it is and try again on the next start.
    }
  }
}
