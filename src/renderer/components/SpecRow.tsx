import type { SpecSummary } from '../../shared/types';
import { UploadIcon, XIcon } from './SidebarIcons';
import { StatusSwitch } from './StatusSwitch';

/**
 * A spec row as in the folder tree: click anywhere opens the spec; the lock switch only toggles.
 * In the Backup view `onBackUp` adds an upload icon after the status icon, and `note` a line under the row.
 */
export function SpecRow({
  spec,
  selected,
  onOpen,
  onToggleLock,
  onBackUp,
  onDelete,
  note,
}: {
  spec: SpecSummary;
  selected: boolean;
  onOpen: (id: string) => void;
  onToggleLock: (spec: SpecSummary) => void;
  onBackUp?: (id: string) => void;
  /** Under Deleted: an x at the right edge (shown on hover and focus) replaces the status switch. */
  onDelete?: (spec: SpecSummary) => void;
  note?: string;
}) {
  const noteId = `spec-note-${spec.id}`;
  return (
    <>
      <li
        className={`spec-row${selected ? ' sel' : ''}`}
        onClick={(e) => {
          if (
            (e.target as Element).closest(
              '.status-switch, .spec-push, .spec-delete',
            )
          )
            return;
          onOpen(spec.id);
        }}
      >
        <button
          type="button"
          className="spec-name"
          aria-current={selected ? 'page' : undefined}
          aria-describedby={note ? noteId : undefined}
        >
          <span>{spec.name}</span>
        </button>
        {/* The name takes the room; the icons sit at the right edge. */}
        {onDelete ? (
          <button
            type="button"
            className="spec-delete"
            aria-label={`Delete ${spec.name} from Spec Vault`}
            title="Delete from Spec Vault"
            onClick={() => onDelete(spec)}
          >
            <XIcon />
          </button>
        ) : (
          <StatusSwitch
            spec={spec}
            onToggle={onToggleLock}
            size={onBackUp ? 'tight' : 'sm'}
          />
        )}
        {onBackUp && (
          <button
            type="button"
            className="spec-push"
            aria-label={`Back up ${spec.name} now`}
            title="Back up this spec now"
            onClick={() => onBackUp(spec.id)}
          >
            <UploadIcon size={14} strokeWidth={2.4} />
          </button>
        )}
      </li>
      {note && (
        <li className="spec-note" id={noteId}>
          {note}
        </li>
      )}
    </>
  );
}
