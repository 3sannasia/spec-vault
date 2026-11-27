import { useState } from 'react';
import type { GithubState } from '../../shared/types';
import { Modal } from './Modal';

type Takeover = Extract<GithubState, { kind: 'confirm-takeover' }>;

interface Props {
  state: Takeover;
  /** Hides the dialog; the footer's Continue brings it back. */
  onClose: () => void;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Unknown';

export function ContinueDialog({ state, onClose }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const api = window.specVault;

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
    <Modal
      titleId="continue-title"
      onEscape={onClose}
      className="continue-dialog"
    >
      <h1 id="continue-title" className="modal-title">
        Continue this library on this Mac?
      </h1>
      <p className="modal-lead">
        <strong>{state.repo}</strong> is a Spec Vault library last updated from
        another Mac.
      </p>
      <dl className="facts">
        <div>
          <dt>Last pushed from</dt>
          <dd>{state.macName}</dd>
        </div>
        <div>
          <dt>Last push</dt>
          <dd>{when(state.lastPushAt)}</dd>
        </div>
        <div>
          <dt>Specs in the library</dt>
          <dd>{state.specCount}</dd>
        </div>
        <div>
          <dt>Versions</dt>
          <dd>{state.versionCount}</dd>
        </div>
      </dl>
      <ul className="modal-list">
        <li>
          Spec Vault downloads the library and adds this Mac's changes on top.
          Nothing on GitHub is deleted.
        </li>
        <li>
          Only one Mac pushes at a time. If the other Mac is still running Spec
          Vault, it stops pushing and says why.
        </li>
      </ul>
      {error && (
        <p role="alert" className="modal-error">
          {error}
        </p>
      )}
      <div className="modal-foot">
        {/* There is no way back to the repo list, so this leaves the flow; the dialog then offers sign-in again. */}
        <button
          type="button"
          className="btn pill"
          disabled={busy}
          onClick={() => act(api.cancelConnect())}
        >
          Choose another repo
        </button>
        <button
          type="button"
          className="btn pill primary"
          disabled={busy}
          onClick={() => act(api.confirmTakeover())}
        >
          Continue on this Mac
        </button>
      </div>
    </Modal>
  );
}
