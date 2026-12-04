import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (...a: unknown[]) => unknown>();
const openExternal = vi.fn(async (_u: string) => undefined);
const sent: string[] = [];
const sentArgs: unknown[][] = [];
const showMessageBox = vi.fn(async (..._a: unknown[]) => ({ response: 1 }));
const popup = vi.fn();
const minSizes: [number, number][] = [];
let menuTemplate: { label: string; click: () => void }[] = [];
vi.mock('electron', () => ({
  app: {
    getVersion: () => '0',
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: () => undefined,
  },
  BrowserWindow: {
    getAllWindows: () => [
      {
        isDestroyed: () => false,
        setMinimumSize: (w: number, h: number) => void minSizes.push([w, h]),
        webContents: {
          send: (ch: string, ...a: unknown[]) => {
            sent.push(ch);
            sentArgs.push([ch, ...a]);
          },
        },
      },
    ],
    getFocusedWindow: () => null,
  },
  clipboard: { writeText: () => undefined },
  dialog: { showMessageBox: (...a: unknown[]) => showMessageBox(...a) },
  Menu: {
    getApplicationMenu: () => null,
    buildFromTemplate: (t: { label: string; click: () => void }[]) => {
      menuTemplate = t;
      return { popup };
    },
  },
  shell: { openExternal: (u: string) => openExternal(u) },
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) =>
      handlers.set(ch, fn),
  },
}));
import { registerIpc } from '../../src/main/ipc';
import { userRoot } from '../../src/main/sources/toolPaths';
import { toSummaries } from '../../src/main/summaries';
import type { StoredSpec } from '../../src/shared/types';

function spec(id: string, updatedAt: string, contentHash: string): StoredSpec {
  return {
    id,
    name: id,
    type: 'workflow',
    tool: 'Claude Code',
    format: 'markdown',
    sourcePath: `/fake/${id}.md`,
    resolvedPath: `/fake/${id}.md`,
    rootPath: '/fake',
    sourceRemoved: false,
    updatedAt,
    contentHash,
    alsoUsedBy: [],
    libraryRel: 'x.md',
    files: [],
    skipped: [],
  };
}

describe('toSummaries', () => {
  it('sorts newest first', () => {
    const out = toSummaries(
      [
        spec('a', '2026-01-01T00:00:00.000Z', 'ha'),
        spec('b', '2026-03-01T00:00:00.000Z', 'hb'),
        spec('c', '2026-02-01T00:00:00.000Z', 'hc'),
      ],
      undefined,
      [],
    );
    expect(out.map((s) => s.id)).toEqual(['b', 'c', 'a']);
  });

  it('fills GitHub status and link from the sync info, or none and null without it', async () => {
    const input = [
      spec('a', '2026-01-01T00:00:00.000Z', 'ha'),
      spec('b', '2026-03-01T00:00:00.000Z', 'hb'),
    ];
    expect(
      toSummaries(input, undefined, []).map((s) => [
        s.id,
        s.syncStatus,
        s.githubUrl,
      ]),
    ).toEqual([
      ['b', 'none', null],
      ['a', 'none', null],
    ]);
    const out = toSummaries(
      input,
      {
        statuses: new Map([
          ['a', 'ok'],
          ['b', 'local'],
        ]),
        githubUrl: (m) =>
          m.id === 'a' ? 'https://github.com/me/lib/blob/main/x.md' : null,
        onGithub: (id) => id === 'a',
      },
      [],
    );
    expect(out.map((s) => [s.id, s.syncStatus, s.githubUrl])).toEqual([
      ['b', 'local', null],
      ['a', 'ok', 'https://github.com/me/lib/blob/main/x.md'],
    ]);
  });

  it('marks specs under the user root as user scope and others as project scope', async () => {
    const home = {
      ...spec('h', '2026-01-01T00:00:00.000Z', 'hh'),
      rootPath: userRoot().path,
    };
    const proj = spec('p', '2026-02-01T00:00:00.000Z', 'hp');
    expect(
      toSummaries([home, proj], undefined, []).map((s) => [s.id, s.scope]),
    ).toEqual([
      ['p', 'project'],
      ['h', 'user'],
    ]);
  });

  it('does not mutate its input', async () => {
    const input = [
      spec('a', '2026-01-01T00:00:00.000Z', 'ha'),
      spec('b', '2026-03-01T00:00:00.000Z', 'hb'),
    ];
    toSummaries(input, undefined, []);
    expect(input.map((s) => s.id)).toEqual(['a', 'b']);
    expect('unread' in input[0]).toBe(false);
  });
});

