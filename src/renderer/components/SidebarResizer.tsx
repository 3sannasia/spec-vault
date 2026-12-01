import { useRef, useState } from 'react';

export const MIN_WIDTH = 200;
export const MAX_WIDTH = 420;
export const DEFAULT_WIDTH = 260;
const STEP = 16;

export const clampWidth = (w: number, max = MAX_WIDTH) =>
  Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, max, Math.round(w)));

interface Props {
  width: number;
  onChange: (px: number) => void;
  /** The widest it may be now: the text column keeps at least 320 px. */
  getMax?: () => number;
  /** Called once when a drag ends, and after each key press or reset. */
  onCommit: (px: number) => void;
}

export function SidebarResizer({ width, onChange, getMax, onCommit }: Props) {
  const drag = useRef<{ x: number; w: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);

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
      aria-label="Resize sidebar"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      className={`resizer${dragging ? ' dragging' : ''}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, w: width, last: width };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.last = clampWidth(d.w + e.clientX - d.x, getMax?.());
        onChange(d.last);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => {
        const next = clampWidth(DEFAULT_WIDTH, getMax?.());
        onChange(next);
        onCommit(next);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = clampWidth(
          width + (e.key === 'ArrowRight' ? STEP : -STEP),
          getMax?.(),
        );
        onChange(next);
        onCommit(next);
      }}
    />
  );
}
