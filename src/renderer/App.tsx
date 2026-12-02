import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AddFolderResult,
  GithubState,
  SpecSummary,
  SyncStatus,
} from '../shared/types';
import {
  ChooseFilesDialog,
  initialTicks,
} from './components/ChooseFilesDialog';
import type { ChooseMode } from './components/ChooseFilesDialog';
import { ConnectDialog } from './components/ConnectDialog';
import { GithubSettingsDialog } from './components/GithubSettingsDialog';
import { ContinueDialog } from './components/ContinueDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Home } from './components/Home';
import { Sidebar } from './components/Sidebar';
import { DEFAULT_WIDTH, clampWidth } from './components/SidebarResizer';
import { Splash } from './components/Splash';
import { removeFailedText, StatusBanner } from './components/StatusBanner';
import { SyncPausedPanel } from './components/SyncPausedPanel';
import { MIN_TEXT_WIDTH, Viewer } from './components/Viewer';
import type { HistoryLayout } from './components/Viewer';

/** The Choose files dialog while it is open. `path` is the folder's full path. */
interface PickState {
  mode: ChooseMode;
  path: string;
  files: string[];
  initial: Record<string, boolean>;
  automatic: string | null;
  truncated: boolean;
}

export type Route = { page: 'home' } | { page: 'spec'; id: string };

