import { useEffect, useState } from 'react';
import type { SyncStatus } from '../../shared/types';

interface Props {
  status: SyncStatus | null;
  vaultError: string | null;
  /** Plain sentences about actions that failed; each can be dismissed. */
  notices: string[];
  onDismissNotice: (text: string) => void;
  /** Opens the dialog for the new files found in an added folder. */
  onReview: (folder: string) => void;
  /** Leaves the new files out of Spec Vault without asking again. */
  onSkip: (folder: string) => void;
}

interface Message {
  text: string;
  /** set for an added folder that can't be reached; offers Remove */
  folder?: string;
  /** set for new files waiting for a choice; offers Review and Skip, and can't be dismissed */
  newIn?: string;
  /** an action's failure, owned by the app: dismissing tells it */
  notice?: boolean;
}

const folderName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

const CloseIcon = () => (
  <svg
    aria-hidden="true"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
  >
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

const TrashIcon = () => (
  <svg
    aria-hidden="true"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
);

export const removeFailedText = (folder: string): string =>
  `Couldn’t remove “${folderName(folder)}” from Spec Vault. Try again, or quit and reopen Spec Vault.`;

export function StatusBanner({
  status,
  vaultError,
  notices,
  onDismissNotice,
  onReview,
  onSkip,
}: Props) {
  const firstNew = status?.newFiles[0];
  const messages: Message[] = [
    ...(status?.unreachable ?? []).map((folder) => ({
      text: `Can't reach ${folder}. Versions saved so far are kept.`,
      folder,
    })),
    ...(firstNew
      ? [
          {
            text: `${firstNew.files.length} new ${firstNew.files.length === 1 ? 'file' : 'files'} in ${folderName(firstNew.folder)}.`,
            newIn: firstNew.folder,
          },
        ]
      : []),
    ...(vaultError ? [{ text: vaultError }] : []),
    ...(status?.problems ?? []).map((text) => ({ text })),
    ...notices.map((text) => ({ text, notice: true })),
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
  const dismiss = (m: Message) => {
    setDismissed((prev) => new Set(prev).add(m.text));
    if (m.notice) onDismissNotice(m.text);
  };

  return (
    <div className="status-banner" role="alert">
      {shown.map((m) => (
        <div key={m.text} className="banner-row">
          {!m.newIn && (
            <button
              type="button"
              className="banner-close"
              aria-label={`Dismiss: ${m.text}`}
              title="Dismiss"
              onClick={() => dismiss(m)}
            >
              <CloseIcon />
            </button>
          )}
          <span>{m.text}</span>
          {m.newIn && (
            <>
              <button
                type="button"
                className="banner-btn"
                onClick={() => onReview(m.newIn!)}
              >
                Review
              </button>
              <button
                type="button"
                className="banner-btn quiet"
                onClick={() => onSkip(m.newIn!)}
              >
                Skip
              </button>
            </>
          )}
          {m.folder && (
            <button
              type="button"
              className="banner-btn"
              aria-label={`Remove ${folderName(m.folder)} from Spec Vault`}
              title="Stop tracking this folder. Nothing on your Mac is deleted."
              onClick={() =>
                void window.specVault
                  .removeFolder(m.folder!)
                  .catch(() => undefined)
              }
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
