const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const plural = (n: number, unit: string) =>
  `${n} ${unit}${n === 1 ? '' : 's'} ago`;

/** Short, local-time description of when `iso` happened, relative to `now`. */
export function relativeTime(iso: string, now: Date): string {
  const then = new Date(iso);
  const diff = now.getTime() - then.getTime();
  if (diff < 60_000) return 'Just now';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return plural(minutes, 'minute');
  if (sameDay(then, now)) return plural(Math.floor(minutes / 60), 'hour');
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  if (sameDay(then, yesterday)) return 'Yesterday';
  const md = `${MONTHS[then.getMonth()]} ${then.getDate()}`;
  return then.getFullYear() === now.getFullYear()
    ? md
    : `${md}, ${then.getFullYear()}`;
}
