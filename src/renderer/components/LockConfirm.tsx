import { useCallback, useEffect, useState } from 'react';
import type { GithubState, SpecSummary } from '../../shared/types';
import { isGithubConnected } from '../../shared/githubConnected';
import { Modal } from './Modal';

const TITLE_ID = 'lock-confirm-title';

interface Pending {
  spec: SpecSummary;
  toLock: boolean;
}

/** The current GitHub state, or null until it is known. */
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

function LockConfirmDialog({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: Pending;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { spec, toLock } = pending;
  const github = useGithubState();
  // Until the state is known, assume connected: that is the usual case and avoids a flash of the other wording.
  const connected = github === null || isGithubConnected(github.kind);
  return (
    <Modal titleId={TITLE_ID} onEscape={onCancel} className="lock-confirm">
      <div>
        <h2 id={TITLE_ID} className="modal-title">
          {toLock ? 'Lock to this Mac?' : 'Back up to GitHub?'}
        </h2>
        <p className="lock-confirm-spec">{`${spec.name} · ${spec.tool ?? 'Projects'}`}</p>
      </div>
      <div className="lock-confirm-body">
        {toLock ? (
          <>
            <p>New edits stay on this Mac and aren’t backed up.</p>
            {spec.onGithub && <p>The copy already on GitHub stays as it is.</p>}
          </>
        ) : connected ? (
          <p>Your latest version goes up in the next backup.</p>
        ) : (
          <p>Your latest version is backed up once GitHub is connected.</p>
        )}
      </div>
      <div className="modal-foot">
        <button type="button" className="btn pill" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn pill primary" onClick={onConfirm}>
          {toLock ? 'Lock' : 'Back up'}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Every lock toggle goes through this: `request` opens a small confirmation, and only Lock / Back up calls setLocked.
 * Render `dialog` once, anywhere in the component.
 */
export function useLockConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);
  const request = useCallback(
    (spec: SpecSummary, toLock: boolean = spec.syncStatus !== 'local') => {
      setPending({ spec, toLock });
    },
    [],
  );
  const dialog = pending ? (
    <LockConfirmDialog
      pending={pending}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        setPending(null);
        window.specVault
          .setLocked(pending.spec.id, pending.toLock)
          .catch(() => undefined);
      }}
    />
  ) : null;
  return { request, dialog };
}
