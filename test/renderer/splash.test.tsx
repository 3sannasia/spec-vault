// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Splash } from '../../src/renderer/components/Splash';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Splash', () => {
  it('[BRAND-01] shows the icon and the name', () => {
    render(<Splash done={false} onFinished={vi.fn()} />);
    expect(screen.getByRole('img', { name: 'Spec Vault' })).toBeTruthy();
    expect(screen.getByText('Spec Vault')).toBeTruthy();
  });

  it('[BRAND-01] waits for done, then calls onFinished once', () => {
    const onFinished = vi.fn();
    const { rerender } = render(<Splash done={false} onFinished={onFinished} />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onFinished).not.toHaveBeenCalled();

    rerender(<Splash done={true} onFinished={onFinished} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFinished).toHaveBeenCalledTimes(1);

    rerender(<Splash done={true} onFinished={onFinished} />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it('[BRAND-01] waits for the 0.6-second animation even when done is true from the start', () => {
    const onFinished = vi.fn();
    render(<Splash done={true} onFinished={onFinished} />);
    act(() => {
      vi.advanceTimersByTime(550);
    });
    expect(onFinished).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it('[BRAND-02] skips the animation with reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q }));
    try {
      const onFinished = vi.fn();
      render(<Splash done={true} onFinished={onFinished} />);
      act(() => {
        vi.advanceTimersByTime(0);
      });
      expect(onFinished).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
