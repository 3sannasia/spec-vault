import { useRef, useState } from 'react';

export const HISTORY_MAX_WIDTH = 420;
export const HISTORY_DEFAULT_WIDTH = 200;
const STEP = 16;

interface Props {
  /** The width the panel has now. */
  width: number;
  min: number;
  /** The widest the panel may be right now (the text column keeps at least 320 px). */
  getMax: () => number;
  /** The width the panel really has on screen, when it is narrower than the saved one. */
  getActual: () => number;
  onChange: (px: number) => void;
  /** Called once when a drag ends, and after each key press or reset. */
  onCommit: (px: number) => void;
}

/** The panel's left edge. Dragging left makes it wider. */
export function HistoryResizer({
  width,
  min,
  getMax,
  getActual,
  onChange,
  onCommit,
}: Props) {
  const drag = useRef<{ x: number; w: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const limit = (px: number) =>
    Math.round(Math.max(min, Math.min(HISTORY_MAX_WIDTH, getMax(), px)));

  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    onCommit(d.last);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize version history"
      aria-valuemin={min}
      aria-valuemax={HISTORY_MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      className={`resizer hist-resizer${dragging ? ' dragging' : ''}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const w = getActual() || width;
        drag.current = { x: e.clientX, w, last: w };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.last = limit(d.w - (e.clientX - d.x));
        onChange(d.last);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => {
        const next = limit(HISTORY_DEFAULT_WIDTH);
        onChange(next);
        onCommit(next);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const base = getActual() || width;
        const next = limit(base + (e.key === 'ArrowLeft' ? STEP : -STEP));
        onChange(next);
        onCommit(next);
      }}
    />
  );
}
