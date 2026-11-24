export type ToolName = 'Claude Code' | 'Cursor' | 'Codex';
export type SpecType = 'workflow' | 'instruction' | 'subagent' | 'hooks';
export type SpecFormat = 'markdown' | 'toml' | 'json';

export interface Root {
  path: string;
  scope: 'user' | 'project';
  userAdded: boolean;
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
  secretsHidden: boolean;
  /** ISO time of the latest version */
  updatedAt: string;
  /** sha256 hex of the stored content */
  contentHash: string;
}

export interface VersionInfo {
  oid: string;
  label: string;
  at: string;
}

export interface SyncStatus {
  state: 'starting' | 'watching' | 'error';
  /** plain sentences shown in the UI banner */
  problems: string[];
  lastSavedAt: string | null;
}
