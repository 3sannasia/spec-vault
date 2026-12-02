import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  safeStorage,
  type MessageBoxOptions,
} from 'electron';
import type { Root } from '../shared/types';
import { giveOlderFoldersAChoice } from './folderChoices';
import { GithubSync } from './github/githubSync';
import { TokenStore } from './github/tokenStore';
import { OPEN_AT_LOGIN_MENU_ID, openReleasePage, registerIpc } from './ipc';
import { Library } from './library/library';
import { Settings } from './settings';
import { userRoot } from './sources/toolPaths';
import { SyncEngine } from './sync/syncEngine';
import { checkForUpdate } from './update';
import { applyUserDataOverride } from './userDataOverride';
import { Vault, VaultConflictError } from './vault/vault';

const VAULT_CONFLICT_MESSAGE =
  "A folder named SpecVault already exists in your home folder and isn't a Spec Vault. Rename or move it, then reopen Spec Vault.";

let mainWindow: BrowserWindow | null = null;
let engine: SyncEngine | null = null;
let githubSync: GithubSync | null = null;
let quitting = false;
let booted = false;

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 440,
    title: 'Spec Vault',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // The renderer only shows our own page: no navigation, no new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Closing the window hides it; the app keeps syncing until Cmd+Q.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    void win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    // Developers opt in with SPEC_VAULT_DEVTOOLS=1, so `npm start` opens just the app window.
    if (process.env.SPEC_VAULT_DEVTOOLS === '1') win.webContents.openDevTools();
  } else {
    void win.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
  return win;
}

/** Token encryption with safeStorage's async API (the sync one is deprecated). */
function tokenStore(userData: string): TokenStore {
  return new TokenStore(path.join(userData, 'github-token.bin'), {
    encrypt: async (s) => {
      if (typeof safeStorage.encryptStringAsync !== 'function')
        throw new Error('safeStorage.encryptStringAsync is unavailable');
      return safeStorage.encryptStringAsync(s);
    },
    decrypt: async (b) => {
      if (typeof safeStorage.decryptStringAsync !== 'function')
        throw new Error('safeStorage.decryptStringAsync is unavailable');
      return (await safeStorage.decryptStringAsync(b)).result;
    },
  });
}

/** GitHub backup of the vault; a failure to set it up leaves the app working without it. */
async function startGithubSync(
  vault: Vault,
  settings: Settings,
  userData: string,
): Promise<GithubSync | null> {
  try {
    const library = await Library.open(path.join(userData, 'library'), {
      userRootPath: userRoot().path,
    });
    const sync = new GithubSync({
      vault,
      settings,
      library,
      tokens: tokenStore(userData),
    });
    await sync.start();
    return sync;
  } catch (e) {
    console.error(
      'GitHub sync could not start:',
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
}

function showWindow(): void {
  if (!mainWindow) mainWindow = createWindow();
  mainWindow.show();
  mainWindow.focus();
}

async function onCheckForUpdates(): Promise<void> {
  const current = app.getVersion();
  const info = await checkForUpdate(current);
  const opts: MessageBoxOptions =
    info.state === 'available'
      ? {
          type: 'info',
          message: `Spec Vault ${info.version} is available.`,
          detail: `You have version ${current}.`,
          buttons: ['Open download page', 'Later'],
          defaultId: 0,
          cancelId: 1,
        }
      : info.state === 'current'
        ? {
            type: 'info',
            message: "You're up to date.",
            detail: `Spec Vault ${current} is the latest version.`,
            buttons: ['OK'],
          }
        : {
            type: 'warning',
            message: "Couldn't check for updates.",
            detail: 'Check your internet connection and try again later.',
            buttons: ['OK'],
          };
  const { response } = mainWindow
    ? await dialog.showMessageBox(mainWindow, opts)
    : await dialog.showMessageBox(opts);
  if (info.state === 'available' && response === 0)
    await openReleasePage(info.url).catch(() => undefined);
}

function buildMenu(): void {
  const menu = Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: () => void onCheckForUpdates() },
        { type: 'separator' },
        {
          id: OPEN_AT_LOGIN_MENU_ID,
          label: 'Open at Login',
          type: 'checkbox',
          checked: app.getLoginItemSettings().openAtLogin,
          click: (item) =>
            app.setLoginItemSettings({ openAtLogin: item.checked }),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]);
  Menu.setApplicationMenu(menu);
}

