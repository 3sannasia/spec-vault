import type { SpecSummary } from '../../shared/types';
import { relativeTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { TYPE_LABELS } from './Sidebar';
import { UnreadDot } from './UnreadDot';

interface Props {
  specs: SpecSummary[];
  onOpen: (id: string) => void;
}

export function Home({ specs, onOpen }: Props) {
  const now = useNow();
  if (specs.length === 0) {
    return (
      <p className="empty">
        No specs found yet. Spec Vault looks in ~/.claude, ~/.cursor, ~/.codex and ~/.agents. Use "Add folder" to include
        a project.
      </p>
    );
  }
  const sorted = [...specs].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return (
    <ul className="rows" aria-label="All specs">
      {sorted.map((s) => (
        <li key={s.id}>
          <button type="button" className="row" onClick={() => onOpen(s.id)}>
            <span className="row-main">
              <span className="row-title">
                <span className="row-name">{s.name}</span>
                {s.unread && <UnreadDot />}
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
  );
}
