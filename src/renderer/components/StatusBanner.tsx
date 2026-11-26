import { useEffect, useState } from 'react';
import type { SyncStatus } from '../../shared/types';

interface Props {
  status: SyncStatus | null;
  vaultError: string | null;
}

interface Message {
  text: string;
  /** set for an added folder that can't be reached; offers Remove */
  folder?: string;
}

const folderName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

const CloseIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

const TrashIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
);

export function StatusBanner({ status, vaultError }: Props) {
  const messages: Message[] = [
    ...(status?.unreachable ?? []).map((folder) => ({ text: `Can't reach ${folder}. Versions saved so far are kept.`, folder })),
    ...(vaultError ? [{ text: vaultError }] : []),
    ...(status?.problems ?? []).map((text) => ({ text })),
  ];
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const current = messages.map((m) => m.text).join('\n');

  // A dismissed message stays hidden while it lasts; once it goes away, it shows again if it comes back.
  useEffect(() => {
    const live = new Set(current ? current.split('\n') : []);
    setDismissed((prev) => {
      const next = new Set([...prev].filter((t) => live.has(t)));
      return next.size === prev.size ? prev : next;
    });
  }, [current]);

  const shown = messages.filter((m) => !dismissed.has(m.text));
  if (shown.length === 0) return null;
  const dismiss = (text: string) => setDismissed((prev) => new Set(prev).add(text));

  return (
    <div className="status-banner" role="alert">
      {shown.map((m) => (
        <div key={m.text} className="banner-row">
          <button type="button" className="banner-close" aria-label={`Dismiss: ${m.text}`} title="Dismiss" onClick={() => dismiss(m.text)}>
            <CloseIcon />
          </button>
          <span>{m.text}</span>
          {m.folder && (
            <button
              type="button"
              className="banner-btn"
              aria-label={`Remove ${folderName(m.folder)} from Spec Vault`}
              title="Stop tracking this folder. Nothing on your Mac is deleted."
              onClick={() => void window.specVault.removeFolder(m.folder!).catch(() => undefined)}
            >
              Remove folder
              <TrashIcon />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
