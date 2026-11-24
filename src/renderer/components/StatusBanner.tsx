import type { SyncStatus } from '../../shared/types';

interface Props {
  status: SyncStatus | null;
  vaultError: string | null;
}

export function StatusBanner({ status, vaultError }: Props) {
  const lines = [...(vaultError ? [vaultError] : []), ...(status?.problems ?? [])];
  if (lines.length === 0) return null;
  return (
    <div className="status-banner" role="alert">
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}
