import type { SpecSummary, SpecSyncStatus } from '../../shared/types';

const LABELS: Record<Exclude<SpecSyncStatus, 'none'>, string> = {
  ok: 'On GitHub. Click to lock it to this Mac',
  pending: 'Waiting to push. Click to lock it to this Mac',
  error: 'Couldn’t push. Click to lock it to this Mac',
  local: 'Locked to this Mac. Click to push it',
};

const SVG = { 'aria-hidden': true, width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor' } as const;

function Icon({ status }: { status: Exclude<SpecSyncStatus, 'none'> }) {
  if (status === 'ok')
    return (
      <svg {...SVG} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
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
  return (
    <svg {...SVG} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** The status icon, which is also the lock switch. Renders nothing when GitHub isn't connected. */
export function StatusSwitch({
  spec,
  onToggle,
  size = 'sm',
}: {
  spec: SpecSummary;
  onToggle: (spec: SpecSummary) => void;
  /** sm is 28 px (sidebar); lg is a 44 px hit area (Home). */
  size?: 'sm' | 'lg';
}) {
  const status = spec.syncStatus;
  if (status === 'none') return null;
  return (
    <button
      type="button"
      className={`status-switch status-${status}${size === 'lg' ? ' status-switch-lg' : ''}`}
      aria-label={LABELS[status]}
      title={LABELS[status]}
      onClick={() => onToggle(spec)}
    >
      <Icon status={status} />
    </button>
  );
}
