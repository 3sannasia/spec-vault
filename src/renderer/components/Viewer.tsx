import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GithubState,
  SkippedFile,
  SpecSummary,
  VersionInfo,
} from '../../shared/types';
import { diffLines } from '../lib/diff';
import { clockTime, monthDay } from '../lib/groupByDay';
import { useNow } from '../lib/useNow';
import { FALLBACK_MIN, HistoryPanel } from './HistoryPanel';
import { HISTORY_DEFAULT_WIDTH, HISTORY_MAX_WIDTH } from './HistoryResizer';
import { useLockConfirm } from './LockConfirm';
import { TYPE_LABELS } from '../lib/typeLabels';
import { MarkdownIcon } from './SidebarIcons';

const GONE_NOTE: Record<'file' | 'project' | 'unchosen', string> = {
  file: 'The original file was deleted. Every saved version is still here. Use Copy to get it back.',
  project:
    'You removed this project folder. Every saved version is still here. Use Copy to get it back.',
  unchosen:
    'You took this file out of Spec Vault. Every saved version is still here. Use Copy to get it back.',
};
const COPIED_MS = 1200;
/** The text column never gets narrower than this. */
export const MIN_TEXT_WIDTH = 320;
const SKIPPED_TEXT: Record<SkippedFile['reason'], string> = {
  binary: 'Not saved: binary file',
  'too-large': 'Not saved: over 1 MB',
  'ignored-folder': 'Not saved: ignored folder',
  'too-many-files': 'Not saved: too many files in this skill',
};

export interface HistoryLayout {
  /** The panel is on screen. */
  shown: boolean;
  /** Its measured minimum width (0 when not shown). */
  min: number;
}

interface Props {
  spec: SpecSummary;
  /** Told whenever the panel shows, hides or its minimum changes, so the window can keep room for it. */
  onHistoryLayout?: (layout: HistoryLayout) => void;
}

const baseName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

const ICON = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  width: 16,
  height: 16,
  'aria-hidden': true,
} as const;

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" {...ICON}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h8" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" {...ICON} stroke="#3f6b2a" strokeWidth={2.6}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function GithubIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" {...ICON} strokeWidth={2.1}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </svg>
  );
}

