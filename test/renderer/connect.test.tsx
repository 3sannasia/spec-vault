// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectDialog } from '../../src/renderer/components/ConnectDialog';
import { ContinueDialog } from '../../src/renderer/components/ContinueDialog';
import type { GithubState, SpecVaultApi } from '../../src/shared/types';

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    copyText: vi.fn(async () => undefined),
    openExternalGithub: vi.fn(async () => undefined),
    beginDeviceSignIn: vi.fn(async () => undefined),
    useToken: vi.fn(async () => undefined),
    installDone: vi.fn(async () => undefined),
    chooseRepo: vi.fn(async () => undefined),
    confirmTakeover: vi.fn(async () => undefined),
    cancelConnect: vi.fn(async () => undefined),
  };
  window.specVault = api as unknown as SpecVaultApi;
});
afterEach(cleanup);

const signingIn: GithubState = {
  kind: 'signing-in',
  userCode: 'WDJB-MJHT',
  verificationUri: 'https://github.com/login/device',
};

describe('ConnectDialog', () => {
  it('[CONN-01] device code shows and copies', async () => {
    render(<ConnectDialog state={signingIn} onClose={() => {}} />);
    expect(
      screen.getByRole('dialog', { name: 'Back up your library to GitHub' }),
    ).toBeTruthy();
    expect(screen.getByText('WDJB-MJHT')).toBeTruthy();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Copy code' })),
    );
    expect(api.copyText).toHaveBeenCalledWith('WDJB-MJHT');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open GitHub' }));
    expect(api.openExternalGithub).toHaveBeenCalledWith('device');
  });

  it('step 1 opens github.com/new and Cancel calls cancelConnect', () => {
    const onClose = vi.fn();
    render(
      <ConnectDialog
        state={{ kind: 'disconnected', deviceSignIn: true }}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole('link', { name: 'github.com/new' }));
    expect(api.openExternalGithub).toHaveBeenCalledWith('new-repo');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.cancelConnect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('moves focus into the dialog and Escape cancels', () => {
    const onClose = vi.fn();
    render(<ConnectDialog state={signingIn} onClose={onClose} />);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
      true,
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(api.cancelConnect).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("[CONN-03] needs-install offers Give access and I've done this", () => {
    render(
      <ConnectDialog
        state={{ kind: 'needs-install', installUrl: 'x' }}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Give access' }));
    expect(api.openExternalGithub).toHaveBeenCalledWith('install');
    fireEvent.click(screen.getByRole('button', { name: "I've done this" }));
    expect(api.installDone).toHaveBeenCalled();
  });

  it('[CONN-04][CONN-10] refusal message shows in the repo step and a repo can be chosen', () => {
    const state: GithubState = {
      kind: 'choose-repo',
      repos: [
        { fullName: 'you/a', private: true },
        { fullName: 'you/b', private: true },
      ],
      error: 'That repo is public. Pick a private one.',
    };
    render(<ConnectDialog state={state} onClose={() => {}} />);
    expect(screen.getByRole('alert').textContent).toBe(
      'That repo is public. Pick a private one.',
    );
    fireEvent.change(screen.getByLabelText('Repository'), {
      target: { value: 'you/b' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use this repo' }));
    expect(api.chooseRepo).toHaveBeenCalledWith('you/b');
  });

  it('[CONN-02] token form validates and calls useToken', async () => {
    render(
      <ConnectDialog
        state={{ kind: 'disconnected', deviceSignIn: true }}
        onClose={() => {}}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Use a token instead' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Connect with token' }));
    expect(screen.getByRole('alert').textContent).toContain('token');
    expect(api.useToken).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Access token'), {
      target: { value: ' ghp_x ' },
    });
    fireEvent.change(screen.getByLabelText('Repository address'), {
      target: { value: 'nope' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect with token' }));
    expect(screen.getByRole('alert').textContent).toContain('repo address');
    fireEvent.change(screen.getByLabelText('Repository address'), {
      target: { value: 'https://github.com/you/lib' },
    });
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Connect with token' }),
      ),
    );
    expect(api.useToken).toHaveBeenCalledWith(
      'ghp_x',
      'https://github.com/you/lib',
    );
  });

  it('shows a rejected useToken message inline', async () => {
    api.useToken.mockRejectedValue(new Error('Bad credentials'));
    render(
      <ConnectDialog
        state={{ kind: 'disconnected', deviceSignIn: false }}
        onClose={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText('Access token'), {
      target: { value: 't' },
    });
    fireEvent.change(screen.getByLabelText('Repository address'), {
      target: { value: 'github.com/you/lib' },
    });
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Connect with token' }),
      ),
    );
    expect(screen.getByRole('alert').textContent).toBe('Bad credentials');
  });

  it('hides device sign-in when it is unavailable', () => {
    render(
      <ConnectDialog
        state={{ kind: 'disconnected', deviceSignIn: false }}
        onClose={() => {}}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Sign in to GitHub' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Use a token instead' }),
    ).toBeNull();
    expect(screen.getByLabelText('Access token')).toBeTruthy();
  });

  it('[CONN-01] starts sign-in from the disconnected step', async () => {
    render(
      <ConnectDialog
        state={{ kind: 'disconnected', deviceSignIn: true }}
        onClose={() => {}}
      />,
    );
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Sign in to GitHub' }),
      ),
    );
    expect(api.beginDeviceSignIn).toHaveBeenCalled();
  });
});

