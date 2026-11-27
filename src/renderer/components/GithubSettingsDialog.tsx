import { useState } from 'react';
import { Modal } from './Modal';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The connected view of the GitHub dialog: which repo, open it, or stop backing up. */
export function GithubSettingsDialog({
  repo,
  onClose,
}: {
  repo: string;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const api = window.specVault;

  const disconnect = () => {
    setError(null);
    setBusy(true);
    api.disconnectGithub().then(
      () => {
        setBusy(false);
        onClose();
      },
      (e: unknown) => {
        setBusy(false);
        setError(errorText(e));
      },
    );
  };
  const openRepo = () => {
    setError(null);
    api
      .openExternalGithub('repo')
      .catch((e: unknown) => setError(errorText(e)));
  };

  return (
    <Modal
      titleId="github-settings-title"
      onEscape={onClose}
      className="connect-dialog"
    >
      <div>
        <h1 id="github-settings-title" className="modal-title">
          GitHub backup
        </h1>
        <p className="modal-lead">
          Backing up to <strong>{repo}</strong>.
        </p>
      </div>
      {confirming ? (
        <p role="alert" className="modal-lead">
          Stop backing up to {repo}? Your specs stay on this Mac.
        </p>
      ) : null}
      {error && (
        <p role="alert" className="modal-error">
          {error}
        </p>
      )}
      <div className="modal-foot split">
        {confirming ? (
          <>
            <button
              type="button"
              className="btn pill"
              onClick={() => setConfirming(false)}
            >
              Keep backing up
            </button>
            <button
              type="button"
              className="btn pill primary"
              disabled={busy}
              onClick={disconnect}
            >
              Disconnect
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn pill"
              onClick={() => setConfirming(true)}
            >
              Disconnect GitHub
            </button>
            <span className="footer-actions">
              <button type="button" className="btn pill" onClick={openRepo}>
                Open repo on GitHub
              </button>
              <button
                type="button"
                className="btn pill primary"
                onClick={onClose}
              >
                Done
              </button>
            </span>
          </>
        )}
      </div>
    </Modal>
  );
}