async function boot(): Promise<void> {
  const userData = app.getPath('userData');
  const settings = await Settings.load(path.join(userData, 'settings.json'));

  const vaultDir =
    process.env.SPEC_VAULT_DIR ?? path.join(os.homedir(), 'SpecVault');
  let vault: Vault | null = null;
  let vaultError: string | null = null;
  try {
    vault = await Vault.open(vaultDir);
  } catch (e) {
    vaultError =
      e instanceof VaultConflictError
        ? VAULT_CONFLICT_MESSAGE
        : `Spec Vault couldn't open its vault folder: ${e instanceof Error ? e.message : String(e)}`;
  }

  let ready: Promise<{ vaultError: string | null }>;
  if (vault) {
    // Before the engine starts, so older plain folders ask about their files right away.
    await giveOlderFoldersAChoice(settings);
    const choices = settings.folderChoices;
    const roots: Root[] = [
      userRoot(),
      ...settings.addedFolders.map(
        (p): Root =>
          choices[p]
            ? { path: p, scope: 'project', userAdded: true, choice: choices[p] }
            : { path: p, scope: 'project', userAdded: true },
      ),
    ];
    // Exactly one engine per opened vault.
    engine = new SyncEngine({ vault, roots });
    githubSync = await startGithubSync(vault, settings, userData);
    engine.on('specs-changed', () => githubSync?.notifyVaultChanged());
    const done = { vaultError: null };
    ready = engine.start().then(
      () => done,
      () => done, // problems surface through the engine's status
    );
  } else {
    ready = Promise.resolve({ vaultError });
  }

  registerIpc({ vault, engine, settings, githubSync, ready });
  buildMenu();
  booted = true;
  showWindow();
}

// `npm start` runs the stock Electron app, which carries Electron's icon. Packaged builds get ours
// from forge.config.mts, so this only matters in development.
function setDevDockIcon(): void {
  if (app.isPackaged || process.platform !== 'darwin') return;
  app.dock?.setIcon(path.join(app.getAppPath(), 'assets/icon/icon.png'));
}

// First, so a test copy (SPEC_VAULT_USER_DATA) gets its own settings folder and its own
// single-instance lock, and nothing below reads the default userData path.
applyUserDataOverride(app, process.env);

if (!app.requestSingleInstanceLock()) {
  // Another Spec Vault is running (and syncing the same vault); let it handle things.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (booted) showWindow();
  });

  app
    .whenReady()
    .then(() => {
      setDevDockIcon();
      return boot();
    })
    .catch((e: unknown) => {
      dialog.showErrorBox(
        "Spec Vault couldn't start",
        e instanceof Error ? e.message : String(e),
      );
      app.exit(1);
    });

  // Re-show the hidden window (dock click). Before boot, IPC isn't registered yet; boot shows it.
  app.on('activate', () => {
    if (booted) showWindow();
  });

  // Windows only hide, but keep the app running if one is ever really closed.
  app.on('window-all-closed', () => undefined);

  // Cmd+Q (and logout / SIGTERM, which Electron routes here too): stop the engine, finishing
  // in-flight vault writes, then exit. app.exit rather than a second app.quit: after an async
  // stop, re-quitting stalls on Electron's signal-triggered shutdown path.
  app.on('before-quit', (e) => {
    if (quitting) return;
    quitting = true;
    githubSync?.stop();
    const running = engine;
    if (!running) return;
    e.preventDefault();
    // Never let a stuck stop block quitting.
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 5000));
    void Promise.race([running.stop(), timeout])
      .catch(() => undefined)
      .finally(() => app.exit(0));
  });
}