const call = async (m: string, ...a: unknown[]) =>
  handlers.get(`spec-vault:${m}`)!({}, ...a);
const ID = '0123456789abcdef';

async function setup(
  opts: { sync?: boolean; htmlUrl?: string; engine?: unknown } = {},
) {
  handlers.clear();
  openExternal.mockClear();
  const calls: string[] = [];
  const settings = {
    closedFolders: null as string[] | null,
    sidebarWidth: 280,
    github: opts.htmlUrl ? { htmlUrl: opts.htmlUrl } : null,
    setFolderOpen: vi.fn(
      async (k: string, o: boolean) => void calls.push(`folder:${k}:${o}`),
    ),
    setSidebarWidth: vi.fn(async () => undefined),
    historyOpen: true,
    historyWidth: 200,
    setHistoryPanel: vi.fn(async () => undefined),
    setLocked: vi.fn(async (id: string, on: boolean) => {
      settings.lockedSpecs = on ? [id] : [];
    }),
    lockedSpecs: [] as string[],
    addedFolders: ['/fake/proj'],
    removeFolder: vi.fn(async (f: string) => {
      settings.addedFolders = settings.addedFolders.filter((x) => x !== f);
    }),
  };
  const s = spec(ID, '2026-01-01T00:00:00.000Z', 'h');
  const vault = {
    listSpecs: async () => [s],
    listVersions: async () => [
      { oid: 'v2', label: 'Updated', at: 'T2', pushed: false },
      { oid: 'v1', label: 'Added', at: 'T1', pushed: false },
    ],
  };
  const sync = {
    on: vi.fn(),
    markPushed: vi.fn(
      async (_id: string, vs: { oid: string; pushed: boolean }[]) =>
        vs.map((v) => ({ ...v, pushed: v.oid === 'v1' })),
    ),
    state: () => ({ kind: 'idle', repo: 'me/lib', lastPushAt: null }),
    syncStatusFor: () => new Map([[ID, 'ok']]),
    githubUrlFor: () => 'https://github.com/me/lib/blob/main/x.md',
    onGithub: () => true,
    useToken: vi.fn(async () => undefined),
    setLocked: vi.fn(async () => undefined),
  };
  registerIpc({
    vault: vault as never,
    engine: (opts.engine ?? null) as never,
    settings: settings as never,
    githubSync: opts.sync === false ? null : (sync as never),
    ready: Promise.resolve({ vaultError: null }),
  });
  return { settings, sync };
}

