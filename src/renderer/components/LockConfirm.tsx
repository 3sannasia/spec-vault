import { useCallback, useEffect, useState } from 'react';
import type { GithubState, SpecSummary } from '../../shared/types';
import { Modal } from './Modal';

const TITLE_ID = 'lock-confirm-title';

interface Pending {
  spec: SpecSummary;
  toLock: boolean;
}

/** States where a backup can actually run; otherwise an unlocked spec waits until GitHub is connected. */
const CONNECTED = new Set<GithubState['kind']>([
  'uploading',
  'idle',
  'waiting',
  'pushing',
  'error',
  'paused',
]);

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
  const connected = github === null || CONNECTED.has(github.kind);
  return (
    <Modal titleId={TITLE_ID} onEscape={onCancel} className="lock-confirm">
      <div>
        <h2 id={TITLE_ID} className="modal-title">
          {toLock ? 'Lock to this Mac?' : 'Back up to GitHub?'}
        </h2>
        <p className="lock-confirm-spec">{`${spec.name} · ${spec.tool ?? 'Projects'}`}</p>
      </div>
      <p className="lock-confirm-body">
        {toLock
          ? 'This spec stays on this Mac and won’t be backed up. If it’s already on GitHub, it’s removed on the next backup; earlier versions stay in the repo’s history.'
          : connected
            ? 'This spec will be backed up to GitHub with the next backup, in about a minute.'
            : 'This spec will be backed up once GitHub is connected.'}
      </p>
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
