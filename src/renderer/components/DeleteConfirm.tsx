import { useEffect, useState } from 'react';
import { isGithubConnected } from '../../shared/githubConnected';
import type { GithubState } from '../../shared/types';
import { Modal } from './Modal';

const TITLE_ID = 'delete-confirm-title';

/** What the x was clicked on: one spec, or a removed project folder with every spec in it. */
export interface DeleteTarget {
  name: string;
  kind: 'spec' | 'project';
  ids: string[];
}

function useGithubState(): GithubState | null {
  const [state, setState] = useState<GithubState | null>(null);
  useEffect(() => {
    const api = window.specVault;
    let alive = true;
    const apply = (s: GithubState) => {
      if (alive) setState(s);
    };
    api
      .getGithubState()
      .then(apply)
      .catch(() => undefined);
    const off = api.onGithubState(apply);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return state;
}

export function DeleteConfirm({
  target,
  onCancel,
  onConfirm,
}: {
  target: DeleteTarget;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const github = useGithubState();
  // Until the state is known, assume connected, the usual case.
  const connected = github === null || isGithubConnected(github.kind);
  return (
    <Modal titleId={TITLE_ID} onEscape={onCancel} className="lock-confirm">
      <div>
        <h2 id={TITLE_ID} className="modal-title">
          {`Delete “${target.name}” from Spec Vault?`}
        </h2>
        <p className="lock-confirm-spec">
          {target.kind === 'spec' ? 'Spec' : 'Project and its specs'}
        </p>
      </div>
      <div className="lock-confirm-body">
        <p>It’s removed from Spec Vault.</p>
        {connected && <p>The copy on GitHub stays as it is.</p>}
      </div>
      <div className="modal-foot">
        <button type="button" className="btn pill" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn pill danger" onClick={onConfirm}>
          Delete
        </button>
      </div>
    </Modal>
  );
}
