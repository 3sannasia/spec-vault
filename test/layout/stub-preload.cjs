// Stands in for the real preload: serves fake data from the window's query string.
const params = new URLSearchParams(location.search);
const count = Number(params.get('specs'));
const width = Number(params.get('sidebar'));
// ?longName=1 gives the first spec a 120-character name, ?deleted=N marks the last N specs deleted,
// ?history=W sets the saved width of Version history.
const longName = params.get('longName') === '1';
const deletedCount = Number(params.get('deleted') ?? 0);
// ?connected=1 shows GitHub as connected, with specs in each backup state.
const connected = params.get('connected') === '1';
// ?choose=1 makes Add folder open the Choose files dialog with 40 files.
const choose = params.get('choose') === '1';
const historyWidth = Number(params.get('history') ?? 200);
const folder = '/layout-check/project';
const none = () => () => {};
const empty = async () => {};

const gone = (i) => i >= count - deletedCount;
const specs = Array.from({ length: count }, (_, i) => ({
  id: `spec${i}`,
  name: i === 0 && longName ? `long-${'x'.repeat(115)}` : `spec-${i}`,
  type: 'instruction',
  tool: 'Claude Code',
  format: 'markdown',
  sourcePath: `${folder}/.claude/spec-${i}.md`,
  resolvedPath: `${folder}/.claude/spec-${i}.md`,
  rootPath: folder,
  sourceRemoved: gone(i),
  updatedAt: '2026-01-01T00:00:00.000Z',
  contentHash: `hash${i}`,
  alsoUsedBy: [],
  libraryRel: `rules/spec-${i}.md`,
  files: [],
  skipped: [],
  deleted: gone(i) ? 'file' : null,
  scope: 'project',
  syncStatus: connected ? ['ok', 'pending', 'local'][i % 3] : 'none',
  onGithub: false,
  githubUrl: null,
}));

window.specVault = {
  whenReady: async () => ({ vaultError: null }),
  listSpecs: async () => specs,
  listVersions: async () => [
    {
      oid: 'v2',
      label: 'Edited',
      at: '2026-01-02T10:00:00.000Z',
      pushed: false,
    },
    {
      oid: 'v1',
      label: 'First saved',
      at: '2026-01-01T10:00:00.000Z',
      pushed: false,
    },
  ],
  readVersion: async () => 'Some text\nMore text\n',
  searchSpecs: async () =>
    specs.slice(0, 3).map((s) => ({ id: s.id, line: null })),
  copyText: empty,
  addFolder: async () =>
    choose
      ? {
          added: false,
          choose: true,
          path: '/layout-check/grok-routines',
          files: Array.from(
            { length: 40 },
            (_, i) => `daily/routine-${String(i).padStart(2, '0')}.md`,
          ),
          truncated: false,
        }
      : { added: false },
  confirmAddFolder: async () => ({ added: false }),
  cancelAddFolder: empty,
  listFolderFiles: async () => ({
    files: [],
    hasChoice: false,
    automatic: null,
    truncated: false,
  }),
  chooseFiles: empty,
  onChooseFiles: none,
  removeFolder: async () => ({ removed: false }),
  showFolderMenu: empty,
  getStatus: async () => ({
    state: 'watching',
    problems: [],
    unreachable: [],
    addedFolders: [folder],
    lastSavedAt: null,
    newFiles: [],
  }),
  getOpenAtLogin: async () => false,
  setOpenAtLogin: empty,
  checkForUpdate: async () => ({ state: 'current' }),
  openReleasePage: empty,
  onSpecsChanged: none,
  onStatus: none,
  onRemoveFailed: none,
  // ?github=idle|error|paused picks the footer state for [SB-33]; otherwise as ?connected says.
  getGithubState: async () => {
    const repo = 'layout-check/library';
    const g = params.get('github');
    if (g === 'idle')
      return {
        kind: 'idle',
        repo,
        lastPushAt: new Date(Date.now() - 5000).toISOString(),
      };
    if (g === 'error')
      return {
        kind: 'error',
        repo,
        lastPushAt: null,
        signInAgain: false,
        retryAt: null,
        message: "Can't reach GitHub. Retrying in 30s.",
      };
    if (g === 'paused')
      return {
        kind: 'paused',
        repo,
        reason: 'public',
        message: 'm',
        conflict: null,
        lastPushAt: null,
      };
    return connected
      ? { kind: 'idle', repo, lastPushAt: null }
      : { kind: 'disconnected', deviceSignIn: false };
  },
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
  getHistoryPanel: async () => ({ open: true, width: historyWidth }),
  setHistoryPanel: empty,
  setMinWindowWidth: empty,
  getSidebarWidth: async () => width,
  setSidebarWidth: empty,
  openOnGitHub: empty,
  openExternalGithub: empty,
};
