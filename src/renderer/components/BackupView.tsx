import type { SpecSummary } from '../../shared/types';
import { buildBackupGroups, type BackupGroup } from '../lib/sidebarTree';
import { Chevron, FolderIcon, UploadIcon } from './SidebarIcons';
import { SpecRow } from './SpecRow';
import { ToolBadge } from './ToolBadge';

interface Props {
  specs: SpecSummary[];
  /** Whether GitHub is connected; when not, a line offers to connect. */
  connected: boolean;
  selectedId: string | null;
  isClosed: (key: string) => boolean;
  onToggle: (key: string) => void;
  onOpen: (id: string) => void;
  onToggleLock: (spec: SpecSummary) => void;
  onConnect: () => void;
}

const LOOK: Record<BackupGroup['key'], { color: string; line: string }> = {
  locked: { color: '#4a4740', line: '#c9c4b5' },
  needs: { color: '#b5562f', line: '#ecc9b8' },
  backed: { color: '#3f6b2a', line: '#cfdcc0' },
};

function GroupIcon({
  kind,
  color,
}: {
  kind: BackupGroup['key'];
  color: string;
}) {
  const svg = {
    width: 12,
    height: 12,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <span
      className="group-icon"
      aria-hidden="true"
      style={{ background: color }}
    >
      {kind === 'locked' && (
        <svg {...svg} strokeWidth={2.6}>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      )}
      {kind === 'needs' && <UploadIcon size={12} strokeWidth={2.8} />}
      {kind === 'backed' && (
        <svg {...svg} strokeWidth={3}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
    </span>
  );
}

function noteFor(s: SpecSummary): string | undefined {
  if (s.syncStatus === 'error') return "Couldn't back up";
  return undefined;
}

/**
 * The sidebar's Backup view: the folder tree's look, grouped by where each spec stands.
 * The group's upload icon starts the full backup, and a spec's own icon backs up that spec alone.
 */
export function BackupView({
  specs,
  connected,
  selectedId,
  isClosed,
  onToggle,
  onOpen,
  onToggleLock,
  onConnect,
}: Props) {
  const backUpNow = () => {
    window.specVault.pushNow().catch(() => undefined);
  };
  const backUpOne = (id: string) => {
    window.specVault.pushSpec(id).catch(() => undefined);
  };
  const groups = buildBackupGroups(specs);
  return (
    <div className="backup-view">
      {!connected && (
        <div className="backup-offline">
          <span>Not backed up yet</span>
          <button type="button" className="footer-btn" onClick={onConnect}>
            Connect GitHub
          </button>
        </div>
      )}
      <ul className="folders">
        {groups.map((g) => {
          const key = `b:${g.key}`;
          const open = !isClosed(key);
          const look = LOOK[g.key];
          return (
            <li key={g.key} className="folder">
              <div className="backup-head">
                <button
                  type="button"
                  className="folder-row top"
                  aria-expanded={open}
                  onClick={() => onToggle(key)}
                >
                  <Chevron open={open} size={14} />
                  <GroupIcon kind={g.key} color={look.color} />
                  <span className="folder-name">
                    {g.key === 'backed' ? `${g.label} · ${g.count}` : g.label}
                  </span>
                </button>
                {g.key === 'needs' && (
                  <button
                    type="button"
                    className="head-push"
                    aria-label="Back up all now"
                    title="Back up all now"
                    onClick={backUpNow}
                  >
                    <UploadIcon size={14} strokeWidth={2.4} />
                  </button>
                )}
              </div>
              {open && (
                <div className="guide" style={{ borderLeftColor: look.line }}>
                  {g.tools.map((t) => {
                    const tOpen = !isClosed(t.key);
                    return (
                      <div key={t.key}>
                        <button
                          type="button"
                          className="folder-row sub"
                          aria-expanded={tOpen}
                          onClick={() => onToggle(t.key)}
                        >
                          <Chevron open={tOpen} size={12} />
                          {t.tool ? (
                            <ToolBadge tool={t.tool} />
                          ) : (
                            <FolderIcon size={14} stroke="#7a776d" />
                          )}
                          <span className="folder-name">{t.label}</span>
                        </button>
                        {tOpen && (
                          <ul
                            className="spec-list indented"
                            style={{ borderLeftColor: look.line }}
                          >
                            {t.specs.map((s) => (
                              <SpecRow
                                key={s.id}
                                spec={s}
                                selected={s.id === selectedId}
                                onOpen={onOpen}
                                onToggleLock={onToggleLock}
                                onBackUp={
                                  g.key === 'needs' ? backUpOne : undefined
                                }
                                note={noteFor(s)}
                              />
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                  {g.key === 'locked' && (
                    <div className="group-note">
                      New edits stay on this Mac. GitHub keeps the last
                      backed-up copy.
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
