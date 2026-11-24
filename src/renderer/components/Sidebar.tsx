import type { SpecSummary, SpecType } from '../../shared/types';
import type { Route } from '../App';
import { UnreadDot } from './UnreadDot';

export const TYPE_LABELS: Record<SpecType, string> = {
  workflow: 'Slash workflows',
  instruction: 'Instructions',
  subagent: 'Subagents',
  hooks: 'Hooks',
};

const TYPE_ORDER = Object.keys(TYPE_LABELS) as SpecType[];

interface Props {
  specs: SpecSummary[];
  route: Route;
  onNavigate: (route: Route) => void;
  onAddFolder: () => void;
}

export function Sidebar({ specs, route, onNavigate, onAddFolder }: Props) {
  const selectedId = route.page === 'spec' ? route.id : null;
  return (
    <nav className="side" aria-label="Specs">
      <div className="brand">Spec Vault</div>
      <button
        type="button"
        className={`nav-home${route.page === 'home' ? ' sel' : ''}`}
        aria-current={route.page === 'home' ? 'page' : undefined}
        onClick={() => onNavigate({ page: 'home' })}
      >
        Home
      </button>
      {TYPE_ORDER.map((type) => {
        const items = specs.filter((s) => s.type === type).sort((a, b) => a.name.localeCompare(b.name));
        if (items.length === 0) return null;
        return (
          <section key={type} aria-label={TYPE_LABELS[type]}>
            <div className="group">
              <span>{TYPE_LABELS[type]}</span>
              <span>{items.length}</span>
            </div>
            {items.map((s) => (
              <button
                type="button"
                key={s.id}
                className={`spec${s.id === selectedId ? ' sel' : ''}`}
                aria-current={s.id === selectedId ? 'page' : undefined}
                onClick={() => onNavigate({ page: 'spec', id: s.id })}
              >
                <span className="t">
                  <span className="t-name">{s.name}</span>
                  {s.unread && <UnreadDot />}
                </span>
                <span className="s">{s.tool}</span>
              </button>
            ))}
          </section>
        );
      })}
      <button type="button" className="add-folder" onClick={onAddFolder}>
        Add folder
      </button>
    </nav>
  );
}