describe('GitHub IPC', () => {
  beforeEach(() => handlers.clear());

  it('[VIEW-04] listVersions marks pushed versions through GithubSync, and none without it', async () => {
    const { sync } = await setup();
    expect(
      ((await call('listVersions', ID)) as { pushed: boolean }[]).map(
        (v) => v.pushed,
      ),
    ).toEqual([false, true]);
    expect(sync.markPushed).toHaveBeenCalledWith(ID, expect.any(Array));
    await setup({ sync: false });
    expect(
      ((await call('listVersions', ID)) as { pushed: boolean }[]).map(
        (v) => v.pushed,
      ),
    ).toEqual([false, false]);
  });

  it('openOnGitHub refuses other URLs', async () => {
    await setup({ htmlUrl: 'https://github.com/me/lib' });
    await expect(call('openOnGitHub', ID)).resolves.toBeUndefined();
    expect(openExternal).toHaveBeenCalledWith(
      'https://github.com/me/lib/blob/main/x.md',
    );
    openExternal.mockClear();
    handlers.clear();
    await setup({ htmlUrl: 'https://github.com/other/lib' });
    await expect(call('openOnGitHub', ID)).rejects.toThrow();
    await expect(call('openOnGitHub', 'bad')).rejects.toThrow();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('openExternalGithub allows only the three pages', async () => {
    await setup();
    await call('openExternalGithub', 'new-repo');
    await call('openExternalGithub', 'device');
    await call('openExternalGithub', 'install');
    expect(openExternal.mock.calls.map((c) => c[0]).slice(0, 2)).toEqual([
      'https://github.com/new',
      'https://github.com/login/device',
    ]);
    expect(openExternal.mock.calls[2]![0]).toContain('/installations/new');
    await expect(call('openExternalGithub', 'evil')).rejects.toThrow();
    await expect(call('openExternalGithub', 'repo')).rejects.toThrow(); // not connected
    expect(openExternal).toHaveBeenCalledTimes(3);
  });

  it("openExternalGithub 'repo' opens the connected repo only", async () => {
    await setup({ htmlUrl: 'https://github.com/me/lib' });
    await call('openExternalGithub', 'repo');
    expect(openExternal).toHaveBeenCalledWith('https://github.com/me/lib');
    handlers.clear();
    openExternal.mockClear();
    await setup({ htmlUrl: 'https://evil.example/me/lib' });
    await expect(call('openExternalGithub', 'repo')).rejects.toThrow();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('setFolderOpen rejects bad keys', async () => {
    const { settings } = await setup();
    for (const k of [
      'tool:Claude Code',
      'type:workflow',
      'project:/a/b',
      'projects',
      'removed',
    ]) {
      await call('setFolderOpen', k, true);
    }
    expect(settings.setFolderOpen).toHaveBeenCalledTimes(5);
    for (const k of ['bad', 'projectsX', 5, 'tool:' + 'x'.repeat(300)]) {
      await expect(call('setFolderOpen', k, true)).rejects.toThrow();
    }
    await expect(call('setFolderOpen', 'removed', 'yes')).rejects.toThrow();
    expect(settings.setFolderOpen).toHaveBeenCalledTimes(5);
  });

  it('closed folders default to removed; sidebar width rejects non-finite numbers', async () => {
    const { settings } = await setup();
    expect(await call('getClosedFolders')).toEqual(['removed']);
    settings.closedFolders = ['tool:x'];
    expect(await call('getClosedFolders')).toEqual(['tool:x']);
    expect(await call('getSidebarWidth')).toBe(280);
    await expect(call('setSidebarWidth', NaN)).rejects.toThrow();
    await expect(call('setSidebarWidth', Infinity)).rejects.toThrow();
    await call('setSidebarWidth', 300);
    expect(settings.setSidebarWidth).toHaveBeenCalledWith(300);
  });

  it('history panel settings are validated', async () => {
    const { settings } = await setup();
    expect(await call('getHistoryPanel')).toEqual({ open: true, width: 200 });
    await expect(call('setHistoryPanel', { open: 'yes' })).rejects.toThrow();
    await expect(call('setHistoryPanel', { width: NaN })).rejects.toThrow();
    await expect(call('setHistoryPanel', null)).rejects.toThrow();
    await call('setHistoryPanel', { open: false, width: 300 });
    expect(settings.setHistoryPanel).toHaveBeenCalledWith({
      open: false,
      width: 300,
    });
  });

  it('[VIEW-08] setMinWindowWidth never goes under 760', async () => {
    await setup();
    minSizes.length = 0;
    await call('setMinWindowWidth', 500);
    await call('setMinWindowWidth', 900.4);
    expect(minSizes).toEqual([
      [760, 440],
      [900, 440],
    ]);
    await expect(call('setMinWindowWidth', NaN)).rejects.toThrow();
    await expect(call('setMinWindowWidth', 'x')).rejects.toThrow();
  });

  it('listSpecs includes syncStatus and githubUrl', async () => {
    await setup();
    const out = (await call('listSpecs')) as {
      syncStatus: string;
      githubUrl: string;
    }[];
    expect(out[0]!.syncStatus).toBe('ok');
    expect(out[0]!.githubUrl).toBe('https://github.com/me/lib/blob/main/x.md');
  });

  it('useToken rejects malformed tokens', async () => {
    const { sync } = await setup();
    await expect(
      call('useToken', 'a b', 'https://github.com/me/lib'),
    ).rejects.toThrow();
    await expect(
      call('useToken', 'x'.repeat(256), 'https://github.com/me/lib'),
    ).rejects.toThrow();
    await expect(
      call('useToken', '', 'https://github.com/me/lib'),
    ).rejects.toThrow();
    await expect(call('useToken', 'ghp_ok', 5)).rejects.toThrow();
    expect(sync.useToken).not.toHaveBeenCalled();
    await call('useToken', 'ghp_ok', 'https://github.com/me/lib');
    expect(sync.useToken).toHaveBeenCalledWith(
      'ghp_ok',
      'https://github.com/me/lib',
    );
  });

  it('without GitHub sync: state is disconnected, calls reject, setLocked uses settings', async () => {
    const { settings } = await setup({ sync: false });
    expect(await call('getGithubState')).toEqual({
      kind: 'disconnected',
      deviceSignIn: false,
    });
    await expect(call('pushNow')).rejects.toThrow();
    expect(
      ((await call('listSpecs')) as { syncStatus: string }[])[0].syncStatus,
    ).toBe('none');
    sent.length = 0;
    await call('setLocked', ID, true);
    expect(settings.setLocked).toHaveBeenCalledWith(ID, true);
    expect(sent).toContain('spec-vault:specs-changed');
    expect(
      ((await call('listSpecs')) as { syncStatus: string }[])[0].syncStatus,
    ).toBe('local');
  });

  it('setLocked goes through GithubSync when present', async () => {
    const { sync, settings } = await setup();
    await call('setLocked', ID, true);
    expect(sync.setLocked).toHaveBeenCalledWith(ID, true);
    expect(settings.setLocked).not.toHaveBeenCalled();
    await expect(call('setLocked', ID, 'x')).rejects.toThrow();
  });
});

describe('delete and back up one spec IPC', () => {
  const GONE = 'fedcba9876543210';
  async function setupDelete() {
    handlers.clear();
    sent.length = 0;
    const live = spec(ID, '2026-01-01T00:00:00.000Z', 'h');
    const gone = {
      ...spec(GONE, '2026-01-01T00:00:00.000Z', 'g'),
      sourceRemoved: true,
    };
    const vault = {
      listSpecs: vi.fn(async () => [live, gone]),
      deleteSpec: vi.fn(async () => undefined),
    };
    const settings = {
      lockedSpecs: [] as string[],
      forgetSpec: vi.fn(async () => undefined),
    };
    const sync = {
      on: vi.fn(),
      notifyVaultChanged: vi.fn(),
      pushSpec: vi.fn(async () => undefined),
    };
    registerIpc({
      vault: vault as never,
      engine: null,
      settings: settings as never,
      githubSync: sync as never,
      ready: Promise.resolve({ vaultError: null }),
    });
    return { vault, settings, sync };
  }

  it("[DEL-03] deleteSpecs refuses a spec that isn't deleted", async () => {
    const { vault, settings, sync } = await setupDelete();
    await expect(call('deleteSpecs', [ID])).rejects.toThrow(
      'Not a deleted spec',
    );
    await expect(call('deleteSpecs', [GONE, ID])).rejects.toThrow(
      'Not a deleted spec',
    );
    await expect(call('deleteSpecs', ['aaaaaaaaaaaaaaaa'])).rejects.toThrow(
      'Not a deleted spec',
    );
    await expect(call('deleteSpecs', 'x')).rejects.toThrow();
    await expect(call('deleteSpecs', ['bad'])).rejects.toThrow();
    expect(vault.deleteSpec).not.toHaveBeenCalled();

    await call('deleteSpecs', [GONE]);
    expect(vault.deleteSpec).toHaveBeenCalledWith(GONE, expect.any(Date));
    expect(settings.forgetSpec).toHaveBeenCalledWith(GONE);
    expect(sync.notifyVaultChanged).toHaveBeenCalled();
    expect(sent).toContain('spec-vault:specs-changed');
  });

  it('pushSpec checks the id and goes through GithubSync', async () => {
    const { sync } = await setupDelete();
    await expect(call('pushSpec', 'bad')).rejects.toThrow();
    await call('pushSpec', ID);
    expect(sync.pushSpec).toHaveBeenCalledWith(ID);
  });
});

describe('removeFolder IPC', () => {
  const engineMock = () => ({
    on: vi.fn(),
    removeRoot: vi.fn(async () => undefined),
  });

  beforeEach(() => {
    showMessageBox.mockClear();
    popup.mockClear();
  });

  it('rejects a path that was not added', async () => {
    const engine = engineMock();
    const { settings } = await setup({ engine });
    for (const p of ['/fake/other', 5, undefined]) {
      await expect(call('removeFolder', p)).rejects.toThrow();
      await expect(call('showFolderMenu', p)).rejects.toThrow();
    }
    expect(showMessageBox).not.toHaveBeenCalled();
    expect(settings.removeFolder).not.toHaveBeenCalled();
  });

  it('[DEL-02] removes the folder when the user confirms, with the specified dialog', async () => {
    const engine = engineMock();
    const { settings } = await setup({ engine });
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    sent.length = 0;
    expect(await call('removeFolder', '/fake/proj')).toEqual({ removed: true });
    expect(showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Remove “proj”?',
        detail:
          'Spec Vault stops watching this folder. Nothing in the folder changes. Its specs move to Deleted, and their history stays on GitHub.',
        buttons: ['Remove', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      }),
    );
    expect(settings.removeFolder).toHaveBeenCalledWith('/fake/proj');
    expect(engine.removeRoot).toHaveBeenCalledWith('/fake/proj');
    expect(sent).toContain('spec-vault:specs-changed');
  });

  it('[DEL-02] the dialog leaves out the GitHub sentence while GitHub is not connected', async () => {
    const engine = engineMock();
    await setup({ engine, sync: false });
    showMessageBox.mockResolvedValueOnce({ response: 1 });
    await call('removeFolder', '/fake/proj');
    expect(showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Remove “proj”?',
        detail:
          'Spec Vault stops watching this folder. Nothing in the folder changes. Its specs move to Deleted.',
      }),
    );
  });

  it('keeps the folder when the user cancels', async () => {
    const engine = engineMock();
    const { settings } = await setup({ engine });
    showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await call('removeFolder', '/fake/proj')).toEqual({
      removed: false,
    });
    expect(settings.removeFolder).not.toHaveBeenCalled();
    expect(engine.removeRoot).not.toHaveBeenCalled();
  });

  it('[SB-25] a failed removal from the folder menu sends remove-failed', async () => {
    const engine = engineMock();
    const { settings } = await setup({ engine });
    settings.removeFolder.mockRejectedValueOnce(new Error('disk'));
    sentArgs.length = 0;
    await call('showFolderMenu', '/fake/proj');
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    menuTemplate[0]!.click();
    await vi.waitFor(() =>
      expect(sentArgs).toContainEqual([
        'spec-vault:remove-failed',
        '/fake/proj',
      ]),
    );
  });

  it('showFolderMenu pops up a Remove Folder… item that runs the same flow', async () => {
    const engine = engineMock();
    const { settings } = await setup({ engine });
    await call('showFolderMenu', '/fake/proj');
    expect(popup).toHaveBeenCalled();
    expect(menuTemplate.map((m) => m.label)).toEqual(['Remove Folder…']);
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    menuTemplate[0]!.click();
    await vi.waitFor(() =>
      expect(engine.removeRoot).toHaveBeenCalledWith('/fake/proj'),
    );
    expect(settings.removeFolder).toHaveBeenCalledWith('/fake/proj');
  });
});
