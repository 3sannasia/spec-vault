import type { SearchHit, MatchLine, SpecSummary } from '../shared/types';
import { TYPE_LABELS } from '../renderer/lib/typeLabels';

export interface SearchItem {
  summary: SpecSummary;
  /** the latest version's text */
  content: string;
  /** the latest version's other files of a skill, by path */
  files: Record<string, string>;
}

const WINDOW = 80;

/** The first line of text containing needle (already lower case), shortened around the match. */
function firstMatch(
  text: string,
  needle: string,
  file: string | null,
): MatchLine | null {
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const at = line.toLowerCase().indexOf(needle);
    if (at < 0) continue;
    const mEnd = Math.min(at + needle.length, line.length);
    let from = 0;
    let to = line.length;
    if (line.length > WINDOW) {
      const room = Math.max(0, WINDOW - (mEnd - at));
      from = Math.max(0, at - Math.floor(room / 2));
      to = Math.min(line.length, Math.max(from + WINDOW, mEnd));
      if (to - from > WINDOW) to = Math.max(mEnd, from + WINDOW);
    }
    const lead = from > 0 ? '…' : '';
    const tail = to < line.length ? '…' : '';
    return {
      file,
      number: i + 1,
      text: `${lead}${line.slice(from, to)}${tail}`,
      start: lead.length + at - from,
      end: lead.length + mEnd - from,
    };
  }
  return null;
}

/**
 * Plain-text, case-insensitive search over name, tool, type label, tags and the latest text.
 * A blank query returns every item. Pure.
 */
export function searchSpecs(items: SearchItem[], query: string): SearchHit[] {
  const needle = query.trim().toLowerCase();
  if (needle === '')
    return items.map((i) => ({ id: i.summary.id, line: null }));
  const hits: SearchHit[] = [];
  for (const { summary: s, content, files } of items) {
    const fields = [
      s.name,
      s.tool,
      TYPE_LABELS[s.type],
      ...(s.syncStatus === 'local' ? ['Locked'] : []),
      ...(s.deleted !== null ? ['Deleted'] : []),
      ...s.alsoUsedBy.map((t) => `Also used by ${t}`),
    ];
    let line = firstMatch(content, needle, null);
    if (!line) {
      for (const f of Object.keys(files).sort()) {
        line = firstMatch(files[f], needle, f);
        if (line) break;
      }
    }
    if (line || fields.some((f) => f.toLowerCase().includes(needle)))
      hits.push({ id: s.id, line });
  }
  return hits;
}
