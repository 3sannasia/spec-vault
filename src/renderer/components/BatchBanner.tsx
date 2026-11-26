import { useEffect, useState } from 'react';
import type { GithubState } from '../../shared/types';

type Waiting = Extract<GithubState, { kind: 'waiting' }>;

export function BatchBanner({ state }: { state: Waiting }) {
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.pushAt]);

  const secs = Math.max(0, Math.ceil((Date.parse(state.pushAt) - now) / 1000));
  const n = state.count;
  const headline = `Pushing ${n} ${n === 1 ? 'change' : 'changes'} to GitHub in ${secs}s${state.locked ? ` · ${state.locked} locked` : ''}`;

  return (
    <section className="batch-banner" aria-label="Waiting to push">
      <div className="grow">
        <p className="batch-head">{headline}</p>
        <p className="batch-sub">
          Click any status icon to lock that spec to this Mac. Locked specs are never pushed; click the lock again to push it.
        </p>
        {error && (
          <p role="alert" className="modal-error">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        className="btn pill primary"
        onClick={() => {
          setError(null);
          window.specVault.pushNow().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
        }}
      >
        Push now
      </button>
    </section>
  );
}
