import { useEffect, useRef, useState } from 'react';
import type {
  GithubState,
  SkippedFile,
  SpecSummary,
  VersionInfo,
} from '../../shared/types';
import { diffLines } from '../lib/diff';
import { clockTime, monthDay } from '../lib/groupByDay';
import { relativeTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { HistoryPanel } from './HistoryPanel';
import { useLockConfirm } from './LockConfirm';
import { TYPE_LABELS } from '../lib/typeLabels';

const REMOVED_NOTE = 'The original file was removed. Its history is kept here.';
const COPIED_MS = 1500;
const SKIPPED_TEXT: Record<SkippedFile['reason'], string> = {
  binary: 'Not saved: binary file',
  'too-large': 'Not saved: over 1 MB',
  'ignored-folder': 'Not saved: ignored folder',
  'too-many-files': 'Not saved: too many files in this skill',
};

interface Props {
  spec: SpecSummary;
  /** Called after markOpened resolves, so the list can be re-fetched and the dot cleared. */
  onOpened?: () => void;
}

/** Render with `key={spec.id}` so each spec starts with fresh selection and copy state. */
export function Viewer({ spec, onOpened }: Props) {
  const now = useNow();
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(true);
  const [copied, setCopied] = useState(false);
  const [lastPushAt, setLastPushAt] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const openedId = useRef<string | null>(null);
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;

  // Mark opened on open, and again for each new version while the user is looking at it.
  // Also (re)load the version list whenever the stored content changes.
  useEffect(() => {
    const api = window.specVault;
    const id = spec.id;
    let alive = true;
    const firstForSpec = openedId.current !== id;
    openedId.current = id;

    const mark = () => {
      api
        .markOpened(id)
        .then(() => onOpenedRef.current?.())
        .catch(() => undefined);
    };
    let offFocus = () => {};
    if (firstForSpec || document.hasFocus()) {
      mark();
    } else {
      const onFocus = () => {
        offFocus();
        mark();
      };
      window.addEventListener('focus', onFocus);
      offFocus = () => window.removeEventListener('focus', onFocus);
    }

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
      offFocus();
    };
  }, [spec.id, spec.contentHash, spec.updatedAt]);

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

  // The last push time drives the check marks in the history.
  useEffect(() => {
    const api = window.specVault;
    let alive = true;
    const apply = (s: GithubState) => {
      if (alive) setLastPushAt('lastPushAt' in s ? s.lastPushAt : null);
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

  const shownVersion = versions?.find((v) => v.oid === shownOid);
  const lines =
    viewingOlder &&
    highlight &&
    shownText !== undefined &&
    currentText !== undefined
      ? diffLines(shownText, currentText)
      : null;

  return (
    <div className="viewer">
      {confirmLock.dialog}
      <div className="page-wrap">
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
          <div className="titlerow">
            <h1 className="ttl">{spec.name}</h1>
            <button
              type="button"
              className="btn copy"
              onClick={copy}
              disabled={shownText === undefined}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="meta">
            {TYPE_LABELS[spec.type]} · {spec.tool} · Updated{' '}
            {relativeTime(spec.updatedAt, now)}
          </p>
          {spec.syncStatus === 'ok' && (
            <div className="sync-row">
              <span className="chip">On GitHub · up to date</span>
              {spec.githubUrl && !locked && (
                <button type="button" className="btn" onClick={openOnGitHub}>
                  Open on GitHub
                </button>
              )}
            </div>
          )}
          {spec.syncStatus !== 'ok' &&
            spec.githubUrl &&
            !locked &&
            spec.syncStatus !== 'none' && (
              <div className="sync-row">
                <button type="button" className="btn" onClick={openOnGitHub}>
                  Open on GitHub
                </button>
              </div>
            )}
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
            <p className="hint">
              {locked
                ? "Not pushed to GitHub. Earlier versions already pushed stay in the repo's history there."
                : 'Keep this spec on this Mac only. It will never be pushed to GitHub.'}
            </p>
          </div>
          {spec.sourceRemoved && <p className="note">{REMOVED_NOTE}</p>}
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
      {versions && versions.length > 0 && (
        <HistoryPanel
          versions={versions}
          shownOid={shownOid}
          now={now}
          pushedUntil={spec.syncStatus === 'none' || locked ? null : lastPushAt}
          onSelect={(oid) => {
            if (oid === currentOid) backToCurrent();
            else setSelected(oid);
          }}
        />
      )}
    </div>
  );
}
