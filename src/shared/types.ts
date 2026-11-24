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
