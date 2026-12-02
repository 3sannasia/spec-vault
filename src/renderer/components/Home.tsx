import { useCallback, useEffect, useRef, useState } from 'react';
import type { MatchLine, SearchHit, SpecSummary } from '../../shared/types';
import { relativeTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { TYPE_LABELS } from '../lib/typeLabels';
import { useLockConfirm } from './LockConfirm';
import { MarkdownIcon } from './SidebarIcons';
import { StatusSwitch } from './StatusSwitch';

const SEARCH_DEBOUNCE_MS = 100;
const baseName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

interface Props {
  /** The text typed in the sidebar's search box. */
  query: string;
  specs: SpecSummary[];
  onOpen: (id: string) => void;
}

function HitLine({ line }: { line: MatchLine }) {
  return (
    <span className="row-hit">
      {line.file && <span className="hit-file">{line.file} </span>}
      <span className="hit-no">{line.number}</span>{' '}
      {line.text.slice(0, line.start)}
      <mark>{line.text.slice(line.start, line.end)}</mark>
      {line.text.slice(line.end)}
    </span>
  );
}

export function Home({ query, specs, onOpen }: Props) {
  const now = useNow();
  const confirmLock = useLockConfirm();
  const toggleLock = useCallback(
    (s: SpecSummary) => confirmLock.request(s),
    [confirmLock.request],
  );
  const trimmed = query.trim();
  // Main-process search, debounced. Only the newest answer is applied.
  const [found, setFound] = useState<{ q: string; hits: SearchHit[] } | null>(
    null,
  );
  const seq = useRef(0);
  useEffect(() => {
    if (!trimmed) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      window.specVault.searchSpecs(trimmed).then(
        (hits) => {
          if (mine === seq.current) setFound({ q: trimmed, hits });
        },
        () => {
          if (mine === seq.current) setFound({ q: trimmed, hits: [] });
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed]);

  if (specs.length === 0 && !trimmed) {
    return (
      <p className="empty">
        No specs found yet. Spec Vault looks in ~/.claude, ~/.cursor, ~/.codex
        and ~/.agents. Use "Add folder" to include a project.
      </p>
    );
  }
  const byId = new Map(specs.map((s) => [s.id, s]));
  const rowsToShow: { spec: SpecSummary; line: MatchLine | null }[] | null =
    trimmed
      ? found
        ? found.hits.flatMap((h) => {
            const spec = byId.get(h.id);
            return spec ? [{ spec, line: h.line }] : [];
          })
        : null
      : [...specs]
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .map((spec) => ({ spec, line: null }));
  const searched = found !== null && found.q === trimmed;
  return (
    <>
      {confirmLock.dialog}
      <h2 className="page-head">
        {trimmed ? `Results for “${trimmed}”` : 'Recent'}
      </h2>
      {rowsToShow && rowsToShow.length === 0 ? (
        searched || !trimmed ? (
          <p className="empty">No specs match “{trimmed}”.</p>
        ) : null
      ) : (
        <ul className="rows" aria-label="All specs">
          {(rowsToShow ?? []).map(({ spec: s, line }) => (
            <li key={s.id} className="row-item">
              <button
                type="button"
                className="row"
                onClick={() => onOpen(s.id)}
              >
                <span className="row-main">
                  <span className="row-title">
                    <span className="row-name">{s.name}</span>
                    {s.deleted && <span className="tag">Deleted</span>}
                    {s.syncStatus === 'local' && (
                      <span className="tag">Locked</span>
                    )}
                    {s.alsoUsedBy.map((t) => (
                      <span key={t} className="tag">
                        Also used by {t}
                      </span>
                    ))}
                  </span>
                  <span className="row-meta">
                    {s.tool === 'Markdown' ? (
                      <>
                        <MarkdownIcon size={12} />
                        Markdown · {baseName(s.rootPath)}
                      </>
                    ) : (
                      <>
                        {TYPE_LABELS[s.type]} · {s.tool}
                      </>
                    )}
                  </span>
                  {line && <HitLine line={line} />}
                </span>
                <span className="row-time">
                  {relativeTime(s.updatedAt, now)}
                </span>
              </button>
              {!s.deleted && (
                <StatusSwitch spec={s} onToggle={toggleLock} size="lg" />
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
