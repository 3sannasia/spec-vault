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

/** The magnifier in the search box. */
export function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      width={13}
      height={13}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      style={{ flex: 'none' }}
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

/** The grey code brackets that mark the Projects group, so it stands apart from the folders. */
export function CodeIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#8a867b"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flex: 'none' }}
    >
      <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />
    </svg>
  );
}

/** The turning arc for "waiting" and "backing up". It stops under Reduce motion (see .spin in styles.css). */
export function SpinIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg
      aria-hidden="true"
      className="spin"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={2.6}
      strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="8.5" stroke={color} opacity={0.22} />
      <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" stroke={color} />
    </svg>
  );
}

/** The app icon from assets/icon/icon.svg without its rounded tile, shown right of the name. */
export function LogoIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={{ flex: 'none' }}
    >
      <path
        d="M19 31Q19 27 23 27H39L45 33H77Q81 33 81 37V75Q81 79 77 79H23Q19 79 19 75Z"
        fill="#eab49d"
      />
      <g transform="rotate(-7 51 42)">
        <rect
          x="35"
          y="17"
          width="32"
          height="42"
          rx="3"
          fill="#fffdf8"
          stroke="#d26b47"
          strokeWidth={3.5}
        />
        <path
          d="M41 27H61M41 34H55"
          stroke="#d26b47"
          strokeWidth={3.5}
          strokeLinecap="round"
        />
      </g>
      <path
        d="M17 47Q17 44 20 44H80Q83 44 83 47L80 76Q79.5 79 76 79H24Q20.5 79 20 76Z"
        fill="#d26b47"
      />
    </svg>
  );
}

export function XIcon({ size = 12 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** The grey document glyph that stands for Markdown files the user chose. */
export function MarkdownIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      className="md-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#8a867b"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4M9 12h6M9 16h4" />
    </svg>
  );
}
