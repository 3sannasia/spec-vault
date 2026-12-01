import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { GithubState, SpecSummary, SyncStatus } from '../../shared/types';
import type { Route } from '../App';
import { buildTree, type FolderNode } from '../lib/sidebarTree';
import { TYPE_LABELS } from '../lib/typeLabels';
import { BackupView } from './BackupView';
import { useLockConfirm } from './LockConfirm';
import {
  Chevron,
  CodeIcon,
  FolderIcon,
  LogoIcon,
  SearchIcon,
  SpinIcon,
  UploadIcon,
} from './SidebarIcons';
import { SidebarResizer } from './SidebarResizer';
import { SpecRow } from './SpecRow';
import { SyncFooter } from './SyncFooter';
import { TOOL_BRANDS, ToolBadge } from './ToolBadge';

export { TYPE_LABELS };

const NEUTRAL = { color: '#7a776d', line: '#cfcabd', tint: '#ebe9e2' };

/** Connected, or at least connecting is over: the Backup view has no "Connect GitHub" line. */
const CONNECTED = new Set<GithubState['kind']>([
  'uploading',
  'idle',
  'waiting',
  'pushing',
  'error',
  'paused',
]);

/** The Backup tile's dot and the status words in its accessible name. */
function backupStatus(kind: GithubState['kind'] | undefined): {
  dot: 'wait' | 'clay' | 'red' | null;
  words: string | null;
} {
  if (kind === 'uploading' || kind === 'waiting' || kind === 'pushing')
    return { dot: 'wait', words: 'backing up' }; // shown as the spinner, not a dot
  if (kind === 'error' || kind === 'paused')
    return { dot: 'red', words: 'needs attention' };
  if (kind === undefined || kind === 'idle') return { dot: null, words: null };
  return { dot: 'clay', words: 'not connected' };
}

/** Backed up starts collapsed in the Backup view; open/closed there lasts for the session only. */
const BACKUP_CLOSED_BY_DEFAULT = ['b:backed'];

interface Props {
  specs: SpecSummary[];
  route: Route;
  onNavigate: (route: Route) => void;
  onAddFolder: () => void;
  /** Which folders the user added; only those can be removed. */
  syncStatus: SyncStatus | null;
  /** A removal failed; the app shows a banner. */
  onRemoveFailed: (folder: string) => void;
  github: GithubState | null;
  onConnect: () => void;
  /** The search text. App owns it and shows the search page while it changes. */
  query: string;
  onQuery: (query: string) => void;
  /** Lets App focus the box on Cmd+K. */
  searchRef?: RefObject<HTMLInputElement | null>;
  onDetails?: () => void;
  /** Opens the GitHub settings (repo name, Disconnect) while connected. */
  onSettings?: () => void;
  width: number;
  onWidthChange: (px: number) => void;
  onWidthCommit: (px: number) => void;
}

function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </svg>
  );
}

