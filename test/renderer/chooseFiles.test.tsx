// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChooseFilesDialog,
  initialTicks,
} from '../../src/renderer/components/ChooseFilesDialog';

afterEach(cleanup);

const FILES = ['README.md', 'daily/news-digest.md', 'weekly/recap.mdc'];

function open(
  over: Partial<Parameters<typeof ChooseFilesDialog>[0]> = {},
  onSubmit = vi.fn(),
  onCancel = vi.fn(),
) {
  render(
    <ChooseFilesDialog
      mode="add"
      folder="grok-routines"
      files={FILES}
      initial={initialTicks('add', FILES)}
      automatic={null}
      truncated={false}
      onSubmit={onSubmit}
      onCancel={onCancel}
      {...over}
    />,
  );
  return { onSubmit, onCancel };
}

const box = (name: RegExp | string) =>
  screen.getByRole('checkbox', { name }) as HTMLElement;

describe('ChooseFilesDialog', () => {
  it('[PICK-02] default ticks: routines ticked, README unticked, Select all mixed', () => {
    open();
    expect(box(/README\.md/).getAttribute('aria-checked')).toBe('false');
    expect(box(/news-digest\.md/).getAttribute('aria-checked')).toBe('true');
    expect(box(/recap\.mdc/).getAttribute('aria-checked')).toBe('true');
    expect(box('Select all').getAttribute('aria-checked')).toBe('mixed');
    expect(screen.getByText('2 of 3 selected')).toBeTruthy();
  });

  it('[PICK-02] initialTicks follows the mode and the file choice', () => {
    expect(initialTicks('add', FILES)).toEqual({
      'README.md': false,
      'daily/news-digest.md': true,
      'weekly/recap.mdc': true,
    });
    expect(initialTicks('review', ['CHANGELOG.md', 'x.md'])).toEqual({
      'CHANGELOG.md': false,
      'x.md': true,
    });
    expect(
      initialTicks('later', ['a.md', 'b.md', 'c.md', 'README.md'], {
        'a.md': 'in',
        'b.md': 'skip',
        'c.md': 'new',
        'README.md': 'new',
      }),
    ).toEqual({
      'a.md': true,
      'b.md': false,
      'c.md': true,
      'README.md': false,
    });
    expect(initialTicks('later', ['a.md', 'b.md'])).toEqual({
      'a.md': false,
      'b.md': false,
    });
  });

  it('[PICK-03] Select all ticks every file, then unticks every file', () => {
    open();
    const all = box('Select all');
    fireEvent.click(all);
    expect(all.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('3 of 3 selected')).toBeTruthy();
    fireEvent.click(all);
    expect(all.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('0 of 3 selected')).toBeTruthy();
  });

  it('rows toggle with Space and Enter, and Select all is left out for one file', () => {
    open({ files: ['a.md'], initial: { 'a.md': false } });
    expect(screen.queryByRole('checkbox', { name: 'Select all' })).toBeNull();
    const row = box(/a\.md/);
    fireEvent.keyDown(row, { key: ' ' });
    expect(row.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(row.getAttribute('aria-checked')).toBe('false');
  });

  it('submits the ticked and unticked paths, and Cancel and Escape cancel', () => {
    const { onSubmit, onCancel } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Add folder' }));
    expect(onSubmit).toHaveBeenCalledWith(
      ['daily/news-digest.md', 'weekly/recap.mdc'],
      ['README.md'],
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('[PICK-20] shows "Showing the first 500 files." when truncated', () => {
    open({ truncated: true });
    expect(screen.getByText('Showing the first 500 files.')).toBeTruthy();
    cleanup();
    open();
    expect(screen.queryByText('Showing the first 500 files.')).toBeNull();
  });

  it('[PICK-13] later mode shows the automatic note', () => {
    open({
      mode: 'later',
      automatic: '2 specs from Claude Code are added automatically.',
      files: ['docs/plan.md'],
      initial: { 'docs/plan.md': false },
    });
    expect(
      screen.getByText('2 specs from Claude Code are added automatically.'),
    ).toBeTruthy();
    expect(box(/plan\.md/).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('[WORD-01] each mode has its own title, subtitle and button', () => {
    const modes = [
      [
        'add',
        'Choose files from “grok-routines”',
        'Ticked files are saved and backed up. Spec Vault asks about new files when they appear.',
        'Add folder',
      ],
      [
        'review',
        'New files in “grok-routines”',
        'Ticked files are saved and backed up. Unticked files are skipped and not asked about again.',
        'Add files',
      ],
      [
        'later',
        'Choose files from “grok-routines”',
        'Ticked files are saved and backed up. Spec Vault asks about new files when they appear.',
        'Save',
      ],
    ] as const;
    for (const [mode, title, sub, button] of modes) {
      open({ mode });
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
      expect(screen.getByText(sub)).toBeTruthy();
      expect(screen.getByRole('button', { name: button })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
      cleanup();
    }
  });
});
