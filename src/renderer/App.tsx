import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpecSummary, SyncStatus } from '../shared/types';
import { Home } from './components/Home';
import { Sidebar } from './components/Sidebar';
import { Splash } from './components/Splash';
import { StatusBanner } from './components/StatusBanner';

export type Route = { page: 'home' } | { page: 'spec'; id: string };

export function App() {
  const [ready, setReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [specs, setSpecs] = useState<SpecSummary[]>([]);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [route, setRoute] = useState<Route>({ page: 'home' });
  const listSeq = useRef(0);

  useEffect(() => {
    const api = window.specVault;
    let alive = true;

    // Only the newest listSpecs() answer is applied, so a slow early call cannot overwrite a later one.
    const refresh = async () => {
      const seq = ++listSeq.current;
      try {
        const list = await api.listSpecs();
        if (alive && seq === listSeq.current) setSpecs(list);
      } catch {
        // Keep the current list; the next specs-changed event retries.
      }
    };

    const offSpecs = api.onSpecsChanged(() => void refresh());
    const offStatus = api.onStatus((s) => setStatus(s));

    void (async () => {
      try {
        const { vaultError } = await api.whenReady();
        if (!alive) return;
        setVaultError(vaultError);
        const [, st] = await Promise.all([refresh(), api.getStatus().catch(() => null)]);
        // A status pushed while getStatus() was in flight is newer; keep it.
        if (alive && st) setStatus((prev) => prev ?? st);
      } finally {
        if (alive) setReady(true);
      }
    })();

    return () => {
      alive = false;
      offSpecs();
      offStatus();
    };
  }, []);

  const finishSplash = useCallback(() => setSplashDone(true), []);
  const addFolder = useCallback(() => {
    void window.specVault.addFolder().catch(() => undefined);
  }, []);

  if (!splashDone) return <Splash done={ready} onFinished={finishSplash} />;

  const current = route.page === 'spec' ? specs.find((s) => s.id === route.id) : undefined;

  return (
    <div className="app">
      <Sidebar specs={specs} route={route} onNavigate={setRoute} onAddFolder={addFolder} />
      <main className="main">
        <StatusBanner status={status} vaultError={vaultError} />
        <div className="page-wrap">
          {route.page === 'home' ? (
            <Home specs={specs} onOpen={(id) => setRoute({ page: 'spec', id })} />
          ) : (
            // Placeholder: Task 10 replaces this with the spec viewer and history.
            <div className="page">
              <h1 className="ttl">{current ? current.name : 'This spec is no longer in the vault.'}</h1>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
