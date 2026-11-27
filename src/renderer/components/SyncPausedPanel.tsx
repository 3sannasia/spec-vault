import { useState } from 'react';
import type { GithubState } from '../../shared/types';

type Paused = Extract<GithubState, { kind: 'paused' }>;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SyncPausedPanel({
  state,
  onDismiss,
}: {
  state: Paused;
  onDismiss?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const api = window.specVault;
  const c = state.conflict;

  const act = (p: Promise<unknown>) => {
    setError(null);
    setBusy(true);
    p.then(
      () => setBusy(false),
      (e: unknown) => {
        setBusy(false);
        setError(errorText(e));
      },
    );
  };

  return (
    <section aria-labelledby="paused-title" className="paused-panel">
      <div className="paused-head">
        <span role="img" aria-label="Sync paused" className="paused-icon">
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
          >
            <path d="M9 6v12M15 6v12" />
          </svg>
        </span>
        <div>
          <h1 id="paused-title" className="modal-title">
            Sync paused{c ? `: ${c.specName} was edited on GitHub` : ''}
          </h1>
          <p className="modal-lead">{state.message}</p>
        </div>
      </div>
      {c && (
        <>
          <p className="paused-path">{c.path}</p>
          <div className="versions">
            <figure>
              <figcaption>On GitHub</figcaption>
              <pre>{c.githubText}</pre>
            </figure>
            <figure>
              <figcaption>On this Mac</figcaption>
              <pre>{c.macText}</pre>
            </figure>
          </div>
          <p className="paused-note">
            Spec Vault never changes your tool folders, so your Mac's file stays
            the source. Using your Mac's version adds a new commit on GitHub.
            The GitHub edit stays in the repo's history.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="modal-error">
          {error}
        </p>
      )}
      <div className="modal-foot">
        {onDismiss && (
          <button type="button" className="btn pill" onClick={onDismiss}>
            Dismiss
          </button>
        )}
        <button
          type="button"
          className="btn pill"
          disabled={busy}
          onClick={() => act(api.disconnectGithub())}
        >
          Disconnect GitHub
        </button>
        {c && (
          <button
            type="button"
            className="btn pill primary"
            disabled={busy}
            onClick={() => act(api.useMacVersion())}
          >
            Use my Mac's version
          </button>
        )}
      </div>
    </section>
  );
}
