import { useState } from 'react';
import type { GithubState } from '../../shared/types';
import { Modal } from './Modal';

interface Props {
  state: GithubState | null;
  /** Closes the dialog (after cancelConnect has been called). */
  onClose: () => void;
}

const REPO_URL =
  /^(?:https:\/\/)?(?:www\.)?github\.com\/[^/\s]+\/[^/\s]+?(?:\.git)?\/?$/i;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Check() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Step({
  n,
  status,
  title,
  children,
}: {
  n: number;
  status: 'done' | 'active' | 'todo';
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <li className={`connect-step is-${status}`}>
      {status === 'done' ? (
        <span role="img" aria-label="Done" className="step-dot">
          <Check />
        </span>
      ) : (
        <span aria-hidden="true" className="step-dot">
          {n}
        </span>
      )}
      <div className="step-body">
        <p className="step-title">{title}</p>
        {children}
      </div>
    </li>
  );
}

export function ConnectDialog({ state, onClose }: Props) {
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);

  const api = window.specVault;
  const run = (p: Promise<unknown>) => {
    setActionError(null);
    setBusy(true);
    p.then(
      () => setBusy(false),
      (e: unknown) => {
        setBusy(false);
        setActionError(errorText(e));
      },
    );
  };
  const openExternal = (kind: 'device' | 'install') => {
    setActionError(null);
    api
      .openExternalGithub(kind)
      .catch((e: unknown) => setActionError(errorText(e)));
  };
  const cancel = () => {
    void api.cancelConnect().catch(() => {});
    onClose();
  };

  const kind = state?.kind;
  const deviceSignIn = !(state?.kind === 'disconnected' && !state.deviceSignIn);
  const tokenView = tokenOpen || !deviceSignIn;
  const priorError = state?.kind === 'error' ? state.message : null;
  const activeStep =
    kind === 'signing-in'
      ? 2
      : kind === 'needs-install'
        ? 3
        : kind === 'choose-repo'
          ? 4
          : 2;
  const st = (n: number): 'done' | 'active' | 'todo' =>
    n < activeStep ? 'done' : n === activeStep ? 'active' : 'todo';

  const submitToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return setFieldError('Paste your access token.');
    if (!REPO_URL.test(repoUrl.trim()))
      return setFieldError(
        'Enter the repo address, like https://github.com/you/spec-library.',
      );
    setFieldError(null);
    run(api.useToken(token.trim(), repoUrl.trim()));
  };

  const repos = state?.kind === 'choose-repo' ? state.repos : [];
  const selected = repos.some((r) => r.fullName === picked)
    ? picked
    : (repos[0]?.fullName ?? '');

  return (
    <Modal titleId="connect-title" onEscape={cancel} className="connect-dialog">
      <div>
        <h1 id="connect-title" className="modal-title">
          Back up your library to GitHub
        </h1>
        <p className="modal-lead">
          Every spec, with its full history, goes to a private repo you own.
          After that, changes are pushed about a minute after you make them.
        </p>
      </div>
      {priorError && (
        <p role="alert" className="modal-error">
          {priorError}
        </p>
      )}
      {!tokenView && (
        <ol className="connect-steps">
          <Step n={1} status="done" title="Create an empty private repo">
            <p className="step-text">
              Use{' '}
              <a
                href="https://github.com/new"
                onClick={(e) => {
                  e.preventDefault();
                  void api.openExternalGithub('new-repo').catch(() => {});
                }}
              >
                github.com/new
              </a>
              . Name it anything, for example spec-library. Public repos can't
              be used.
            </p>
          </Step>
          <Step n={2} status={st(2)} title="Sign in to GitHub">
            {state?.kind === 'signing-in' ? (
              <>
                <p className="step-text">
                  Enter this code on GitHub's sign-in page.
                </p>
                <div className="code-row">
                  <span className="device-code" aria-label="Device code">
                    {state.userCode}
                  </span>
                  <button
                    type="button"
                    className="btn pill"
                    onClick={() => {
                      setActionError(null);
                      api.copyText(state.userCode).then(
                        () => setCopied(true),
                        (e: unknown) => setActionError(errorText(e)),
                      );
                    }}
                  >
                    {copied ? 'Copied' : 'Copy code'}
                  </button>
                  <button
                    type="button"
                    className="btn pill primary"
                    onClick={() => openExternal('device')}
                  >
                    Open GitHub
                  </button>
                </div>
                <p className="step-wait">Waiting for you to enter the code…</p>
              </>
            ) : deviceSignIn ? (
              <>
                <p className="step-text">
                  GitHub shows a short code to enter on its sign-in page.
                </p>
                <div className="code-row">
                  <button
                    type="button"
                    className="btn pill primary"
                    disabled={busy}
                    onClick={() => run(api.beginDeviceSignIn())}
                  >
                    {state?.kind === 'error' && state.signInAgain
                      ? 'Sign in again'
                      : 'Sign in to GitHub'}
                  </button>
                </div>
              </>
            ) : (
              <p className="step-text">Use a token instead.</p>
            )}
          </Step>
          <Step
            n={3}
            status={st(3)}
            title="Give Spec Vault access to that repo"
          >
            <p className="step-text">
              GitHub asks which repos Spec Vault may use. Pick only your library
              repo.
            </p>
            {state?.kind === 'needs-install' && (
              <div className="code-row">
                <button
                  type="button"
                  className="btn pill primary"
                  onClick={() => openExternal('install')}
                >
                  Give access
                </button>
                <button
                  type="button"
                  className="btn pill"
                  disabled={busy}
                  onClick={() => run(api.installDone())}
                >
                  I've done this
                </button>
              </div>
            )}
          </Step>
          <Step n={4} status={st(4)} title="Choose the repo">
            {state?.kind === 'choose-repo' ? (
              <>
                {state.error && (
                  <p role="alert" className="modal-error">
                    {state.error}
                  </p>
                )}
                {repos.length === 0 ? (
                  <p className="step-text">
                    No repos are shared with Spec Vault yet. Give access to your
                    library repo, then try again.
                  </p>
                ) : (
                  <>
                    <label htmlFor="repo-pick" className="field-label">
                      Repository
                    </label>
                    <div className="code-row">
                      <select
                        id="repo-pick"
                        className="field"
                        value={selected}
                        onChange={(e) => setPicked(e.target.value)}
                      >
                        {repos.map((r) => (
                          <option key={r.fullName} value={r.fullName}>
                            {r.fullName}
                            {r.private ? '' : ' (public)'}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn pill primary"
                        disabled={busy || !selected}
                        onClick={() => run(api.chooseRepo(selected))}
                      >
                        Use this repo
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : (
              <p className="step-text">Available after step 3.</p>
            )}
          </Step>
        </ol>
      )}
      {tokenView && (
        <form className="token-form" onSubmit={submitToken} noValidate>
          <p className="step-text">
            Paste a fine-grained access token that can read and write contents
            of your library repo.
          </p>
          <label htmlFor="token-field" className="field-label">
            Access token
          </label>
          <input
            id="token-field"
            className="field"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <label htmlFor="repo-url-field" className="field-label">
            Repository address
          </label>
          <input
            id="repo-url-field"
            className="field"
            type="text"
            placeholder="https://github.com/you/spec-library"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
          />
          {fieldError && (
            <p role="alert" className="modal-error">
              {fieldError}
            </p>
          )}
          <div>
            <button type="submit" className="btn pill primary" disabled={busy}>
              Connect with token
            </button>
          </div>
        </form>
      )}
      {actionError && (
        <p role="alert" className="modal-error">
          {actionError}
        </p>
      )}
      <div className="modal-foot split">
        {deviceSignIn ? (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setTokenOpen((o) => !o);
              setFieldError(null);
            }}
          >
            {tokenOpen ? 'Back to sign-in' : 'Use a token instead'}
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="btn pill" onClick={cancel}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
