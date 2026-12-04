export type ToolName =
  | 'Claude Code'
  | 'Codex'
  | 'Cursor'
  | 'Devin'
  | 'Markdown';
export type SpecType = 'workflow' | 'instruction' | 'subagent' | 'hooks';
export type SpecFormat = 'markdown' | 'toml' | 'json';

export interface SkippedFile {
  /** POSIX path relative to the skill folder */
  path: string;
  reason: 'binary' | 'too-large' | 'ignored-folder' | 'too-many-files';
}

/** Which Markdown files of an added folder the user chose; POSIX paths relative to the folder. */
export interface FolderChoice {
  included: string[];
  skipped: string[];
}

export interface Root {
  path: string;
  scope: 'user' | 'project';
  userAdded: boolean;
  choice?: FolderChoice;
}

export interface FoundSpec {
  /** sha256(resolvedPath) hex, first 16 chars */
  id: string;
  /** path as found under the root */
  sourcePath: string;
  /** fs.realpath of sourcePath */
  resolvedPath: string;
  rootPath: string;
  tool: ToolName;
  type: SpecType;
  format: SpecFormat;
  name: string;
  hooksOnly: boolean;
  /** other tools that also read this file */
  alsoUsedBy: ToolName[];
  /** library path below the tool slug, `*` filled in, e.g. skills/review/SKILL.md */
  libraryRel: string;
  /** a skill folder: SKILL.md plus supporting files */
  skill: boolean;
}

export interface StoredSpec {
  id: string;
  name: string;
  type: SpecType;
  tool: ToolName;
  format: SpecFormat;
  sourcePath: string;
  resolvedPath: string;
  rootPath: string;
  sourceRemoved: boolean;
  /** ISO time of the latest version */
  updatedAt: string;
  /** sha256 hex of the stored content */
  contentHash: string;
  /** missing in v1 vaults: treat as [] */
  alsoUsedBy: ToolName[];
  /** missing in v1 vaults: derive with libraryRelForStored */
  libraryRel: string;
  /** supporting files kept for a skill, sorted relative paths; missing in v1 vaults: [] */
  files: string[];
  /** supporting files not kept; missing in v1 vaults: [] */
  skipped: SkippedFile[];
}

export interface VersionInfo {
  oid: string;
  label: string;
  at: string;
  /** This version is on GitHub (shows ✓ in Version history). */
  pushed: boolean;
}

export interface SyncStatus {
  state: 'starting' | 'watching' | 'error';
  /** plain sentences shown in the UI banner */
  problems: string[];
  /** added folders that can't be reached right now; the banner offers to remove each */
  unreachable: string[];
  /** paths of the folders the user added, in order; only these can be removed */
  addedFolders: string[];
  lastSavedAt: string | null;
  /** new Markdown files found in added folders, in the order the banner shows them */
  newFiles: { folder: string; files: string[] }[];
}

// --- Renderer API (the only surface the renderer may use) -------------------------------

/** GitHub backup status of one spec: none (not connected), pending, ok (on GitHub), error, local (locked). */
export type SpecSyncStatus = 'none' | 'pending' | 'ok' | 'error' | 'local';

export interface SpecSummary extends StoredSpec {
  /** user: found under the user's home; project: under a folder the user added. */
  scope: 'user' | 'project';
  syncStatus: SpecSyncStatus;
  /**
   * null when not deleted; 'project' when sourceRemoved and the spec's project folder isn't an added folder;
   * 'unchosen' when the user unticked its Markdown file in Choose Files….
   */
  deleted: 'file' | 'project' | 'unchosen' | null;
  /** A copy of it is in the last pushed library. */
  onGithub: boolean;
  /** The spec's file on GitHub once pushed; null when not connected, locked or not yet pushed. */
  githubUrl: string | null;
}

export interface MatchLine {
  file: string | null;
  number: number;
  /** already shortened around the match */
  text: string;
  /** index of the match inside text */
  start: number;
  end: number;
}

export interface SearchHit {
  id: string;
  line: MatchLine | null;
}

export interface ConflictInfo {
  path: string;
  specId: string;
  specName: string;
  githubText: string;
  macText: string;
}

/** Every connected kind carries lastPushAt. */
export type GithubState =
  | { kind: 'disconnected'; deviceSignIn: boolean }
  | { kind: 'signing-in'; userCode: string; verificationUri: string }
  | { kind: 'needs-install'; installUrl: string }
  | {
      kind: 'choose-repo';
      repos: { fullName: string; private: boolean }[];
      error: string | null;
    }
  | {
      kind: 'confirm-takeover';
      repo: string;
      macName: string;
      lastPushAt: string | null;
      specCount: number;
      versionCount: number;
    }
  | { kind: 'uploading'; repo: string; lastPushAt: string | null }
  | { kind: 'idle'; repo: string; lastPushAt: string | null }
  | {
      kind: 'waiting';
      repo: string;
      pushAt: string;
      count: number;
      locked: number;
      lastPushAt: string | null;
    }
  | { kind: 'pushing'; repo: string; lastPushAt: string | null }
  | {
      kind: 'error';
      repo: string;
      message: string;
      signInAgain: boolean;
      retryAt: string | null;
      lastPushAt: string | null;
    }
  | {
      kind: 'paused';
      repo: string;
      reason: 'public' | 'taken-over' | 'conflict' | 'unsafe';
      message: string;
      conflict: ConflictInfo | null;
      lastPushAt: string | null;
    };