describe('ContinueDialog', () => {
  const state = {
    kind: 'confirm-takeover',
    repo: 'you/spec-library',
    macName: 'Old MacBook',
    lastPushAt: '2026-11-21T18:02:00.000Z',
    specCount: 48,
    versionCount: 312,
  } as const;

  it('[CONN-07] continue dialog confirms takeover', async () => {
    render(<ContinueDialog state={state} onClose={() => {}} />);
    expect(
      screen.getByRole('dialog', {
        name: 'Continue this library on this Mac?',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Old MacBook')).toBeTruthy();
    expect(screen.getByText('48')).toBeTruthy();
    expect(screen.getByText('312')).toBeTruthy();
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Continue on this Mac' }),
      ),
    );
    expect(api.confirmTakeover).toHaveBeenCalled();
  });

  it('[CONN-07] Choose another repo leaves the flow', async () => {
    render(<ContinueDialog state={state} onClose={() => {}} />);
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Choose another repo' }),
      ),
    );
    expect(api.cancelConnect).toHaveBeenCalled();
  });

  it('shows a rejected confirmTakeover inline', async () => {
    api.confirmTakeover.mockRejectedValue(new Error('Download failed'));
    render(<ContinueDialog state={state} onClose={() => {}} />);
    await act(async () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Continue on this Mac' }),
      ),
    );
    expect(screen.getByRole('alert').textContent).toBe('Download failed');
  });
});

describe('ContinueDialog scenarios', () => {
  it('[CONN-07] shows where and when the library was last pushed', () => {
    const lastPushAt = '2026-11-21T18:02:00.000Z';
    render(
      <ContinueDialog
        state={{
          kind: 'confirm-takeover',
          repo: 'you/lib',
          macName: 'Old MacBook',
          lastPushAt,
          specCount: 4,
          versionCount: 9,
        }}
        onClose={() => {}}
      />,
    );
    const fact = (term: string) =>
      screen.getByText(term).nextElementSibling!.textContent;
    expect(fact('Last pushed from')).toBe('Old MacBook');
    const expected = new Date(lastPushAt).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    expect(fact('Last push')).toBe(expected);
    expect(fact('Last push')).toContain('Nov');
    expect(fact('Specs in the library')).toBe('4');
    expect(fact('Versions')).toBe('9');
  });
});
