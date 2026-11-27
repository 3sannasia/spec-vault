import type { VersionInfo } from '../../shared/types';
import { clockTime, groupByDay } from '../lib/groupByDay';

interface Props {
  /** Newest first; the first one is the current version. */
  versions: VersionInfo[];
  /** The oid being shown. */
  shownOid: string | null;
  now: Date;
  /** Versions at or before this time show a check mark; null shows none. */
  pushedUntil?: string | null;
  onSelect: (oid: string) => void;
}

export function HistoryPanel({
  versions,
  shownOid,
  now,
  pushedUntil = null,
  onSelect,
}: Props) {
  const currentOid = versions[0]?.oid ?? null;
  return (
    <aside className="hist" aria-label="Version history">
      <h2 className="hist-head">Version history</h2>
      <div className="hist-list">
        {groupByDay(versions, now).map((g) => (
          <section key={g.day} aria-label={g.day}>
            <div className="day">{g.day}</div>
            {g.versions.map((v) => {
              const isCurrent = v.oid === currentOid;
              const sel = v.oid === shownOid;
              const pushed =
                pushedUntil !== null &&
                Date.parse(v.at) <= Date.parse(pushedUntil);
              return (
                <button
                  type="button"
                  key={v.oid}
                  className={`ventry${sel ? ' sel' : ''}`}
                  aria-current={sel ? 'true' : undefined}
                  onClick={() => onSelect(v.oid)}
                >
                  <span className="vtime">
                    {clockTime(new Date(v.at))}
                    {pushed && (
                      <span
                        className="pushed-mark"
                        role="img"
                        aria-label="Pushed to GitHub"
                        title="Pushed to GitHub"
                      >
                        {' '}
                        ✓
                      </span>
                    )}
                    {isCurrent && (
                      <span className="current-tag"> · Current</span>
                    )}
                  </span>
                  <span className="vmeta">{v.label}</span>
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </aside>
  );
}
