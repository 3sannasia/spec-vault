import { useState } from 'react';
import type { GithubState, SpecSummary } from '../../shared/types';
import { relativeTime } from '../lib/relativeTime';
import { SpecRow } from './SpecRow';

interface Props {
  specs: SpecSummary[];
  github: GithubState | null;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onToggleLock: (spec: SpecSummary) => void;
  onConnect: () => void;
  onBack: () => void;
}

const CONNECTED = new Set<GithubState['kind']>(['uploading', 'idle', 'waiting', 'pushing', 'error', 'paused']);

/** The sidebar's Sync settings view: what is waiting, what needs the user, and a one-line summary of the rest. */
export function SyncSettings({ specs, github, selectedId, onOpen, onToggleLock, onConnect, onBack }: Props) {
  const [pushError, setPushError] = useState<string | null>(null);
  const live = specs.filter((s) => !s.sourceRemoved);
  const waiting = live.filter((s) => s.syncStatus === 'pending');
  const removing = live.filter((s) => s.removing);
  const failed = live.filter((s) => s.syncStatus === 'error');
  const locked = live.filter((s) => s.syncStatus === 'local' && !s.removing);
  const okCount = live.filter((s) => s.syncStatus === 'ok').length;
  const connected = github !== null && CONNECTED.has(github.kind);
  const lastPushAt = github && 'lastPushAt' in github ? github.lastPushAt : null;

  const rows = (items: SpecSummary[]) => (
    <ul className="spec-list flat">
      {items.map((s) => (
        <SpecRow key={s.id} spec={s} selected={s.id === selectedId} onOpen={onOpen} onToggleLock={onToggleLock} />
      ))}
    </ul>
  );
  const section = (title: string, items: SpecSummary[], extra?: React.ReactNode) =>
    items.length > 0 && (
      <section className="sync-section" aria-label={title}>
        <h3 className="sync-section-title">{title}</h3>
        {extra}
        {rows(items)}
      </section>
    );

  return (
    <div className="sync-settings">
      <button type="button" className="sync-back" onClick={onBack}>
        <svg aria-hidden="true" width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" style={{ transform: 'rotate(180deg)' }}>
          <path d="M9 6l6 6-6 6" />
        </svg>
        Back to folders
      </button>
      <h2 className="sync-settings-title">Sync settings</h2>
      {!connected && (
        <div className="sync-line-row">
          <span>Not backed up yet</span>
          <button type="button" className="footer-btn" onClick={onConnect}>
            Connect GitHub
          </button>
        </div>
      )}
      {section(
        'Waiting to back up',
        waiting,
        <>
          <button
            type="button"
            className="footer-btn sync-push"
            onClick={() => {
              setPushError(null);
              window.specVault.pushNow().catch((e: unknown) => setPushError(e instanceof Error ? e.message : String(e)));
            }}
          >
            Push now
          </button>
          {pushError && (
            <p role="alert" className="modal-error">
              {pushError}
            </p>
          )}
        </>,
      )}
      {section('Removing from GitHub', removing)}
      {section("Couldn't back up", failed)}
      {section('Locked to this Mac', locked)}
      {connected && okCount > 0 && (
        <section className="sync-section" aria-label="Backed up">
          <h3 className="sr-only">Backed up</h3>
          <p className="sync-summary">
            {`${okCount} ${okCount === 1 ? 'spec' : 'specs'}`}
            {lastPushAt ? ` · last backup ${relativeTime(lastPushAt, new Date())}` : ''}
          </p>
        </section>
      )}
    </div>
  );
}
