import { useCallback, useState } from 'react';
import type { SpecSummary } from '../../shared/types';
import { Modal } from './Modal';

const TITLE_ID = 'lock-confirm-title';

interface Pending {
  spec: SpecSummary;
  toLock: boolean;
}

function LockConfirmDialog({ pending, onCancel, onConfirm }: { pending: Pending; onCancel: () => void; onConfirm: () => void }) {
  const { spec, toLock } = pending;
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
          : 'This spec will be backed up to GitHub with the next backup, in about a minute.'}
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
  const request = useCallback((spec: SpecSummary, toLock: boolean = spec.syncStatus !== 'local') => {
    setPending({ spec, toLock });
  }, []);
  const dialog = pending ? (
    <LockConfirmDialog
      pending={pending}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        setPending(null);
        window.specVault.setLocked(pending.spec.id, pending.toLock).catch(() => undefined);
      }}
    />
  ) : null;
  return { request, dialog };
}
