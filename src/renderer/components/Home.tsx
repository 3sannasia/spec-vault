import { useState } from 'react';
import type { SpecSummary } from '../../shared/types';
import { relativeTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { TYPE_LABELS } from './Sidebar';

interface Props {
  specs: SpecSummary[];
  onOpen: (id: string) => void;
}

/** True when the spec's name, tool or type label contains the query, ignoring case. */
function matches(spec: SpecSummary, query: string): boolean {
  const q = query.toLowerCase();
  return [spec.name, spec.tool, TYPE_LABELS[spec.type]].some((field) => field.toLowerCase().includes(q));
}

export function Home({ specs, onOpen }: Props) {
  const now = useNow();
  const [query, setQuery] = useState('');
  if (specs.length === 0) {
    return (
      <p className="empty">
        No specs found yet. Spec Vault looks in ~/.claude, ~/.cursor, ~/.codex and ~/.agents. Use "Add folder" to include
        a project.
      </p>
    );
  }
  const trimmed = query.trim();
  const shown = trimmed ? specs.filter((s) => matches(s, trimmed)) : specs;
  const sorted = [...shown].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return (
    <>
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
            <li key={s.id}>
              <button type="button" className="row" onClick={() => onOpen(s.id)}>
                <span className="row-main">
                  <span className="row-title">
                    <span className="row-name" style={s.unread ? { fontWeight: 700 } : undefined}>
                      {s.name}
                    </span>
                    {s.unread && <span className="sr-only"> changed since you last opened it</span>}
                    {s.sourceRemoved && <span className="tag">source removed</span>}
                  </span>
                  <span className="row-meta">
                    {TYPE_LABELS[s.type]} · {s.tool}
                  </span>
                </span>
                <span className="row-time">{relativeTime(s.updatedAt, now)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
