import type { SpecSummary, SpecSyncStatus } from '../../shared/types';

const LABELS: Record<SpecSyncStatus, string> = {
  none: 'Not backed up. Click to keep it on this Mac only',
  ok: 'On GitHub. Click to lock it to this Mac',
  pending: 'Waiting to push. Click to lock it to this Mac',
  error: 'Couldn’t push. Click to lock it to this Mac',
  local: 'Locked to this Mac. Click to push it',
};

const SVG = {
  'aria-hidden': true,
  width: 14,
  height: 14,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
} as const;

function Icon({ status }: { status: SpecSyncStatus }) {
  if (status === 'ok')
    return (
      <svg
        {...SVG}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    );
  if (status === 'pending')
    return (
      <svg {...SVG} strokeWidth={2.6} strokeLinecap="round">
        <path d="M12 3a9 9 0 1 1-9 9" />
      </svg>
    );
  if (status === 'error')
    return (
      <svg {...SVG} strokeWidth={2.6} strokeLinecap="round">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    );
  if (status === 'none')
    // An open, outline lock: GitHub isn't connected, so this is only the lock control.
    return (
      <svg
        {...SVG}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 7.5-1.9" />
      </svg>
    );
  return (
    <svg
      {...SVG}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** The status icon, which is also the lock switch. While GitHub isn't connected it is a lock-only control. */
export function StatusSwitch({
  spec,
  onToggle,
  size = 'sm',
}: {
  spec: SpecSummary;
  onToggle: (spec: SpecSummary) => void;
  /** sm is 28 px (sidebar); tight is 22 px (a row with an upload icon beside it); lg is a 44 px hit area (Home). */
  size?: 'sm' | 'tight' | 'lg';
}) {
  const status = spec.syncStatus;
  return (
    <button
      type="button"
      className={`status-switch status-${status}${size === 'lg' ? ' status-switch-lg' : size === 'tight' ? ' status-switch-tight' : ''}`}
      aria-label={LABELS[status]}
      title={LABELS[status]}
      onClick={() => onToggle(spec)}
    >
      <Icon status={status} />
    </button>
  );
}
