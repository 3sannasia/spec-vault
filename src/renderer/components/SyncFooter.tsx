import { useEffect, useState } from 'react';
import type { GithubState } from '../../shared/types';
import { relativeTime } from '../lib/relativeTime';

interface Props {
  state: GithubState | null;
  onConnect: () => void;
  /** Opens the sync details; "See details" is plain text without it. */
  onDetails?: () => void;
  /** Opens the GitHub settings; the control shows only while connected. */
  onSettings?: () => void;
}

type Tone = 'error' | 'idle';

const SVG = {
  'aria-hidden': true,
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.6,
  strokeLinecap: 'round',
} as const;

/** Only the green check after "Backed up" has a mark; everything else is plain text. */
function CheckIcon() {
  return (
    <svg {...SVG} strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

const seconds = (iso: string, now: number) =>
  Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));

/** The error's own message, with any "Retrying in Ns." kept counting down live. */
function liveMessage(
  message: string,
  retryAt: string | null,
  now: number,
): string {
  if (!retryAt) return message;
  return message.replace(
    /Retrying in \d+s\./,
    `Retrying in ${seconds(retryAt, now)}s.`,
  );
}

export function SyncFooter({ state, onConnect, onDetails, onSettings }: Props) {
  const ticking = state?.kind === 'error' && state.retryAt !== null;
  const idle = state?.kind === 'idle';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking && !idle) return;
    setNow(Date.now());
    // Countdowns tick every second; the idle "last backup" time only needs a slow refresh.
    const t = setInterval(() => setNow(Date.now()), ticking ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [ticking, idle]);

  if (!state) return null;

  // One line in every state: the status on the left, its one action on the right.
  let tone: Tone = 'idle';
  let status: React.ReactNode = null;
  let action: { label: string; onClick?: () => void } | null = null;
  const settings = { label: 'GitHub settings', onClick: onSettings };

  switch (state.kind) {
    case 'disconnected':
      status = 'Not backed up yet';
      action = { label: 'Connect GitHub', onClick: onConnect };
      break;
    case 'signing-in':
    case 'needs-install':
    case 'choose-repo':
    case 'confirm-takeover':
      status = 'Connecting to GitHub';
      action = { label: 'Continue', onClick: onConnect };
      break;
    case 'idle':
      status = (
        <>
          Backed up
          <CheckIcon />
          {state.lastPushAt && (
            <span className="footer-when">
              {relativeTime(state.lastPushAt, new Date(now))}
            </span>
          )}
        </>
      );
      action = settings;
      break;
    // Routine syncing is calm: no spinner, counts or countdown while changes wait or push.
    case 'waiting':
    case 'pushing':
    case 'uploading':
      status = (
        <>
          Backing up
          <span className="dots" aria-hidden="true" />
          <span className="sr-only">…</span>
        </>
      );
      action = settings;
      break;
    case 'error':
      tone = 'error';
      if (state.signInAgain) {
        status = 'Sign in to GitHub again';
        action = { label: 'Sign in again', onClick: onConnect };
      } else {
        status = liveMessage(state.message, state.retryAt, now);
        action = settings;
      }
      break;
    case 'paused':
      tone = 'error';
      status = 'Sync paused';
      action = { label: 'See details', onClick: onDetails };
      break;
  }

  return (
    <div className={`sync-footer${tone === 'error' ? ' tone-error' : ''}`}>
      <div className="footer-row">
        <span className="footer-status">{status}</span>
        {action &&
          (action.onClick ? (
            <button
              type="button"
              className="footer-action"
              onClick={action.onClick}
            >
              {action.label}
            </button>
          ) : (
            // Without a handler the action is plain text.
            <span className="footer-action">{action.label}</span>
          ))}
      </div>
    </div>
  );
}
