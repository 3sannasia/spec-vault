import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { GithubState, SpecSummary, SyncStatus } from '../../shared/types';
import type { Route } from '../App';
import { isGithubConnected } from '../../shared/githubConnected';
import { buildTree, type FolderNode } from '../lib/sidebarTree';
import { TYPE_LABELS } from '../lib/typeLabels';
import { BackupView } from './BackupView';
import { DeleteConfirm, type DeleteTarget } from './DeleteConfirm';
import { useLockConfirm } from './LockConfirm';
import {
  Chevron,
  CodeIcon,
  FolderIcon,
  LogoIcon,
  SearchIcon,
  SpinIcon,
  UploadIcon,
  XIcon,
} from './SidebarIcons';
import { SidebarResizer } from './SidebarResizer';
import { SpecRow } from './SpecRow';
import { SyncFooter } from './SyncFooter';
import { TOOL_BRANDS, ToolBadge } from './ToolBadge';

export { TYPE_LABELS };

const NEUTRAL = { color: '#7a776d', line: '#cfcabd', tint: '#ebe9e2' };

/** The Backup tile's dot and the status words in its accessible name. */
function backupStatus(kind: GithubState['kind'] | undefined): {
  dot: 'wait' | 'red' | null;
  words: string | null;
} {
  if (kind === 'uploading' || kind === 'waiting' || kind === 'pushing')
    return { dot: 'wait', words: 'backing up' }; // shown as the spinner, not a dot
  if (kind === 'error' || kind === 'paused')
    return { dot: 'red', words: 'needs attention' };
  if (kind === undefined || kind === 'idle') return { dot: null, words: null };
  // Not connected shows no dot: the footer's Connect GitHub already says so.
  return { dot: null, words: 'not connected' };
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
  getMaxWidth?: () => number;
}

function TrashIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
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
  getMaxWidth,
}: Props) {
  const selectedId = route.page === 'spec' ? route.id : null;
  // Which view the scroll area shows lasts for the session only.
  const [view, setView] = useState<'folders' | 'backup'>('folders');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [backupClosed, setBackupClosed] = useState<ReadonlySet<string>>(
    new Set(BACKUP_CLOSED_BY_DEFAULT),
  );
  const confirmLock = useLockConfirm();
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);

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

  const deleteSpec = useCallback(
    (s: SpecSummary) =>
      setDeleting({ name: s.name, kind: 'spec', ids: [s.id] }),
    [],
  );

  const renderSpecs = (
    items: SpecSummary[],
    line: string,
    indented: boolean,
    deletable = false,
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
          onDelete={deletable ? deleteSpec : undefined}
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
          ) : f.key === 'removed' ? (
            <TrashIcon size={18} />
          ) : (
            <FolderIcon size={18} stroke={NEUTRAL.color} />
          )}
          <span className="folder-name">{f.label}</span>
        </button>
        {open && (
          <div className="guide" style={{ borderLeftColor: brand.line }}>
            {f.key === 'removed' && (
              <div className="group-note">
                Previous saved versions still exist
              </div>
            )}
            {f.children.length === 0
              ? renderSpecs(f.specs, brand.line, false, f.key === 'removed')
              : f.children.map((c) => {
                  const cOpen = !closed.has(c.key);
                  return (
                    <div key={c.key}>
                      {c.key.startsWith('deleted-project:') ? (
                        <div className="folder-row-wrap">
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
                            aria-label={`Delete ${c.label} from Spec Vault`}
                            title="Delete from Spec Vault"
                            onClick={() =>
                              setDeleting({
                                name: c.label,
                                kind: 'project',
                                ids: c.specs.map((s) => s.id),
                              })
                            }
                          >
                            <XIcon />
                          </button>
                        </div>
                      ) : c.key.startsWith('project:') &&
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
                      {cOpen &&
                        renderSpecs(
                          c.specs,
                          brand.line,
                          true,
                          c.key.startsWith('deleted-project:'),
                        )}
                    </div>
                  );
                })}
            {f.children.length > 0 &&
              f.specs.length > 0 &&
              renderSpecs(f.specs, brand.line, false, f.key === 'removed')}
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
              connected={github !== null && isGithubConnected(github.kind)}
              selectedId={selectedId}
              isClosed={(key) => backupClosed.has(key)}
              onToggle={toggleBackupGroup}
              onOpen={openSpec}
              onToggleLock={toggleLock}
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
            <FolderIcon size={13} stroke="currentColor" />
            Add folder
          </button>
        </div>
      </nav>
      {confirmLock.dialog}
      {deleting && (
        <DeleteConfirm
          target={deleting}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const { ids } = deleting;
            setDeleting(null);
            window.specVault.deleteSpecs(ids).catch(() => undefined);
          }}
        />
      )}
      <SidebarResizer
        width={width}
        onChange={onWidthChange}
        getMax={getMaxWidth}
        onCommit={onWidthCommit}
      />
    </div>
  );
}
