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

type Tone = 'ok' | 'wait' | 'error' | 'idle';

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

function ToneIcon({ tone }: { tone: Tone }) {
  if (tone === 'ok')
    return (
      <svg {...SVG} strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    );
  if (tone === 'wait')
    return (
      <svg {...SVG}>
        <path d="M12 3a9 9 0 1 1-9 9" />
      </svg>
    );
  if (tone === 'error')
    return (
      <svg {...SVG}>
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    );
  return null;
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

const CONNECTED = new Set<GithubState['kind']>([
  'uploading',
  'idle',
  'waiting',
  'pushing',
  'error',
  'paused',
]);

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

  if (state.kind === 'idle') {
    return (
      <div className="sync-footer tone-ok centered">
        <span className="sync-line backed-up">
          <strong>Backed up to GitHub</strong>
          <ToneIcon tone="ok" />
        </span>
        {state.lastPushAt && (
          <span className="sync-sub">
            {relativeTime(state.lastPushAt, new Date(now))}
          </span>
        )}
        {onSettings && (
          <span className="footer-actions">
            <button
              type="button"
              className="footer-link footer-settings"
              onClick={onSettings}
            >
              GitHub settings
            </button>
          </span>
        )}
      </div>
    );
  }

  // Routine syncing is calm: no spinner, counts or countdown while changes wait or push.
  if (
    state.kind === 'waiting' ||
    state.kind === 'pushing' ||
    state.kind === 'uploading'
  ) {
    return (
      <div className="sync-footer centered">
        <span className="sync-line">
          <strong>Backing up…</strong>
        </span>
        {onSettings && (
          <span className="footer-actions">
            <button
              type="button"
              className="footer-link footer-settings"
              onClick={onSettings}
            >
              GitHub settings
            </button>
          </span>
        )}
      </div>
    );
  }

  let tone: Tone = 'idle';
  let title = '';
  let sub: React.ReactNode = null;
  let button: React.ReactNode = null;
  const connectButton = (label: string) => (
    <button type="button" className="footer-btn" onClick={onConnect}>
      {label}
    </button>
  );

  switch (state.kind) {
    case 'disconnected':
      title = 'Not backed up yet';
      button = connectButton('Connect GitHub');
      break;
    case 'signing-in':
    case 'needs-install':
    case 'choose-repo':
    case 'confirm-takeover':
      title = 'Connecting to GitHub';
      button = connectButton('Continue');
      break;
    case 'error':
      tone = 'error';
      title = state.signInAgain
        ? 'Sign in to GitHub again'
        : liveMessage(state.message, state.retryAt, now);
      sub = state.repo;
      if (state.signInAgain) button = connectButton('Sign in again');
      break;
    case 'paused':
      tone = 'error';
      title = 'Sync paused';
      sub = onDetails ? (
        <button type="button" className="footer-link" onClick={onDetails}>
          See details
        </button>
      ) : (
        'See details'
      );
      break;
  }

  return (
    <div
      className={`sync-footer tone-${tone}${state.kind === 'disconnected' ? ' centered' : ''}`}
    >
      <span className="sync-line">
        <ToneIcon tone={tone} />
        <span>
          <strong>{title}</strong>
          {sub && (
            <>
              <br />
              <span className="sync-sub">{sub}</span>
            </>
          )}
        </span>
      </span>
      {(button || (onSettings && CONNECTED.has(state.kind))) && (
        <span className="footer-actions">
          {button}
          {onSettings && CONNECTED.has(state.kind) && (
            <button
              type="button"
              className="footer-link footer-settings"
              onClick={onSettings}
            >
              GitHub settings
            </button>
          )}
        </span>
      )}
    </div>
  );
}
