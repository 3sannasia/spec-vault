import { useCallback, useEffect, useState } from 'react';
import type { GithubState, SpecSummary } from '../../shared/types';
import type { Route } from '../App';
import { buildTree, type FolderNode } from '../lib/sidebarTree';
import { TYPE_LABELS } from '../lib/typeLabels';
import { SidebarResizer } from './SidebarResizer';
import { SpecRow } from './SpecRow';
import { SyncFooter } from './SyncFooter';
import { SyncSettings } from './SyncSettings';
import { TOOL_BRANDS, ToolBadge } from './ToolBadge';

export { TYPE_LABELS };

const NEUTRAL = { color: '#7a776d', line: '#cfcabd', tint: '#ebe9e2' };

interface Props {
  specs: SpecSummary[];
  route: Route;
  onNavigate: (route: Route) => void;
  onAddFolder: () => void;
  github: GithubState | null;
  onConnect: () => void;
  onDetails?: () => void;
  /** Opens the GitHub settings (repo name, Disconnect) while connected. */
  onSettings?: () => void;
  width: number;
  onWidthChange: (px: number) => void;
  onWidthCommit: (px: number) => void;
}

function Chevron({ open, size }: { open: boolean; size: number }) {
  return (
    <svg
      aria-hidden="true"
      className="chev"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: `rotate(${open ? 90 : 0}deg)` }}
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function FolderIcon({ size, stroke, fill }: { size: number; stroke: string; fill?: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ?? 'none'}
      stroke={stroke}
      strokeWidth={2}
      strokeLinejoin="round"
      style={{ flex: 'none' }}
    >
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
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
  github,
  onConnect,
  onDetails,
  onSettings,
  width,
  onWidthChange,
  onWidthCommit,
}: Props) {
  const selectedId = route.page === 'spec' ? route.id : null;
  // Which view the scroll area shows lasts for the session only.
  const [syncOpen, setSyncOpen] = useState(false);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());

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

  const toggleLock = useCallback((s: SpecSummary) => {
    void window.specVault.setLocked(s.id, s.syncStatus !== 'local');
  }, []);

  const tree = buildTree(specs);
  const kind = github?.kind;
  const attention = kind === 'error' || kind === 'paused';
  const tileLabel =
    kind === 'uploading' || kind === 'waiting' || kind === 'pushing'
      ? 'Backing up…'
      : kind === 'idle'
        ? 'Backed up'
        : attention
          ? 'Needs attention'
          : 'Not backed up';

  const openSpec = useCallback((id: string) => onNavigate({ page: 'spec', id }), [onNavigate]);

  const renderSpecs = (items: SpecSummary[], line: string, indented: boolean) => (
    <ul className={indented ? 'spec-list indented' : 'spec-list flat'} style={indented ? { borderLeftColor: line } : undefined}>
      {items.map((s) => (
        <SpecRow key={s.id} spec={s} selected={s.id === selectedId} onOpen={openSpec} onToggleLock={toggleLock} />
      ))}
    </ul>
  );

  const renderFolder = (f: FolderNode) => {
    const open = !closed.has(f.key);
    const brand = f.tool ? TOOL_BRANDS[f.tool] : NEUTRAL;
    return (
      <li key={f.key} className="folder">
        <button type="button" className="folder-row top" aria-expanded={open} onClick={() => toggleFolder(f.key)}>
          <Chevron open={open} size={14} />
          {f.tool ? <ToolBadge tool={f.tool} /> : <FolderIcon size={18} stroke={NEUTRAL.color} />}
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
                      {c.key.startsWith('project:') ? (
                        <div
                          className="folder-row-wrap"
                          onContextMenu={(e) => {
                            e.preventDefault();
                            window.specVault.showFolderMenu(c.key.slice('project:'.length)).catch(() => {});
                          }}
                        >
                          <button type="button" className="folder-row sub" aria-expanded={cOpen} onClick={() => toggleFolder(c.key)}>
                            <Chevron open={cOpen} size={12} />
                            <FolderIcon size={14} stroke={brand.color} fill={brand.tint} />
                            <span className="folder-name">{c.label}</span>
                          </button>
                          <button
                            type="button"
                            className="folder-remove"
                            aria-label={`Remove ${c.label} from Spec Vault`}
                            title={`Remove ${c.label} from Spec Vault`}
                            onClick={() => {
                              window.specVault.removeFolder(c.key.slice('project:'.length)).catch(() => {});
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      ) : (
                        <button type="button" className="folder-row sub" aria-expanded={cOpen} onClick={() => toggleFolder(c.key)}>
                          <Chevron open={cOpen} size={12} />
                          <FolderIcon size={14} stroke={brand.color} fill={brand.tint} />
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
        <div className="brand">Spec Vault</div>
        <div className="nav-row">
          <button
            type="button"
            className={`nav-home${route.page === 'home' ? ' sel' : ''}`}
            aria-current={route.page === 'home' ? 'page' : undefined}
            onClick={() => {
              setSyncOpen(false);
              onNavigate({ page: 'home' });
            }}
          >
            Home
          </button>
          <button
            type="button"
            className={`nav-home nav-sync${syncOpen ? ' sel' : ''}`}
            aria-pressed={syncOpen}
            onClick={() => setSyncOpen((v) => !v)}
          >
            {attention && <span className="attention-dot" aria-hidden="true" />}
            {tileLabel}
          </button>
        </div>
        {/* Only the folder tree scrolls; the sync footer and Add folder stay pinned at the bottom. */}
        <div className="side-scroll" data-testid="side-scroll">
          {syncOpen ? (
            <SyncSettings
              specs={specs}
              github={github}
              selectedId={selectedId}
              onOpen={openSpec}
              onToggleLock={toggleLock}
              onConnect={onConnect}
              onBack={() => setSyncOpen(false)}
            />
          ) : (
            <ul className="folders">{tree.map(renderFolder)}</ul>
          )}
        </div>
        <div className="side-foot">
          <SyncFooter state={github} onConnect={onConnect} onDetails={onDetails} onSettings={onSettings} />
          <button type="button" className="add-folder" onClick={onAddFolder}>
            Add folder
          </button>
        </div>
      </nav>
      <SidebarResizer width={width} onChange={onWidthChange} onCommit={onWidthCommit} />
    </div>
  );
}
