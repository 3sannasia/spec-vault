import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { automaticNote, isMarkdownName } from '../shared/folderFiles';
import { isGithubConnected } from '../shared/githubConnected';
import type {
  AddFolderResult,
  FolderChoice,
  FolderFileList,
  Root,
  GithubState,
  SearchHit,
  SpecSummary,
  SyncStatus,
  UpdateInfo,
  VersionInfo,
} from '../shared/types';
import { installUrl } from './github/config';
import type { GithubSync } from './github/githubSync';
import type { Settings } from './settings';
import { searchSpecs, type SearchItem } from './search';
import { listMarkdown, toolSpecsIn } from './sources/folderFiles';
import { toSummaries } from './summaries';
import type { SyncEngine } from './sync/syncEngine';
import { checkForUpdate, isReleaseUrl } from './update';
import type { Vault } from './vault/vault';

export { toSummaries } from './summaries';

export interface IpcDeps {
  /** null when the vault could not be opened (see `ready`'s vaultError) */
  vault: Vault | null;
  /** null when the vault could not be opened; the engine is never started then */
  engine: SyncEngine | null;
  settings: Settings;
  /** null when GitHub backup could not be set up */
  githubSync: GithubSync | null;
  ready: Promise<{ vaultError: string | null }>;
}

export const OPEN_AT_LOGIN_MENU_ID = 'open-at-login';

const ID_RE = /^[0-9a-f]{16}$/;
const FOLDER_KEY_RE = /^(tool:|type:|project:|projects$|removed$)/;
const DEFAULT_CLOSED_FOLDERS = ['removed'];
const OID_RE = /^[0-9a-f]{40}$/;

function assertId(v: unknown): asserts v is string {
  if (typeof v !== 'string' || !ID_RE.test(v))
    throw new Error('Invalid spec id');
}
function assertOid(v: unknown): asserts v is string {
  if (typeof v !== 'string' || !OID_RE.test(v))
    throw new Error('Invalid version id');
}

/** Opens url in the browser only when it is one of this project's GitHub release pages. */
export async function openReleasePage(url: unknown): Promise<void> {
  if (typeof url !== 'string' || !isReleaseUrl(url))
    throw new Error('Not a Spec Vault release page');
  await shell.openExternal(url);
}

function assertFolderKey(v: unknown): asserts v is string {
  if (typeof v !== 'string' || v.length > 300 || !FOLDER_KEY_RE.test(v))
    throw new Error('Invalid folder');
}
function assertBool(v: unknown): asserts v is boolean {
  if (typeof v !== 'boolean') throw new Error('Invalid value');
}

/**
 * File paths sent from the window for a folder: relative POSIX Markdown paths with no `..`,
 * each one in `listed`. Throws before anything is saved.
 */
function assertChosenPaths(
  v: unknown,
  listed: ReadonlySet<string>,
): asserts v is string[] {
  if (!Array.isArray(v) || v.length > 10_000) throw new Error('Invalid files');
  for (const p of v) {
    if (
      typeof p !== 'string' ||
      p.length === 0 ||
      p.startsWith('/') ||
      p.includes('\\') ||
      p.includes('\0') ||
      path.isAbsolute(p) ||
      p.split('/').some((seg) => seg === '..' || seg === '.' || seg === '') ||
      !isMarkdownName(p) ||
      !listed.has(p)
    )
      throw new Error('Not a file in this folder');
  }
}

const addedRoot = (p: string): Root => ({
  path: p,
  scope: 'project',
  userAdded: true,
});

function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, ...args);
  }
}

function handle(method: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(
    `spec-vault:${method}`,
    (_e: IpcMainInvokeEvent, ...args: unknown[]) => fn(...args),
  );
}

