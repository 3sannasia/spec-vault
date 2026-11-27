export function Chevron({ open, size }: { open: boolean; size: number }) {
  return (
    <svg
      aria-hidden="true"
      className="chev"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: `rotate(${open ? 90 : 0}deg)` }}
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function FolderIcon({
  size,
  stroke,
  fill,
}: {
  size: number;
  stroke: string;
  fill?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ?? 'none'}
      stroke={stroke}
      strokeWidth={2}
      strokeLinejoin="round"
      style={{ flex: 'none' }}
    >
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

/** The upload arrow used for "Back up now" controls and the Needs backing up group. */
export function UploadIcon({
  size,
  strokeWidth,
}: {
  size: number;
  strokeWidth: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 16V5M7 10l5-5 5 5M5 19h14" />
    </svg>
  );
}
