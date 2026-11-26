import type { SyncStatus } from '../../shared/types';

interface Props {
  status: SyncStatus | null;
  vaultError: string | null;
}

const folderName = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

export function StatusBanner({ status, vaultError }: Props) {
  const lines = [...(vaultError ? [vaultError] : []), ...(status?.problems ?? [])];
  const unreachable = status?.unreachable ?? [];
  if (lines.length === 0 && unreachable.length === 0) return null;
  return (
    <div className="status-banner" role="alert">
      {unreachable.map((folder) => (
        <div key={folder} className="banner-row">
          <span>Can't reach {folder}. Versions saved so far are kept.</span>
          <button
            type="button"
            className="banner-btn"
            aria-label={`Remove ${folderName(folder)} from Spec Vault`}
            onClick={() => void window.specVault.removeFolder(folder).catch(() => undefined)}
          >
            Remove
          </button>
        </div>
      ))}
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}
