import { useLayoutEffect, useRef } from 'react';
import type { VersionInfo } from '../../shared/types';
import { clockTime, groupByDay } from '../lib/groupByDay';
import { HistoryResizer } from './HistoryResizer';

/** Used until the heading can be measured (and where nothing is laid out). */
export const FALLBACK_MIN = 164;
const HEAD_PADDING = 32;
const BORDER = 1;

interface Props {
  /** Newest first; the first one is the current version. */
  versions: VersionInfo[];
  /** The oid being shown. */
  shownOid: string | null;
  now: Date;
  /** Versions at or before this time show a check mark; null shows none. */
  pushedUntil?: string | null;
  onSelect: (oid: string) => void;
  /** The saved width. The panel narrows toward its minimum when the text would get too narrow. */
  width: number;
  /** The measured minimum: the "Version history" heading on one line, plus padding. */
  min: number;
  onMinChange: (px: number) => void;
  /** The widest it may be now: the room left once the text keeps 320 px. */
  getMax: () => number;
  onWidthChange: (px: number) => void;
  onWidthCommit: (px: number) => void;
}

export function HistoryPanel({
  versions,
  shownOid,
  now,
  pushedUntil = null,
  onSelect,
  width,
  min,
  onMinChange,
  getMax,
  onWidthChange,
  onWidthCommit,
}: Props) {
  const currentOid = versions[0]?.oid ?? null;
  const aside = useRef<HTMLElement>(null);
  const label = useRef<HTMLSpanElement>(null);

  // Measure the heading, again once the fonts have loaded.
  useLayoutEffect(() => {
    const measure = () => {
      const w = label.current?.offsetWidth ?? 0;
      onMinChange(w > 0 ? Math.ceil(w) + HEAD_PADDING + BORDER : FALLBACK_MIN);
    };
    measure();
    void document.fonts?.ready.then(measure);
  }, [onMinChange]);

  return (
    <aside
      className="hist"
      aria-label="Version history"
      ref={aside}
      style={{ flex: `0 1 ${width}px`, minWidth: min, maxWidth: 420 }}
    >
      <HistoryResizer
        width={width}
        min={min}
        getMax={getMax}
        getActual={() => aside.current?.offsetWidth ?? 0}
        onChange={onWidthChange}
        onCommit={onWidthCommit}
      />
      <h2 className="hist-head">
        <span ref={label}>Version history</span>
      </h2>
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