/** Render with `key={spec.id}` so each spec starts with fresh selection and copy state. */
export function Viewer({ spec, onHistoryLayout }: Props) {
  const now = useNow();
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(true);
  const [copied, setCopied] = useState(false);
  // Changes when a push lands or the connection changes, so the ✓ marks are read again.
  const [pushKey, setPushKey] = useState<string>('');
  // null until the saved panel state has been read, so a hidden panel never flashes.
  const [panel, setPanel] = useState<{ open: boolean; width: number } | null>(
    null,
  );
  const [histMin, setHistMin] = useState(FALLBACK_MIN);
  const viewerEl = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(() => {
    let alive = true;
    const fallback = { open: true, width: HISTORY_DEFAULT_WIDTH };
    Promise.resolve()
      .then(() => window.specVault.getHistoryPanel())
      .then(
        (p) => p ?? fallback,
        () => fallback,
      )
      .then((p) => {
        if (alive) setPanel(p);
      });
    return () => {
      alive = false;
    };
  }, []);

  // (Re)load the version list whenever the stored content changes.
  useEffect(() => {
    const api = window.specVault;
    const id = spec.id;
    let alive = true;
    api
      .listVersions(id)
      .then((list) => {
        if (alive) setVersions(list);
      })
      .catch(() => {
        if (alive) setVersions((prev) => prev ?? []);
      });

    return () => {
      alive = false;
    };
  }, [spec.id, spec.contentHash, spec.updatedAt, pushKey]);

  const currentOid = versions?.[0]?.oid ?? null;
  const shownOid =
    selected && versions?.some((v) => v.oid === selected)
      ? selected
      : currentOid;
  const viewingOlder = shownOid !== null && shownOid !== currentOid;

  // Fetch the text of the current and shown versions (blobs never change, so cache by oid).
  const pending = useRef(new Set<string>());
  const liveId = useRef(spec.id);
  liveId.current = spec.id;
  useEffect(() => {
    const id = spec.id;
    for (const oid of new Set([currentOid, shownOid])) {
      if (oid === null || oid in texts) continue;
      const key = `${id}:${oid}`;
      if (pending.current.has(key)) continue;
      pending.current.add(key);
      window.specVault
        .readVersion(id, oid)
        .then((text) => {
          if (liveId.current === id) setTexts((t) => ({ ...t, [oid]: text }));
        })
        .catch(() => undefined)
        .finally(() => pending.current.delete(key));
    }
  }, [spec.id, currentOid, shownOid, texts]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  // A new push (or connecting or disconnecting) can change which versions are on GitHub.
  useEffect(() => {
    const api = window.specVault;
    let alive = true;
    const apply = (s: GithubState) => {
      if (alive)
        setPushKey(
          'lastPushAt' in s ? `on:${s.lastPushAt ?? ''}` : 'disconnected',
        );
    };
    api
      .getGithubState()
      .then(apply)
      .catch(() => undefined);
    const off = api.onGithubState(apply);
    return () => {
      alive = false;
      off();
    };
  }, []);

  const shownText = shownOid !== null ? texts[shownOid] : undefined;
  const currentText = currentOid !== null ? texts[currentOid] : undefined;

  const copy = () => {
    if (shownText === undefined) return;
    window.specVault
      .copyText(shownText)
      .then(() => {
        clearTimeout(copyTimer.current);
        setCopied(true);
        copyTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
      })
      .catch(() => undefined);
  };

  const locked = spec.syncStatus === 'local';
  const confirmLock = useLockConfirm();
  const openOnGitHub = () => {
    window.specVault.openOnGitHub(spec.id).catch(() => undefined);
  };

  const backToCurrent = () => {
    setSelected(null);
    setHighlight(true);
  };

  const project = spec.scope === 'project' ? [baseName(spec.rootPath)] : [];
  const crumbs: React.ReactNode[] =
    spec.tool === 'Markdown'
      ? [
          <>
            <MarkdownIcon size={13} />
            Markdown
          </>,
          ...project,
        ]
      : [spec.tool, TYPE_LABELS[spec.type], ...project];
  const showGithub =
    !!spec.githubUrl && !locked && !spec.deleted && spec.syncStatus !== 'none';

  const panelOpen = panel?.open ?? true;
  const toggleHistory = () => {
    const open = !panelOpen;
    setPanel((p) => ({ width: HISTORY_DEFAULT_WIDTH, ...p, open }));
    if (!open) backToCurrent();
    window.specVault.setHistoryPanel({ open }).catch(() => undefined);
  };
  const showPanel = panel !== null && panel.open && !!versions?.length;
  const maxHistory = () => {
    const room = (viewerEl.current?.clientWidth ?? 0) - MIN_TEXT_WIDTH;
    return room > 0 ? room : HISTORY_MAX_WIDTH;
  };
  const changeWidth = useCallback(
    (width: number) => setPanel((p) => p && { ...p, width }),
    [],
  );
  const commitWidth = useCallback(
    (width: number) =>
      void window.specVault.setHistoryPanel({ width }).catch(() => undefined),
    [],
  );
  useEffect(() => {
    onHistoryLayout?.({ shown: showPanel, min: showPanel ? histMin : 0 });
  }, [onHistoryLayout, showPanel, histMin]);
  useEffect(
    () => () => onHistoryLayout?.({ shown: false, min: 0 }),
    [onHistoryLayout],
  );

  const shownVersion = versions?.find((v) => v.oid === shownOid);
  const lines =
    viewingOlder &&
    highlight &&
    shownText !== undefined &&
    currentText !== undefined
      ? diffLines(shownText, currentText)
      : null;

  return (
    <div className="viewer" ref={viewerEl}>
      {confirmLock.dialog}
      <div className="page-wrap">
        <div className="vbar">
          <div className="crumbs">
            {crumbs.map((c, i) => (
              <span key={i}>
                {i > 0 && <span className="sep">{'\u203A'}</span>}
                {c}
              </span>
            ))}
            {spec.deleted && <span className="tag del">Deleted</span>}
          </div>
          <div className="ibtns">
            <button
              type="button"
              className="ib"
              title={copied ? 'Copied' : 'Copy this version'}
              aria-label={copied ? 'Copied' : 'Copy this version'}
              onClick={copy}
              disabled={shownText === undefined}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
            {showGithub && (
              <button
                type="button"
                className="ib"
                title="Open on GitHub"
                aria-label="Open on GitHub"
                onClick={openOnGitHub}
              >
                <GithubIcon />
              </button>
            )}
            <button
              type="button"
              className="ib"
              aria-pressed={panelOpen}
              aria-label="Version history"
              title={
                panelOpen ? 'Hide version history' : 'Show version history'
              }
              onClick={toggleHistory}
            >
              <ClockIcon />
            </button>
          </div>
        </div>
        <article className="page">
          {viewingOlder && shownVersion && (
            <div className="banner" role="status">
              <span>
                Viewing an earlier version from{' '}
                {monthDay(new Date(shownVersion.at), now)},{' '}
                {clockTime(new Date(shownVersion.at))}
              </span>
              <span className="grow" />
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={highlight}
                  onChange={(e) => setHighlight(e.target.checked)}
                />
                Highlight changes
              </label>
              <button type="button" className="btn" onClick={backToCurrent}>
                Back to current
              </button>
            </div>
          )}
          <h1 className="ttl vtitle">{spec.name}</h1>
          {spec.syncStatus === 'ok' && (
            <div className="sync-row">
              <span className="chip">On GitHub · up to date</span>
            </div>
          )}
          {spec.deleted ? (
            <p className="note">{GONE_NOTE[spec.deleted]}</p>
          ) : (
            <div className="lock-row">
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={locked}
                  onChange={(e) =>
                    confirmLock.request(spec, e.currentTarget.checked)
                  }
                />
                Always local
              </label>
              {locked && (
                <p className="hint">
                  {spec.onGithub
                    ? 'New edits stay on this Mac. GitHub keeps the last backed-up copy.'
                    : 'New edits stay on this Mac.'}
                </p>
              )}
            </div>
          )}
          {versions !== null && versions.length === 0 ? (
            <p className="muted">No saved versions yet.</p>
          ) : lines ? (
            <div className="content diff">
              {lines.map((l, i) => (
                <div
                  key={i}
                  className={`l${l.kind === 'same' ? '' : ` ${l.kind}`}`}
                >
                  {l.text}
                </div>
              ))}
            </div>
          ) : (
            shownText !== undefined && (
              <pre className="content">{shownText}</pre>
            )
          )}
          {(spec.files.length > 0 || spec.skipped.length > 0) && (
            <section className="skill-files" aria-label="Files in this skill">
              <h2 className="files-head">Files in this skill</h2>
              <ul>
                <li>
                  <span className="file-name">SKILL.md</span>{' '}
                  <span className="muted">shown above</span>
                </li>
                {spec.files.map((f) => (
                  <li key={f}>
                    <span className="file-name">{f}</span>
                  </li>
                ))}
                {spec.skipped.map((f) => (
                  <li key={f.path}>
                    <span className="file-name">{f.path}</span>{' '}
                    <span className="muted">{SKIPPED_TEXT[f.reason]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      </div>
      {showPanel && panel && versions && (
        <HistoryPanel
          versions={versions}
          shownOid={shownOid}
          now={now}
          width={panel.width}
          min={histMin}
          onMinChange={setHistMin}
          getMax={maxHistory}
          onWidthChange={changeWidth}
          onWidthCommit={commitWidth}
          onSelect={(oid) => {
            if (oid === currentOid) backToCurrent();
            else setSelected(oid);
          }}
        />
      )}
    </div>
  );
}
