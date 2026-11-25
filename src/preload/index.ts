import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { SpecVaultApi, SyncStatus } from '../shared/types';

const invoke = (method: string, ...args: unknown[]) => ipcRenderer.invoke(`spec-vault:${method}`, ...args);

function subscribe<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]) => cb(...(args as T));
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
  markOpened: (id) => invoke('markOpened', id),
  copyText: (text) => invoke('copyText', text),
  addFolder: () => invoke('addFolder'),
  getStatus: () => invoke('getStatus'),
  getOpenAtLogin: () => invoke('getOpenAtLogin'),
  setOpenAtLogin: (on) => invoke('setOpenAtLogin', on),
  checkForUpdate: () => invoke('checkForUpdate'),
  openReleasePage: (url) => invoke('openReleasePage', url),
  onSpecsChanged: (cb) => subscribe('spec-vault:specs-changed', () => cb()),
  onStatus: (cb) => subscribe<[SyncStatus]>('spec-vault:status', (s) => cb(s)),
};

contextBridge.exposeInMainWorld('specVault', api);
