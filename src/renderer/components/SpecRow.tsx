import type { SpecSummary } from '../../shared/types';
import { UploadIcon } from './SidebarIcons';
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
  note,
}: {
  spec: SpecSummary;
  selected: boolean;
  onOpen: (id: string) => void;
  onToggleLock: (spec: SpecSummary) => void;
  onBackUp?: () => void;
  note?: string;
}) {
  const noteId = `spec-note-${spec.id}`;
  return (
    <>
      <li
        className={`spec-row${selected ? ' sel' : ''}`}
        onClick={(e) => {
          if ((e.target as Element).closest('.status-switch, .spec-push'))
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
          <span style={spec.unread ? { fontWeight: 700 } : undefined}>
            {spec.name}
          </span>
          {spec.unread && (
            <span className="sr-only"> changed since you last opened it</span>
          )}
        </button>
        <StatusSwitch
          spec={spec}
          onToggle={onToggleLock}
          size={onBackUp ? 'tight' : 'sm'}
        />
        {onBackUp && (
          <button
            type="button"
            className="spec-push" // One backup sends everything waiting (single-spec backup is v3); the name says so and tells rows apart.
            aria-label={`Back up now: everything waiting, including ${spec.name}`}
            title="Back up now"
            onClick={onBackUp}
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