/** Registers the `spec-vault:<method>` channels behind window.specVault. */
export function registerIpc(deps: IpcDeps): void {
  const { vault, engine, settings, githubSync, ready } = deps;
  const needSync = (): GithubSync => {
    if (!githubSync) throw new Error('GitHub backup is not available');
    return githubSync;
  };

  handle('whenReady', () => ready);

  const summarize = async (): Promise<SpecSummary[]> => {
    if (!vault) return [];
    const specs = await vault.listSpecs();
    if (!githubSync) {
      const locked = new Set(settings.lockedSpecs);
      return toSummaries(
        specs,
        {
          statuses: new Map(
            specs.map((m) => [
              m.id,
              locked.has(m.id) ? ('local' as const) : ('none' as const),
            ]),
          ),
          githubUrl: () => null,
          onGithub: () => false,
        },
        settings.addedFolders,
        settings.folderChoices,
      );
    }
    return toSummaries(
      specs,
      {
        statuses: githubSync.syncStatusFor(specs),
        githubUrl: (m) => githubSync.githubUrlFor(m),
        onGithub: (id) => githubSync.onGithub(id),
      },
      settings.addedFolders,
      settings.folderChoices,
    );
  };
  handle('listSpecs', summarize);

  handle('listVersions', async (id): Promise<VersionInfo[]> => {
    assertId(id);
    if (!vault) return [];
    const versions = await vault.listVersions(id);
    return githubSync ? githubSync.markPushed(id, versions) : versions;
  });

  handle('readVersion', async (id, oid): Promise<string> => {
    assertId(id);
    assertOid(oid);
    if (!vault) return '';
    return vault.readVersion(id, oid);
  });

  // Latest versions by vault head: searching again costs nothing until something is saved.
  let versionsCache: {
    oid: string;
    versions: Awaited<ReturnType<Vault['currentVersions']>>;
  } | null = null;
  handle('searchSpecs', async (query): Promise<SearchHit[]> => {
    if (typeof query !== 'string' || query.length > 500)
      throw new Error('Invalid search');
    if (!vault) return [];
    const oid = await vault.headOid();
    if (versionsCache?.oid !== oid)
      versionsCache = { oid, versions: await vault.currentVersions(oid) };
    const { versions } = versionsCache;
    const summaries = new Map(
      (await summarize()).map((s) => [s.id, s] as const),
    );
    const items: SearchItem[] = [];
    for (const v of versions) {
      const summary = summaries.get(v.meta.id);
      if (summary) items.push({ summary, content: v.content, files: v.files });
    }
    // Same order as the list: newest first.
    items.sort((a, b) => (a.summary.updatedAt < b.summary.updatedAt ? 1 : -1));
    return searchSpecs(items, query);
  });

  // Delete from Spec Vault (the x under Deleted): only specs whose original is gone.
  handle('deleteSpecs', async (ids): Promise<void> => {
    if (!Array.isArray(ids) || ids.length === 0)
      throw new Error('Invalid spec ids');
    for (const id of ids) assertId(id);
    if (!vault) throw new Error('Not a deleted spec');
    const byId = new Map((await vault.listSpecs()).map((s) => [s.id, s]));
    for (const id of ids as string[])
      if (!byId.get(id)?.sourceRemoved) throw new Error('Not a deleted spec');
    try {
      for (const id of new Set(ids as string[])) {
        await vault.deleteSpec(id, new Date());
        await settings.forgetSpec(id);
      }
    } finally {
      githubSync?.notifyVaultChanged();
      broadcast('spec-vault:specs-changed');
    }
  });
  handle('pushSpec', async (id): Promise<void> => {
    assertId(id);
    await needSync().pushSpec(id);
  });
  handle('getHistoryPanel', (): { open: boolean; width: number } => ({
    open: settings.historyOpen,
    width: settings.historyWidth,
  }));
  handle('setHistoryPanel', async (p): Promise<void> => {
    if (typeof p !== 'object' || p === null) throw new Error('Invalid value');
    const { open, width } = p as { open?: unknown; width?: unknown };
    if (open !== undefined) assertBool(open);
    if (
      width !== undefined &&
      (typeof width !== 'number' || !Number.isFinite(width))
    )
      throw new Error('Invalid width');
    await settings.setHistoryPanel({ open, width });
  });
  handle('setMinWindowWidth', (px): void => {
    if (typeof px !== 'number' || !Number.isFinite(px))
      throw new Error('Invalid width');
    const w = Math.max(760, Math.round(px));
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.setMinimumSize(w, 440);
    }
  });

  handle('copyText', (text): void => {
    if (typeof text !== 'string') throw new Error('Invalid text');
    clipboard.writeText(text);
  });

  /**
   * Adds a folder to settings and the engine, first saving `choice` when `saveChoice` is set.
   * A failure comes back as a plain message.
   */
  const addPicked = async (
    eng: SyncEngine,
    folder: string,
    choice?: FolderChoice,
    saveChoice = false,
  ): Promise<AddFolderResult> => {
    const wasAdded = settings.addedFolders.includes(folder);
    try {
      if (choice && saveChoice) await settings.setFolderChoice(folder, choice);
      await settings.addFolder(folder);
      const root = choice
        ? { ...addedRoot(folder), choice }
        : addedRoot(folder);
      // Already watched (picked again): give the engine the new choice first.
      if (wasAdded && choice) await eng.setRootChoice(folder, choice);
      const found = await eng.addRoot(root);
      return { added: true, path: folder, found };
    } catch (e) {
      // A folder that was not added before leaves no choice (or half-added state) behind.
      if (!wasAdded) await settings.removeFolder(folder).catch(() => undefined);
      return {
        added: false,
        path: folder,
        error: e instanceof Error ? e.message : String(e),
      };
    }
  };

  const otherAdded = (folder: string) =>
    settings.addedFolders.filter((p) => p !== folder);

  /** The plain folder picked with Add folder, waiting for its files to be chosen. */
  let pendingPick: { path: string; files: Set<string> } | null = null;

  handle('addFolder', async (): Promise<AddFolderResult> => {
    if (!engine) return { added: false };
    const win = BrowserWindow.getFocusedWindow();
    const opts = { properties: ['openDirectory' as const] };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    const folder = res.filePaths[0];
    if (res.canceled || !folder) return { added: false };
    pendingPick = null;
    // Read it once now, so any macOS folder-access prompt appears while the user is here.
    // A failure is not fatal: the engine reports an unreachable folder in its status.
    await readdir(folder).catch(() => undefined);
    // Picked again: keep its saved file choice (if any) untouched and open no list.
    if (settings.addedFolders.includes(folder))
      return addPicked(engine, folder, settings.folderChoices[folder]);
    const root = addedRoot(folder);
    // Code projects are added as before, with no list.
    if ((await toolSpecsIn(root)).count > 0) return addPicked(engine, folder);
    const { files, truncated } = await listMarkdown(root, otherAdded(folder));
    // Nothing to list: added with an empty choice, so later Markdown files are asked about.
    if (files.length === 0)
      return addPicked(engine, folder, { included: [], skipped: [] }, true);
    pendingPick = { path: folder, files: new Set(files) };
    return { added: false, choose: true, path: folder, files, truncated };
  });

  handle(
    'confirmAddFolder',
    async (folder, ticked, unticked): Promise<AddFolderResult> => {
      const pick = pendingPick;
      if (!engine || !pick || folder !== pick.path)
        throw new Error('No folder is waiting to be added');
      assertChosenPaths(ticked, pick.files);
      assertChosenPaths(unticked, pick.files);
      pendingPick = null;
      let choice: FolderChoice;
      try {
        choice = await settings.chooseFiles(pick.path, ticked, unticked);
      } catch (e) {
        return {
          added: false,
          path: pick.path,
          error: e instanceof Error ? e.message : String(e),
        };
      }
      return addPicked(engine, pick.path, choice);
    },
  );

  handle('cancelAddFolder', (): void => {
    pendingPick = null;
  });

  function assertAddedFolder(v: unknown): asserts v is string {
    if (typeof v !== 'string' || !settings.addedFolders.includes(v))
      throw new Error('Not an added folder');
  }

  const confirmRemoveFolder = async (
    folder: string,
  ): Promise<{ removed: boolean }> => {
    if (!engine) return { removed: false };
    const win = BrowserWindow.getFocusedWindow();
    const opts = {
      type: 'question' as const,
      message: `Remove “${path.basename(folder) || folder}”?`,
      detail: `Spec Vault stops watching this folder. Nothing in the folder changes. ${
        githubSync && isGithubConnected(githubSync.state().kind)
          ? 'Its specs move to Deleted, and their history stays on GitHub.'
          : 'Its specs move to Deleted.'
      }`,
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    };
    const res = win
      ? await dialog.showMessageBox(win, opts)
      : await dialog.showMessageBox(opts);
    if (res.response !== 0) return { removed: false };
    try {
      await settings.removeFolder(folder);
      await engine.removeRoot(folder);
    } catch (e) {
      broadcast('spec-vault:remove-failed', folder);
      throw e;
    }
    broadcast('spec-vault:specs-changed');
    return { removed: true };
  };

  handle('removeFolder', async (folder): Promise<{ removed: boolean }> => {
    assertAddedFolder(folder);
    return confirmRemoveFolder(folder);
  });

  /** Listable Markdown files plus included files that still exist, sorted, with their state. */
  const folderFiles = async (folder: string): Promise<FolderFileList> => {
    const root = addedRoot(folder);
    const choice = settings.folderChoices[folder];
    const { files, truncated } = await listMarkdown(root, otherAdded(folder));
    const all = new Set(files);
    for (const p of choice?.included ?? []) {
      if (all.has(p)) continue;
      const exists = await stat(path.join(folder, p)).then(
        (st) => st.isFile(),
        () => false,
      );
      if (exists) all.add(p);
    }
    const included = new Set(choice?.included);
    const skipped = new Set(choice?.skipped);
    const { count, tools } = await toolSpecsIn(root);
    return {
      files: [...all]
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
        .map((p) => ({
          path: p,
          state: included.has(p) ? 'in' : skipped.has(p) ? 'skip' : 'new',
        })),
      hasChoice: choice !== undefined,
      automatic: count > 0 ? automaticNote(count, tools) : null,
      truncated,
    };
  };

  handle('listFolderFiles', async (folder): Promise<FolderFileList> => {
    assertAddedFolder(folder);
    return folderFiles(folder);
  });

  handle('chooseFiles', async (folder, ticked, unticked): Promise<void> => {
    assertAddedFolder(folder);
    if (!engine) throw new Error('Spec Vault is not watching folders');
    const listed = new Set(
      (await folderFiles(folder)).files.map((f) => f.path),
    );
    assertChosenPaths(ticked, listed);
    assertChosenPaths(unticked, listed);
    const choice = await settings.chooseFiles(folder, ticked, unticked);
    await engine.setRootChoice(folder, choice);
    broadcast('spec-vault:specs-changed');
  });

  handle('showFolderMenu', (folder): void => {
    assertAddedFolder(folder);
    const win = BrowserWindow.getFocusedWindow();
    const menu = Menu.buildFromTemplate([
      {
        label: 'Choose Files…',
        click: () => {
          if (win && !win.isDestroyed())
            win.webContents.send('spec-vault:choose-files', folder);
          else broadcast('spec-vault:choose-files', folder);
        },
      },
      {
        label: 'Remove Folder…',
        click: () => void confirmRemoveFolder(folder).catch(() => undefined),
      },
    ]);
    if (win) menu.popup({ window: win });
    else menu.popup();
  });

  handle('getStatus', async (): Promise<SyncStatus> => {
    if (engine) return engine.status();
    const { vaultError } = await ready;
    return {
      state: 'error',
      problems: vaultError ? [vaultError] : [],
      unreachable: [],
      addedFolders: [],
      lastSavedAt: null,
      newFiles: [],
    };
  });

  handle(
    'getOpenAtLogin',
    (): boolean => app.getLoginItemSettings().openAtLogin,
  );

  handle('setOpenAtLogin', (on): void => {
    if (typeof on !== 'boolean') throw new Error('Invalid value');
    app.setLoginItemSettings({ openAtLogin: on });
    const item = Menu.getApplicationMenu()?.getMenuItemById(
      OPEN_AT_LOGIN_MENU_ID,
    );
    if (item) item.checked = on;
  });

  handle(
    'checkForUpdate',
    (): Promise<UpdateInfo> => checkForUpdate(app.getVersion()),
  );

  handle('openReleasePage', (url) => openReleasePage(url));

  handle(
    'getGithubState',
    (): GithubState =>
      githubSync
        ? githubSync.state()
        : { kind: 'disconnected', deviceSignIn: false },
  );
  handle('beginDeviceSignIn', () => needSync().beginDeviceSignIn());
  handle('useToken', (token, repoUrl) => {
    if (
      typeof token !== 'string' ||
      token.length === 0 ||
      token.length > 255 ||
      /\s/.test(token)
    ) {
      throw new Error('That token does not look right');
    }
    if (typeof repoUrl !== 'string' || repoUrl.length > 500)
      throw new Error('Invalid repository link');
    return needSync().useToken(token, repoUrl);
  });
  handle('installDone', () => needSync().installDone());
  handle('chooseRepo', (fullName) => {
    if (typeof fullName !== 'string' || fullName.length > 300)
      throw new Error('Invalid repository');
    return needSync().chooseRepo(fullName);
  });
  handle('confirmTakeover', () => needSync().confirmTakeover());
  handle('cancelConnect', () => needSync().cancelConnect());
  handle('disconnectGithub', () => needSync().disconnect());
  handle('pushNow', () => needSync().pushNow());
  handle('useMacVersion', () => needSync().useMacVersion());

  handle('setLocked', async (id, locked): Promise<void> => {
    assertId(id);
    assertBool(locked);
    if (githubSync) await githubSync.setLocked(id, locked);
    else {
      await settings.setLocked(id, locked);
      broadcast('spec-vault:specs-changed');
    }
  });

  handle(
    'getClosedFolders',
    (): string[] => settings.closedFolders ?? [...DEFAULT_CLOSED_FOLDERS],
  );
  handle('setFolderOpen', async (key, open): Promise<void> => {
    assertFolderKey(key);
    assertBool(open);
    await settings.setFolderOpen(key, open);
  });
  handle('getSidebarWidth', (): number => settings.sidebarWidth);
  handle('setSidebarWidth', async (px): Promise<void> => {
    if (typeof px !== 'number' || !Number.isFinite(px))
      throw new Error('Invalid width');
    await settings.setSidebarWidth(px);
  });

  handle('openOnGitHub', async (id): Promise<void> => {
    assertId(id);
    const htmlUrl = settings.github?.htmlUrl;
    if (!vault || !githubSync || !htmlUrl)
      throw new Error('Not connected to GitHub');
    const spec = (await vault.listSpecs()).find((s) => s.id === id);
    const url = spec ? githubSync.githubUrlFor(spec) : null;
    if (!url || !url.startsWith(`${htmlUrl}/blob/main/`))
      throw new Error('Not a page in the connected repository');
    await shell.openExternal(url);
  });

  handle('openExternalGithub', async (kind): Promise<void> => {
    const pages: Record<string, string> = {
      'new-repo': 'https://github.com/new',
      device: 'https://github.com/login/device',
      install: installUrl(),
    };
    // The connected repo's page, only while one is connected and only on github.com.
    const repoUrl = settings.github?.htmlUrl;
    if (repoUrl && /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+$/.test(repoUrl))
      pages.repo = repoUrl;
    const url =
      typeof kind === 'string' && Object.hasOwn(pages, kind)
        ? pages[kind]
        : undefined;
    if (!url) throw new Error('Not an allowed page');
    await shell.openExternal(url);
  });

  githubSync?.on('statuses', () => broadcast('spec-vault:specs-changed'));
  githubSync?.on('state', (s: GithubState) =>
    broadcast('spec-vault:github-state', s),
  );
  engine?.on('specs-changed', () => broadcast('spec-vault:specs-changed'));
  engine?.on('status', (s: SyncStatus) => broadcast('spec-vault:status', s));
}
