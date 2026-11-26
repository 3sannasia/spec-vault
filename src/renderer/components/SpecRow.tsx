import type { SpecSummary } from '../../shared/types';
import { StatusSwitch } from './StatusSwitch';

/** A spec row as in the folder tree: click anywhere opens the spec; the lock switch only toggles. */
export function SpecRow({
  spec,
  selected,
  onOpen,
  onToggleLock,
}: {
  spec: SpecSummary;
  selected: boolean;
  onOpen: (id: string) => void;
  onToggleLock: (spec: SpecSummary) => void;
}) {
  return (
    <li
      className={`spec-row${selected ? ' sel' : ''}`}
      onClick={(e) => {
        if ((e.target as Element).closest('.status-switch')) return;
        onOpen(spec.id);
      }}
    >
      <button type="button" className="spec-name" aria-current={selected ? 'page' : undefined}>
        <span style={spec.unread ? { fontWeight: 700 } : undefined}>{spec.name}</span>
        {spec.unread && <span className="sr-only"> changed since you last opened it</span>}
      </button>
      <StatusSwitch spec={spec} onToggle={onToggleLock} />
    </li>
  );
}
