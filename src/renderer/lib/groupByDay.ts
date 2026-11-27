import type { VersionInfo } from '../../shared/types';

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

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** `Nov 3`, with the year added when it differs from `now`'s. */
export function monthDay(d: Date, now: Date): string {
  const md = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === now.getFullYear()
    ? md
    : `${md}, ${d.getFullYear()}`;
}

/** `Today`, `Yesterday`, or `Nov 3` (local time). */
export function dayLabel(d: Date, now: Date): string {
  if (dayKey(d) === dayKey(now)) return 'Today';
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday';
  return monthDay(d, now);
}

/** Local clock time like `2:05 PM`. */
export function clockTime(d: Date): string {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Versions grouped by local day, newest day and newest version first. */
export function groupByDay(
  versions: VersionInfo[],
  now: Date,
): { day: string; versions: VersionInfo[] }[] {
  const sorted = [...versions].sort(
    (x, y) => Date.parse(y.at) - Date.parse(x.at),
  );
  const groups: { key: string; day: string; versions: VersionInfo[] }[] = [];
  for (const v of sorted) {
    const d = new Date(v.at);
    const key = dayKey(d);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.versions.push(v);
    else groups.push({ key, day: dayLabel(d, now), versions: [v] });
  }
  return groups.map(({ day, versions }) => ({ day, versions }));
}