/** `found`: specs found in the folder. A failure carries the chosen path and a plain error message. */
export type AddFolderResult =
  | { added: true; path: string; found: number }
  | { added: false }
  | {
      added: false;
      choose: true;
      path: string;
      files: string[];
      truncated: boolean;
    }
  | { added: false; path: string; error: string };

/** An added folder's Markdown files for Choose Files…, with each one's state in its file choice. */
export interface FolderFileList {
  /** Sorted by path; every file is 'new' while the folder has no file choice. */
  files: { path: string; state: 'in' | 'skip' | 'new' }[];
  hasChoice: boolean;
  /** "<N> specs from <tools> are added automatically." when a known tool finds specs, else null. */
  automatic: string | null;
  truncated: boolean;
}

export type UpdateInfo =
  | { state: 'current' }
  | { state: 'available'; version: string; url: string }
  | { state: 'failed' };

export interface SpecVaultApi {
  /** Resolves after the initial scan. */
  whenReady(): Promise<{ vaultError: string | null }>;
  listSpecs(): Promise<SpecSummary[]>;
  listVersions(id: string): Promise<VersionInfo[]>;
  readVersion(id: string, oid: string): Promise<string>;
  searchSpecs(query: string): Promise<SearchHit[]>;
  deleteSpecs(ids: string[]): Promise<void>;
  pushSpec(id: string): Promise<void>;
  getHistoryPanel(): Promise<{ open: boolean; width: number }>;
  setHistoryPanel(p: { open?: boolean; width?: number }): Promise<void>;
  setMinWindowWidth(px: number): Promise<void>;
  copyText(text: string): Promise<void>;
  /** Picks a folder. A plain folder with Markdown files comes back with `choose: true` and is not added yet. */
  addFolder(): Promise<AddFolderResult>;
  /** Adds the folder from the last addFolder that asked to choose; every path must be from its list. */
  confirmAddFolder(
    path: string,
    ticked: string[],
    unticked: string[],
  ): Promise<AddFolderResult>;
  /** Forgets the folder waiting to be chosen. */
  cancelAddFolder(): Promise<void>;
  /** Added folders only. */
  listFolderFiles(folder: string): Promise<FolderFileList>;
  /** Added folders only; every path must be from listFolderFiles. Ticked become specs, unticked are skipped. */
  chooseFiles(
    folder: string,
    ticked: string[],
    unticked: string[],
  ): Promise<void>;
  /** Choose Files… was picked in an added folder's menu. */
  onChooseFiles(cb: (folder: string) => void): () => void;
  /** Asks first (native dialog). Only a folder the user added can be removed. */
  removeFolder(path: string): Promise<{ removed: boolean }>;
  /** Pops up the native right-click menu for an added folder. */
  showFolderMenu(path: string): Promise<void>;
  getStatus(): Promise<SyncStatus>;
  getOpenAtLogin(): Promise<boolean>;
  setOpenAtLogin(on: boolean): Promise<void>;
  checkForUpdate(): Promise<UpdateInfo>;
  /** Only opens https://github.com/3sannasia/spec-vault/releases/... */
  openReleasePage(url: string): Promise<void>;
  onSpecsChanged(cb: () => void): () => void;
  onStatus(cb: (s: SyncStatus) => void): () => void;
  /** A removal from the folder menu failed; `folder` is its path. */
  onRemoveFailed(cb: (folder: string) => void): () => void;
  getGithubState(): Promise<GithubState>;
  onGithubState(cb: (s: GithubState) => void): () => void;
  beginDeviceSignIn(): Promise<void>;
  useToken(token: string, repoUrl: string): Promise<void>;
  installDone(): Promise<void>;
  chooseRepo(fullName: string): Promise<void>;
  confirmTakeover(): Promise<void>;
  cancelConnect(): Promise<void>;
  disconnectGithub(): Promise<void>;
  pushNow(): Promise<void>;
  useMacVersion(): Promise<void>;
  setLocked(id: string, locked: boolean): Promise<void>;
  /** Defaults applied (the Removed folder starts closed). */
  getClosedFolders(): Promise<string[]>;
  setFolderOpen(key: string, open: boolean): Promise<void>;
  getSidebarWidth(): Promise<number>;
  setSidebarWidth(px: number): Promise<void>;
  /** Only opens a file page inside the connected repo. */
  openOnGitHub(id: string): Promise<void>;
  /** Only opens github.com/new, the device sign-in page, the app install page or the connected repo. */
  openExternalGithub(
    kind: 'new-repo' | 'device' | 'install' | 'repo',
  ): Promise<void>;
}

declare global {
  interface Window {
    specVault: SpecVaultApi;
  }
}