export function Sidebar({
  specs,
  route,
  onNavigate,
  onAddFolder,
  syncStatus,
  onRemoveFailed,
  github,
  onConnect,
  query,
  onQuery,
  searchRef,
  onDetails,
  onSettings,
  width,
  onWidthChange,
  onWidthCommit,
}: Props) {
  const selectedId = route.page === 'spec' ? route.id : null;
  // Which view the scroll area shows lasts for the session only.
  const [view, setView] = useState<'folders' | 'backup'>('folders');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [backupClosed, setBackupClosed] = useState<ReadonlySet<string>>(
    new Set(BACKUP_CLOSED_BY_DEFAULT),
  );
  const confirmLock = useLockConfirm();

  useEffect(() => {
    let alive = true;
    window.specVault.getClosedFolders().then(
      (keys) => {
        if (alive) setClosed(new Set(keys));
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  const toggleFolder = (key: string) => {
    const opening = closed.has(key);
    const next = new Set(closed);
    if (opening) next.delete(key);
    else next.add(key);
    setClosed(next);
    void window.specVault.setFolderOpen(key, opening);
  };

  const toggleBackupGroup = useCallback((key: string) => {
    setBackupClosed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  const toggleLock = useCallback(
    (s: SpecSummary) => confirmLock.request(s),
    [confirmLock.request],
  );

  const tree = buildTree(specs);
  const status = backupStatus(github?.kind);
  const backupLabel = status.words ? `Backup, ${status.words}` : 'Backup';

  const openSpec = useCallback(
    (id: string) => onNavigate({ page: 'spec', id }),
    [onNavigate],
  );

  const renderSpecs = (
    items: SpecSummary[],
    line: string,
    indented: boolean,
  ) => (
    <ul
      className={indented ? 'spec-list indented' : 'spec-list flat'}
      style={indented ? { borderLeftColor: line } : undefined}
    >
      {items.map((s) => (
        <SpecRow
          key={s.id}
          spec={s}
          selected={s.id === selectedId}
          onOpen={openSpec}
          onToggleLock={toggleLock}
        />
      ))}
    </ul>
  );

  const renderFolder = (f: FolderNode) => {
    const open = !closed.has(f.key);
    const brand = f.tool ? TOOL_BRANDS[f.tool] : NEUTRAL;
    return (
      <li key={f.key} className="folder">
        <button
          type="button"
          className="folder-row top"
          aria-expanded={open}
          onClick={() => toggleFolder(f.key)}
        >
          <Chevron open={open} size={14} />
          {f.tool ? (
            <ToolBadge tool={f.tool} />
          ) : f.key === 'projects' ? (
            <CodeIcon size={18} />
          ) : (
            <FolderIcon size={18} stroke={NEUTRAL.color} />
          )}
          <span className="folder-name">{f.label}</span>
        </button>
        {open && (
          <div className="guide" style={{ borderLeftColor: brand.line }}>
            {f.children.length === 0
              ? renderSpecs(f.specs, brand.line, false)
              : f.children.map((c) => {
                  const cOpen = !closed.has(c.key);
                  return (
                    <div key={c.key}>
                      {c.key.startsWith('project:') &&
                      syncStatus?.addedFolders.includes(
                        c.key.slice('project:'.length),
                      ) ? (
                        <div
                          className="folder-row-wrap"
                          onContextMenu={(e) => {
                            e.preventDefault();
                            window.specVault
                              .showFolderMenu(c.key.slice('project:'.length))
                              .catch(() => {});
                          }}
                        >
                          <button
                            type="button"
                            className="folder-row sub"
                            aria-expanded={cOpen}
                            onClick={() => toggleFolder(c.key)}
                          >
                            <Chevron open={cOpen} size={12} />
                            <FolderIcon
                              size={14}
                              stroke={brand.color}
                              fill={brand.tint}
                            />
                            <span className="folder-name">{c.label}</span>
                          </button>
                          <button
                            type="button"
                            className="folder-remove"
                            aria-label={`Remove ${c.label} from Spec Vault`}
                            title={`Remove ${c.label} from Spec Vault`}
                            onClick={() => {
                              const folder = c.key.slice('project:'.length);
                              window.specVault
                                .removeFolder(folder)
                                .catch(() => onRemoveFailed(folder));
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="folder-row sub"
                          aria-expanded={cOpen}
                          onClick={() => toggleFolder(c.key)}
                        >
                          <Chevron open={cOpen} size={12} />
                          <FolderIcon
                            size={14}
                            stroke={brand.color}
                            fill={brand.tint}
                          />
                          <span className="folder-name">{c.label}</span>
                        </button>
                      )}
                      {cOpen && renderSpecs(c.specs, brand.line, true)}
                    </div>
                  );
                })}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="side-wrap" style={{ width }}>
      <nav className="side" aria-label="Specs">
        <div className="brand">
          <span>Spec Vault</span>
          <LogoIcon size={26} />
        </div>
        <div className="nav">
          <label className={`sbox${route.page === 'home' ? ' on' : ''}`}>
            <SearchIcon />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search specs"
              placeholder="Search specs"
              value={query}
              spellCheck={false}
              onChange={(e) => onQuery(e.currentTarget.value)}
              onFocus={() => {
                if (route.page !== 'home') onNavigate({ page: 'home' });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onQuery('');
              }}
            />
            <kbd>⌘K</kbd>
          </label>
          <div role="group" aria-label="Sidebar view" className="tiles">
            <button
              type="button"
              aria-pressed={view === 'folders'}
              onClick={() => setView('folders')}
            >
              <FolderIcon size={12} stroke="currentColor" />
              <span>Folders</span>
            </button>
            <button
              type="button"
              aria-pressed={view === 'backup'}
              aria-label={backupLabel}
              onClick={() => setView('backup')}
            >
              {status.dot === 'wait' ? (
                <SpinIcon size={12} color="currentColor" />
              ) : (
                <UploadIcon size={12} strokeWidth={2.4} />
              )}
              <span>Backup</span>
              {status.dot && status.dot !== 'wait' && (
                <span
                  className={`backup-dot dot-${status.dot}`}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </div>
        {/* Only the folder tree scrolls; the sync footer and Add folder stay pinned at the bottom. */}
        <div className="side-scroll" data-testid="side-scroll">
          {view === 'backup' ? (
            <BackupView
              specs={specs}
              // Until the GitHub state arrives, don't flash "Not backed up yet".
              connected={github === null || CONNECTED.has(github.kind)}
              selectedId={selectedId}
              isClosed={(key) => backupClosed.has(key)}
              onToggle={toggleBackupGroup}
              onOpen={openSpec}
              onToggleLock={toggleLock}
              onConnect={onConnect}
            />
          ) : (
            <ul className="folders">{tree.map(renderFolder)}</ul>
          )}
        </div>
        <div className="side-foot">
          <SyncFooter
            state={github}
            onConnect={onConnect}
            onDetails={onDetails}
            onSettings={onSettings}
          />
          <button type="button" className="add-folder" onClick={onAddFolder}>
            Add folder
          </button>
        </div>
      </nav>
      {confirmLock.dialog}
      <SidebarResizer
        width={width}
        onChange={onWidthChange}
        onCommit={onWidthCommit}
      />
    </div>
  );
}
