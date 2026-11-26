// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusBanner } from '../../src/renderer/components/StatusBanner';
import type { SyncStatus } from '../../src/shared/types';

const status = (problems: string[], unreachable: string[] = []): SyncStatus => ({
  state: 'watching',
  problems,
  unreachable,
  lastSavedAt: null,
});

afterEach(cleanup);

describe('StatusBanner', () => {
  it('[SB-12] dismisses a message with its close button', () => {
    render(<StatusBanner status={status(['Spec Vault couldn’t save versions: disk full'])} vaultError={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss: Spec Vault couldn’t save versions: disk full' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('dismisses an unreachable-folder message without removing the folder', () => {
    const removeFolder = vi.fn(async () => ({ removed: true }));
    window.specVault = { removeFolder } as unknown as typeof window.specVault;
    render(<StatusBanner status={status([], ['/Users/me/Gone'])} vaultError={null} />);
    fireEvent.click(screen.getByRole('button', { name: /^Dismiss: Can't reach \/Users\/me\/Gone/ }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(removeFolder).not.toHaveBeenCalled();
  });

  it('[SB-12] shows a dismissed message again only when it is new', () => {
    const { rerender } = render(<StatusBanner status={status(['A failed.'])} vaultError={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss: A failed.' }));
    rerender(<StatusBanner status={status(['A failed.'])} vaultError={null} />);
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<StatusBanner status={status(['A failed.', 'B failed.'])} vaultError={null} />);
    expect(screen.getByRole('alert').textContent).toContain('B failed.');
    expect(screen.getByRole('alert').textContent).not.toContain('A failed.');
  });

  it('[SB-12] shows a message again after it went away and came back', () => {
    const { rerender } = render(<StatusBanner status={status(['A failed.'])} vaultError={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss: A failed.' }));
    rerender(<StatusBanner status={status([])} vaultError={null} />);
    rerender(<StatusBanner status={status(['A failed.'])} vaultError={null} />);
    expect(screen.getByRole('alert').textContent).toContain('A failed.');
  });
});

describe('StatusBanner layout', () => {
  it('[SB-11] puts the close button first and a labelled "Remove folder" button with an icon after the message', () => {
    window.specVault = { removeFolder: vi.fn(async () => ({ removed: true })) } as unknown as typeof window.specVault;
    render(<StatusBanner status={status([], ['/Users/me/Gone'])} vaultError={null} />);
    const row = screen.getByRole('alert').querySelector('.banner-row')!;
    const [first, last] = [row.firstElementChild!, row.lastElementChild!];
    expect(first.getAttribute('aria-label')).toMatch(/^Dismiss: /);
    expect(last.textContent).toBe('Remove folder');
    expect(last.querySelector('svg')).toBeTruthy();
  });
});
