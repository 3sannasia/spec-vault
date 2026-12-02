import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { GithubState, SpecVaultApi, SyncStatus } from '../shared/types';

const invoke = (method: string, ...args: unknown[]) =>
  ipcRenderer.invoke(`spec-vault:${method}`, ...args);

function subscribe<T extends unknown[]>(
  channel: string,
  cb: (...args: T) => void,
): () => void {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]) =>
    cb(...(args as T));
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

// Only these functions reach the renderer; ipcRenderer itself is never exposed.
const api: SpecVaultApi = {
  whenReady: () => invoke('whenReady'),
  listSpecs: () => invoke('listSpecs'),
  listVersions: (id) => invoke('listVersions', id),
  readVersion: (id, oid) => invoke('readVersion', id, oid),
  searchSpecs: (q) => invoke('searchSpecs', q),
  deleteSpecs: (ids) => invoke('deleteSpecs', ids),
  pushSpec: (id) => invoke('pushSpec', id),
  getHistoryPanel: () => invoke('getHistoryPanel'),
  setHistoryPanel: (p) => invoke('setHistoryPanel', p),
  setMinWindowWidth: (px) => invoke('setMinWindowWidth', px),
  copyText: (text) => invoke('copyText', text),
  addFolder: () => invoke('addFolder'),
  confirmAddFolder: (path, ticked, unticked) =>
    invoke('confirmAddFolder', path, ticked, unticked),
  cancelAddFolder: () => invoke('cancelAddFolder'),
  listFolderFiles: (folder) => invoke('listFolderFiles', folder),
  chooseFiles: (folder, ticked, unticked) =>
    invoke('chooseFiles', folder, ticked, unticked),
  onChooseFiles: (cb) =>
    subscribe<[string]>('spec-vault:choose-files', (f) => cb(f)),
  removeFolder: (path) => invoke('removeFolder', path),
  showFolderMenu: (path) => invoke('showFolderMenu', path),
  getStatus: () => invoke('getStatus'),
  getOpenAtLogin: () => invoke('getOpenAtLogin'),
  setOpenAtLogin: (on) => invoke('setOpenAtLogin', on),
  checkForUpdate: () => invoke('checkForUpdate'),
  openReleasePage: (url) => invoke('openReleasePage', url),
  onSpecsChanged: (cb) => subscribe('spec-vault:specs-changed', () => cb()),
  onStatus: (cb) => subscribe<[SyncStatus]>('spec-vault:status', (s) => cb(s)),
  onRemoveFailed: (cb) =>
    subscribe<[string]>('spec-vault:remove-failed', (f) => cb(f)),
  getGithubState: () => invoke('getGithubState'),
  onGithubState: (cb) =>
    subscribe<[GithubState]>('spec-vault:github-state', (s) => cb(s)),
  beginDeviceSignIn: () => invoke('beginDeviceSignIn'),
  useToken: (token, repoUrl) => invoke('useToken', token, repoUrl),
  installDone: () => invoke('installDone'),
  chooseRepo: (fullName) => invoke('chooseRepo', fullName),
  confirmTakeover: () => invoke('confirmTakeover'),
  cancelConnect: () => invoke('cancelConnect'),
  disconnectGithub: () => invoke('disconnectGithub'),
  pushNow: () => invoke('pushNow'),
  useMacVersion: () => invoke('useMacVersion'),
  setLocked: (id, locked) => invoke('setLocked', id, locked),
  getClosedFolders: () => invoke('getClosedFolders'),
  setFolderOpen: (key, open) => invoke('setFolderOpen', key, open),
  getSidebarWidth: () => invoke('getSidebarWidth'),
  setSidebarWidth: (px) => invoke('setSidebarWidth', px),
  openOnGitHub: (id) => invoke('openOnGitHub', id),
  openExternalGithub: (kind) => invoke('openExternalGithub', kind),
};

contextBridge.exposeInMainWorld('specVault', api);
