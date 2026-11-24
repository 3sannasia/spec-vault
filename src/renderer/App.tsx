import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpecSummary, SyncStatus } from '../shared/types';
import { Home } from './components/Home';
import { Sidebar } from './components/Sidebar';
import { Splash } from './components/Splash';
import { StatusBanner } from './components/StatusBanner';
import { Viewer } from './components/Viewer';

export type Route = { page: 'home' } | { page: 'spec'; id: string };

export function App() {
  const [ready, setReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [specs, setSpecs] = useState<SpecSummary[]>([]);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [route, setRoute] = useState<Route>({ page: 'home' });
  const listSeq = useRef(0);
  const alive = useRef(true);

  // Only the newest listSpecs() answer is applied, so a slow early call cannot overwrite a later one.
  const refresh = useCallback(async () => {
    const seq = ++listSeq.current;
    try {
      const list = await window.specVault.listSpecs();
      if (alive.current && seq === listSeq.current) setSpecs(list);
    } catch {
      // Keep the current list; the next specs-changed event retries.
    }
  }, []);

  useEffect(() => {
    const api = window.specVault;
    alive.current = true;

    const offSpecs = api.onSpecsChanged(() => void refresh());
    const offStatus = api.onStatus((s) => setStatus(s));

    void (async () => {
      try {
        const { vaultError } = await api.whenReady();
        if (!alive.current) return;
        setVaultError(vaultError);
        const [, st] = await Promise.all([refresh(), api.getStatus().catch(() => null)]);
        // A status pushed while getStatus() was in flight is newer; keep it.
        if (alive.current && st) setStatus((prev) => prev ?? st);
      } finally {
        if (alive.current) setReady(true);
      }
    })();

    return () => {
      alive.current = false;
      offSpecs();
      offStatus();
    };
  }, [refresh]);

  const current = route.page === 'spec' ? specs.find((s) => s.id === route.id) : undefined;

  // A spec that left the list (for example its vault entry is gone) falls back to Home.
  useEffect(() => {
    if (route.page === 'spec' && !current) setRoute({ page: 'home' });
  }, [route, current]);

  const onOpened = useCallback(() => void refresh(), [refresh]);

  const finishSplash = useCallback(() => setSplashDone(true), []);
  const addFolder = useCallback(() => {
    void window.specVault.addFolder().catch(() => undefined);
  }, []);

  if (!splashDone) return <Splash done={ready} onFinished={finishSplash} />;

  return (
    <div className="app">
      <Sidebar specs={specs} route={route} onNavigate={setRoute} onAddFolder={addFolder} />
      <main className="main">
        <StatusBanner status={status} vaultError={vaultError} />
        {current ? (
          <Viewer key={current.id} spec={current} onOpened={onOpened} />
        ) : (
          <div className="page-wrap">
            <Home specs={specs} onOpen={(id) => setRoute({ page: 'spec', id })} />
          </div>
        )}
      </main>
    </div>
  );
}
