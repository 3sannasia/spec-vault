import { useCallback, useState } from 'react';
import type { SpecSummary } from '../../shared/types';
import { relativeTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { TYPE_LABELS } from '../lib/typeLabels';
import { useLockConfirm } from './LockConfirm';
import { StatusSwitch } from './StatusSwitch';

interface Props {
  specs: SpecSummary[];
  onOpen: (id: string) => void;
}

/** True when the spec's name, tool or type label contains the query, ignoring case. */
function matches(spec: SpecSummary, query: string): boolean {
  const q = query.toLowerCase();
  const fields = [spec.name, spec.tool, TYPE_LABELS[spec.type]];
  if (spec.syncStatus === 'local') fields.push('local', 'local only');
  return fields.some((field) => field.toLowerCase().includes(q));
}

export function Home({ specs, onOpen }: Props) {
  const now = useNow();
  const [query, setQuery] = useState('');
  const confirmLock = useLockConfirm();
  const toggleLock = useCallback(
    (s: SpecSummary) => confirmLock.request(s),
    [confirmLock.request],
  );
  if (specs.length === 0) {
    return (
      <p className="empty">
        No specs found yet. Spec Vault looks in ~/.claude, ~/.cursor, ~/.codex
        and ~/.agents. Use "Add folder" to include a project.
      </p>
    );
  }
  const trimmed = query.trim();
  const shown = trimmed ? specs.filter((s) => matches(s, trimmed)) : specs;
  const sorted = [...shown].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  );
  return (
    <>
      {confirmLock.dialog}
      <div className="search">
        <input
          type="search"
          className="search-input"
          aria-label="Search specs"
          placeholder="Search specs"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          spellCheck={false}
        />
      </div>
      {sorted.length === 0 ? (
        <p className="empty">No specs match "{trimmed}".</p>
      ) : (
        <ul className="rows" aria-label="All specs">
          {sorted.map((s) => (
            <li key={s.id} className="row-item">
              <button
                type="button"
                className="row"
                onClick={() => onOpen(s.id)}
              >
                <span className="row-main">
                  <span className="row-title">
                    <span
                      className="row-name"
                      style={s.unread ? { fontWeight: 700 } : undefined}
                    >
                      {s.name}
                    </span>
                    {s.unread && (
                      <span className="sr-only">
                        {' '}
                        changed since you last opened it
                      </span>
                    )}
                    {s.sourceRemoved && (
                      <span className="tag">source removed</span>
                    )}
                    {s.syncStatus === 'local' && (
                      <span className="tag">Local only</span>
                    )}
                    {s.alsoUsedBy.map((t) => (
                      <span key={t} className="tag">
                        Also used by {t}
                      </span>
                    ))}
                  </span>
                  <span className="row-meta">
                    {TYPE_LABELS[s.type]} · {s.tool}
                  </span>
                </span>
                <span className="row-time">
                  {relativeTime(s.updatedAt, now)}
                </span>
              </button>
              <StatusSwitch spec={s} onToggle={toggleLock} size="lg" />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
