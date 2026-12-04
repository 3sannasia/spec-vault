import { useState } from 'react';
import { startsUnticked } from '../../shared/folderFiles';
import { Modal } from './Modal';

export type ChooseMode = 'add' | 'review' | 'later';
export type FileState = 'in' | 'skip' | 'new';

interface Props {
  mode: ChooseMode;
  folder: string;
  files: string[];
  initial: Record<string, boolean>;
  /** "<N> specs from <tools> are added automatically." (later mode only) */
  automatic: string | null;
  truncated: boolean;
  onSubmit: (ticked: string[], unticked: string[]) => void;
  onCancel: () => void;
}

/**
 * The ticks a dialog starts with. Adding and reviewing tick everything except README-like files.
 * Choosing later keeps what the folder already chose, and unticks everything when it has no choice yet.
 */
export function initialTicks(
  mode: ChooseMode,
  files: string[],
  states?: Record<string, FileState>,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const f of files) {
    if (mode !== 'later') out[f] = !startsUnticked(f);
    else if (!states) out[f] = false;
    else if (states[f] === 'in') out[f] = true;
    else if (states[f] === 'skip') out[f] = false;
    else out[f] = !startsUnticked(f);
  }
  return out;
}

const COPY: Record<ChooseMode, { title: string; sub: string; button: string }> =
  {
    add: {
      title: 'Choose files from',
      sub: 'Ticked files are saved and backed up. Spec Vault asks about new files when they appear.',
      button: 'Add folder',
    },
    review: {
      title: 'New files in',
      sub: 'Ticked files are saved and backed up. Unticked files are skipped and not asked about again.',
      button: 'Add files',
    },
    later: {
      title: 'Choose files from',
      sub: 'Ticked files are saved and backed up. Spec Vault asks about new files when they appear.',
      button: 'Save',
    },
  };

type BoxState = 'on' | 'some' | 'off';

function Box({ state }: { state: BoxState }) {
  return (
    <span className={`cb ${state}`} aria-hidden="true">
      {state === 'on' && (
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#fff"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
      {state === 'some' && (
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          stroke="#fff"
          strokeWidth="3.6"
          strokeLinecap="round"
        >
          <path d="M6 12h12" />
        </svg>
      )}
    </span>
  );
}

export function ChooseFilesDialog({
  mode,
  folder,
  files,
  initial,
  automatic,
  truncated,
  onSubmit,
  onCancel,
}: Props) {
  const [ticks, setTicks] = useState<Record<string, boolean>>(() => ({
    ...initial,
  }));
  const copy = COPY[mode];
  const total = files.length;
  const on = files.filter((f) => ticks[f]).length;
  const allState: BoxState = on === total ? 'on' : on === 0 ? 'off' : 'some';

  const toggle = (f: string) => setTicks((t) => ({ ...t, [f]: !t[f] }));
  const toggleAll = () => {
    const next = on !== total;
    setTicks(Object.fromEntries(files.map((f) => [f, next])));
  };
  const keys = (act: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      act();
    }
  };
  const submit = () =>
    onSubmit(
      files.filter((f) => ticks[f]),
      files.filter((f) => !ticks[f]),
    );

  return (
    <Modal
      titleId="choose-files-title"
      onEscape={onCancel}
      className="pick-dialog"
    >
      <div className="pick-head">
        <h1 id="choose-files-title" className="modal-title">
          {`${copy.title} “${folder}”`}
        </h1>
        <p className="pick-sub">{copy.sub}</p>
        {mode === 'later' && automatic && (
          <p className="pick-auto">{automatic}</p>
        )}
      </div>
      <div className="pick-list">
        {total > 1 && (
          <div
            className="pick-row all"
            role="checkbox"
            aria-checked={
              allState === 'on'
                ? 'true'
                : allState === 'some'
                  ? 'mixed'
                  : 'false'
            }
            tabIndex={0}
            onClick={toggleAll}
            onKeyDown={keys(toggleAll)}
          >
            <Box state={allState} />
            <span>Select all</span>
          </div>
        )}
        {files.map((f) => {
          const i = f.lastIndexOf('/');
          return (
            <div
              key={f}
              className="pick-row"
              role="checkbox"
              aria-checked={!!ticks[f]}
              tabIndex={0}
              onClick={() => toggle(f)}
              onKeyDown={keys(() => toggle(f))}
            >
              <Box state={ticks[f] ? 'on' : 'off'} />
              <span className="pick-path">
                {i >= 0 && <span className="dir">{f.slice(0, i + 1)}</span>}
                {f.slice(i + 1)}
              </span>
            </div>
          );
        })}
      </div>
      {truncated && <p className="pick-note">Showing the first 500 files.</p>}
      <div className="modal-foot pick-foot">
        <span className="pick-count">{`${on} of ${total} selected`}</span>
        <button type="button" className="btn pill" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn pill primary" onClick={submit}>
          {copy.button}
        </button>
      </div>
    </Modal>
  );
}
