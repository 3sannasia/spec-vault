// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/renderer/components/ErrorBoundary';

let broken = true;
function Page() {
  if (broken) throw new Error('render failed');
  return <p>page body</p>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('shows a plain message and goes back home', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // React logs the caught error
    broken = true;
    const onHome = vi.fn(() => {
      broken = false;
    });
    render(
      <ErrorBoundary onHome={onHome}>
        <Page />
      </ErrorBoundary>,
    );
    expect(
      screen.getByText('Something went wrong showing this page.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(screen.getByText('page body')).toBeTruthy();
  });
});
