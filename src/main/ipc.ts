import { readdir } from 'node:fs/promises';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell, type IpcMainInvokeEvent } from 'electron';
import type { AddFolderResult, SpecSummary, SyncStatus, UpdateInfo, VersionInfo } from '../shared/types';
import type { Settings } from './settings';
import type { ReadState } from './state/readState';
import { toSummaries } from './summaries';
import type { SyncEngine } from './sync/syncEngine';
import { checkForUpdate, isReleaseUrl } from './update';
import type { Vault } from './vault/vault';

export { toSummaries } from './summaries';

export interface IpcDeps {
  /** null when the vault could not be opened (see `ready`'s vaultError) */
  vault: Vault | null;
  readState: ReadState;
  /** null when the vault could not be opened; the engine is never started then */
  engine: SyncEngine | null;
  settings: Settings;
  ready: Promise<{ vaultError: string | null }>;
}

export const OPEN_AT_LOGIN_MENU_ID = 'open-at-login';

const ID_RE = /^[0-9a-f]{16}$/;
const OID_RE = /^[0-9a-f]{40}$/;

function assertId(v: unknown): asserts v is string {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new Error('Invalid spec id');
}
function assertOid(v: unknown): asserts v is string {
  if (typeof v !== 'string' || !OID_RE.test(v)) throw new Error('Invalid version id');
}

/** Opens url in the browser only when it is one of this project's GitHub release pages. */
export async function openReleasePage(url: unknown): Promise<void> {
  if (typeof url !== 'string' || !isReleaseUrl(url)) throw new Error('Not a Spec Vault release page');
  await shell.openExternal(url);
}

function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, ...args);
  }
}

function handle(method: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(`spec-vault:${method}`, (_e: IpcMainInvokeEvent, ...args: unknown[]) => fn(...args));
}

/** Registers the `spec-vault:<method>` channels behind window.specVault. */
export function registerIpc(deps: IpcDeps): void {
  const { vault, readState, engine, settings, ready } = deps;

  handle('whenReady', () => ready);

  handle('listSpecs', async (): Promise<SpecSummary[]> => {
    if (!vault) return [];
    return toSummaries(await vault.listSpecs(), readState);
  });

  handle('listVersions', async (id): Promise<VersionInfo[]> => {
    assertId(id);
    if (!vault) return [];
    return vault.listVersions(id);
  });

  handle('readVersion', async (id, oid): Promise<string> => {
    assertId(id);
    assertOid(oid);
    if (!vault) return '';
    return vault.readVersion(id, oid);
  });

  handle('markOpened', async (id): Promise<void> => {
    assertId(id);
    if (!vault) return;
    const spec = (await vault.listSpecs()).find((s) => s.id === id);
    if (spec) await readState.markSeen(id, spec.contentHash);
  });

  handle('copyText', (text): void => {
    if (typeof text !== 'string') throw new Error('Invalid text');
    clipboard.writeText(text);
  });

  handle('addFolder', async (): Promise<AddFolderResult> => {
    if (!engine) return { added: false };
    const win = BrowserWindow.getFocusedWindow();
    const opts = { properties: ['openDirectory' as const] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const folder = res.filePaths[0];
    if (res.canceled || !folder) return { added: false };
    // Read it once now, so any macOS folder-access prompt appears while the user is here.
    // A failure is not fatal: the engine reports an unreachable folder in its status.
    await readdir(folder).catch(() => undefined);
    try {
      await settings.addFolder(folder);
      const found = await engine.addRoot({ path: folder, scope: 'project', userAdded: true });
      return { added: true, path: folder, found };
    } catch (e) {
      return { added: false, path: folder, error: e instanceof Error ? e.message : String(e) };
    }
  });

  handle('getStatus', async (): Promise<SyncStatus> => {
    if (engine) return engine.status();
    const { vaultError } = await ready;
    return { state: 'error', problems: vaultError ? [vaultError] : [], lastSavedAt: null };
  });

  handle('getOpenAtLogin', (): boolean => app.getLoginItemSettings().openAtLogin);

  handle('setOpenAtLogin', (on): void => {
    if (typeof on !== 'boolean') throw new Error('Invalid value');
    app.setLoginItemSettings({ openAtLogin: on });
    const item = Menu.getApplicationMenu()?.getMenuItemById(OPEN_AT_LOGIN_MENU_ID);
    if (item) item.checked = on;
  });

  handle('checkForUpdate', (): Promise<UpdateInfo> => checkForUpdate(app.getVersion()));

  handle('openReleasePage', (url) => openReleasePage(url));

  engine?.on('specs-changed', () => broadcast('spec-vault:specs-changed'));
  engine?.on('status', (s: SyncStatus) => broadcast('spec-vault:status', s));
}
