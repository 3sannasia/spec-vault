// Stands in for the real preload: serves fake data from the window's query string.
const params = new URLSearchParams(location.search);
const count = Number(params.get('specs'));
const width = Number(params.get('sidebar'));
const folder = '/layout-check/project';
const none = () => () => {};
const empty = async () => {};

const specs = Array.from({ length: count }, (_, i) => ({
  id: `spec${i}`,
  name: `spec-${i}`,
  type: 'instruction',
  tool: 'Claude Code',
  format: 'markdown',
  sourcePath: `${folder}/.claude/spec-${i}.md`,
  resolvedPath: `${folder}/.claude/spec-${i}.md`,
  rootPath: `${folder}/.claude`,
  sourceRemoved: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
  contentHash: `hash${i}`,
  alsoUsedBy: [],
  libraryRel: `rules/spec-${i}.md`,
  files: [],
  skipped: [],
  unread: false,
  scope: 'project',
  syncStatus: 'none',
  removing: false,
  githubUrl: null,
}));

window.specVault = {
  whenReady: async () => ({ vaultError: null }),
  listSpecs: async () => specs,
  listVersions: async () => [],
  readVersion: async () => '',
  markOpened: empty,
  copyText: empty,
  addFolder: async () => ({ added: false }),
  removeFolder: async () => ({ removed: false }),
  showFolderMenu: empty,
  getStatus: async () => ({
    state: 'watching',
    problems: [],
    unreachable: [],
    addedFolders: [folder],
    lastSavedAt: null,
  }),
  getOpenAtLogin: async () => false,
  setOpenAtLogin: empty,
  checkForUpdate: async () => ({ state: 'current' }),
  openReleasePage: empty,
  onSpecsChanged: none,
  onStatus: none,
  onRemoveFailed: none,
  getGithubState: async () => ({ kind: 'disconnected', deviceSignIn: false }),
  onGithubState: none,
  beginDeviceSignIn: empty,
  useToken: empty,
  installDone: empty,
  chooseRepo: empty,
  confirmTakeover: empty,
  cancelConnect: empty,
  disconnectGithub: empty,
  pushNow: empty,
  useMacVersion: empty,
  setLocked: empty,
  getClosedFolders: async () => [],
  setFolderOpen: empty,
  getSidebarWidth: async () => width,
  setSidebarWidth: empty,
  openOnGitHub: empty,
  openExternalGithub: empty,
};