const folderName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The short message shown after "Add folder", or null when the user cancelled. */
function addFolderMessage(r: AddFolderResult): string | null {
  if (r.added) {
    const name = folderName(r.path);
    if (r.found === 0)
      return `No spec files found directly inside ${name}. Choose the project folder itself.`;
    return `Added ${name}: found ${r.found} ${r.found === 1 ? 'spec' : 'specs'}.`;
  }
  return 'error' in r ? `Couldn't add ${folderName(r.path)}: ${r.error}` : null;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [specs, setSpecs] = useState<SpecSummary[]>([]);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [github, setGithub] = useState<GithubState | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_WIDTH);
  const [connectOpen, setConnectOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pick, setPick] = useState<PickState | null>(null);
  const [route, setRoute] = useState<Route>({ page: 'home' });
  const [history, setHistory] = useState<HistoryLayout>({
    shown: false,
    min: 0,
  });
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const listSeq = useRef(0);
  const alive = useRef(true);

  const addRemoveFailed = useCallback((folder: string) => {
    const text = removeFailedText(folder);
    setNotices((prev) => (prev.includes(text) ? prev : [...prev, text]));
  }, []);

  // Only the newest listSpecs() answer is applied, so a slow early call cannot overwrite a later one.
  const refresh = useCallback(async () => {
    const seq = ++listSeq.current;
    try {
      const list = await window.specVault.listSpecs();
      if (alive.current && seq === listSeq.current) setSpecs(list);
    } catch {
      // Keep the current list; the next specs-changed event retries.
    }
  }, []);

  useEffect(() => {
    const api = window.specVault;
    alive.current = true;

    const offSpecs = api.onSpecsChanged(() => void refresh());
    const offStatus = api.onStatus((s) => setStatus(s));
    const offRemoveFailed = api.onRemoveFailed(addRemoveFailed);
    const offChooseFiles = api.onChooseFiles((folder) => {
      void api.listFolderFiles(folder).then(
        (list) => {
          if (!alive.current) return;
          const states = list.hasChoice
            ? Object.fromEntries(list.files.map((f) => [f.path, f.state]))
            : undefined;
          const files = list.files.map((f) => f.path);
          setPick({
            mode: 'later',
            path: folder,
            files,
            initial: initialTicks('later', files, states),
            automatic: list.automatic,
            truncated: list.truncated,
          });
        },
        (e: unknown) => {
          if (alive.current)
            setNotice(`Couldn't list the files: ${errorText(e)}`);
        },
      );
    });
    const offGithub = api.onGithubState((g) => setGithub(g));
    // A state pushed while getGithubState() is in flight is newer; keep it.
    api.getGithubState().then(
      (g) => {
        if (alive.current) setGithub((prev) => prev ?? g);
      },
      () => {},
    );
    api.getSidebarWidth().then(
      (w) => {
        if (alive.current) setSidebarWidth(clampWidth(w));
      },
      () => {},
    );

    void (async () => {
      try {
        const { vaultError } = await api.whenReady();
        if (!alive.current) return;
        setVaultError(vaultError);
        const [, st] = await Promise.all([
          refresh(),
          api.getStatus().catch(() => null),
        ]);
        // A status pushed while getStatus() was in flight is newer; keep it.
        if (alive.current && st) setStatus((prev) => prev ?? st);
      } catch (e) {
        if (alive.current)
          setStartError(`Spec Vault couldn't start syncing: ${errorText(e)}`);
      } finally {
        if (alive.current) setReady(true);
      }
    })();

    return () => {
      alive.current = false;
      offSpecs();
      offStatus();
      offRemoveFailed();
      offChooseFiles();
      offGithub();
    };
  }, [refresh, addRemoveFailed]);

  const current =
    route.page === 'spec' ? specs.find((s) => s.id === route.id) : undefined;

  // A spec that left the list (for example its vault entry is gone) falls back to Home.
  useEffect(() => {
    if (route.page === 'spec' && !current) setRoute({ page: 'home' });
  }, [route, current]);

  // The dialog closes itself once the connection is made, and the details panel once sync is no longer paused.
  const githubKind = github?.kind;
  useEffect(() => {
    if (
      githubKind === 'uploading' ||
      githubKind === 'idle' ||
      githubKind === 'waiting' ||
      githubKind === 'pushing' ||
      githubKind === 'paused'
    ) {
      setConnectOpen(false);
    }
    if (githubKind !== 'paused') setDetailsOpen(false);
    if (githubKind === 'disconnected') setSettingsOpen(false);
  }, [githubKind]);
  // A conflict needs the user to act, so its panel opens by itself (and can be dismissed).
  const conflictKey =
    github?.kind === 'paused' && github.conflict
      ? `${github.conflict.specId}:${github.conflict.path}`
      : null;
  useEffect(() => {
    if (conflictKey) setDetailsOpen(true);
  }, [conflictKey]);

  const finishSplash = useCallback(() => setSplashDone(true), []);
  const removeSplash = useCallback(() => setSplashGone(true), []);
  const addFolder = useCallback(() => {
    setNotice(null);
    void window.specVault.addFolder().then(
      (r) => {
        if (!alive.current) return;
        if ('choose' in r && r.choose) {
          setPick({
            mode: 'add',
            path: r.path,
            files: r.files,
            initial: initialTicks('add', r.files),
            automatic: null,
            truncated: r.truncated,
          });
          return;
        }
        setNotice(addFolderMessage(r));
      },
      (e: unknown) => {
        if (alive.current)
          setNotice(`Couldn't add the folder: ${errorText(e)}`);
      },
    );
  }, []);
  const saveChoice = useCallback(
    (folder: string, ticked: string[], unticked: string[]) => {
      void window.specVault
        .chooseFiles(folder, ticked, unticked)
        .catch((e: unknown) => {
          if (alive.current)
            setNotice(`Couldn't save the file choice: ${errorText(e)}`);
        });
    },
    [],
  );
  const reviewNew = useCallback(
    (folder: string) => {
      const files = status?.newFiles.find((n) => n.folder === folder)?.files;
      if (!files) return;
      setPick({
        mode: 'review',
        path: folder,
        files,
        initial: initialTicks('review', files),
        automatic: null,
        truncated: false,
      });
    },
    [status],
  );
  const skipNew = useCallback(
    (folder: string) => {
      const files = status?.newFiles.find((n) => n.folder === folder)?.files;
      if (files) saveChoice(folder, [], files);
    },
    [status, saveChoice],
  );
  const submitPick = useCallback(
    (ticked: string[], unticked: string[]) => {
      if (!pick) return;
      const { mode, path } = pick;
      setPick(null);
      if (mode === 'add') {
        void window.specVault.confirmAddFolder(path, ticked, unticked).then(
          (r) => {
            if (alive.current) setNotice(addFolderMessage(r));
          },
          (e: unknown) => {
            if (alive.current)
              setNotice(`Couldn't add the folder: ${errorText(e)}`);
          },
        );
        return;
      }
      saveChoice(path, ticked, unticked);
    },
    [pick, saveChoice],
  );
  const cancelPick = useCallback(() => {
    if (pick?.mode === 'add')
      void window.specVault.cancelAddFolder().catch(() => undefined);
    setPick(null);
  }, [pick]);
  const commitWidth = useCallback(
    (px: number) => void window.specVault.setSidebarWidth(px),
    [],
  );
  // The window never gets narrower than the sidebar, the text column and (when shown) Version history at its minimum.
  useEffect(() => {
    void window.specVault
      .setMinWindowWidth(sidebarWidth + MIN_TEXT_WIDTH + history.min)
      .catch(() => undefined);
  }, [sidebarWidth, history.min]);
  const historyMin = history.min;
  const getMaxSidebar = useCallback(
    () => window.innerWidth - MIN_TEXT_WIDTH - historyMin,
    [historyMin],
  );
  const connectGithub = useCallback(() => setConnectOpen(true), []);
  const showDetails = useCallback(() => setDetailsOpen(true), []);
  const closeConnect = useCallback(() => setConnectOpen(false), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const goHome = useCallback(() => setRoute({ page: 'home' }), []);
  // Typing in the sidebar box shows the search page. Clearing it never leaves the open spec.
  const changeQuery = useCallback((q: string) => {
    setQuery(q);
    if (q !== '') setRoute({ page: 'home' });
  }, []);

  // Cmd+K (Ctrl+K elsewhere) jumps to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [splashDone]);

  const splash = splashGone ? null : (
    <Splash done={ready} onFinished={finishSplash} onGone={removeSplash} />
  );
  if (!splashDone) return splash;

  // The main page fades in behind the splash while the splash fades out.
  return (
    <>
      {splash}
      <div
        className="app app-enter"
        style={{ gridTemplateColumns: `${sidebarWidth}px minmax(0, 1fr)` }}
      >
        <Sidebar
          specs={specs}
          route={route}
          onNavigate={setRoute}
          onAddFolder={addFolder}
          syncStatus={status}
          onRemoveFailed={addRemoveFailed}
          github={github}
          onConnect={connectGithub}
          query={query}
          onQuery={changeQuery}
          searchRef={searchRef}
          onDetails={showDetails}
          onSettings={openSettings}
          width={sidebarWidth}
          onWidthChange={setSidebarWidth}
          onWidthCommit={commitWidth}
          getMaxWidth={getMaxSidebar}
        />
        <main className="main">
          <StatusBanner
            status={status}
            vaultError={vaultError ?? startError}
            notices={notices}
            onDismissNotice={(text) =>
              setNotices((prev) => prev.filter((t) => t !== text))
            }
            onReview={reviewNew}
            onSkip={skipNew}
          />
          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button
                type="button"
                className="notice-close"
                onClick={() => setNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {github?.kind === 'paused' && detailsOpen && (
            <SyncPausedPanel
              state={github}
              onDismiss={() => setDetailsOpen(false)}
            />
          )}
          {/* Keyed by page, so choosing another page in the sidebar also clears a failure. */}
          <ErrorBoundary
            key={route.page === 'spec' ? route.id : 'home'}
            onHome={goHome}
          >
            {current ? (
              <Viewer
                key={current.id}
                spec={current}
                onHistoryLayout={setHistory}
              />
            ) : (
              <div className="page-wrap">
                {/* After a startup failure the banner explains it; "No specs found yet" would mislead. */}
                {!(startError && specs.length === 0) && (
                  <Home
                    query={query}
                    specs={specs}
                    onOpen={(id) => setRoute({ page: 'spec', id })}
                  />
                )}
              </div>
            )}
          </ErrorBoundary>
        </main>
        {pick && (
          <ChooseFilesDialog
            mode={pick.mode}
            folder={folderName(pick.path)}
            files={pick.files}
            initial={pick.initial}
            automatic={pick.automatic}
            truncated={pick.truncated}
            onSubmit={submitPick}
            onCancel={cancelPick}
          />
        )}
        {settingsOpen &&
          !connectOpen &&
          github &&
          'repo' in github &&
          github.kind !== 'confirm-takeover' && (
            <GithubSettingsDialog repo={github.repo} onClose={closeSettings} />
          )}
        {connectOpen &&
          (github?.kind === 'confirm-takeover' ? (
            <ContinueDialog state={github} onClose={closeConnect} />
          ) : (
            <ConnectDialog state={github} onClose={closeConnect} />
          ))}
      </div>
    </>
  );
}
