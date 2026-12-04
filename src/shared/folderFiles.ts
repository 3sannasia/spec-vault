import type { ToolName } from './types';

/** Most files the choice list shows; a bigger folder is cut here and says so. */
export const MAX_LISTED = 500;
/** Largest Markdown file that can be chosen (1 MiB). */
export const MAX_FILE_BYTES = 1_048_576;

const UNTICKED = new Set([
  'readme',
  'changelog',
  'license',
  'contributing',
  'code_of_conduct',
]);

/** .md and .mdc, in any case. */
export function isMarkdownName(name: string): boolean {
  return /\.mdc?$/i.test(name);
}

/** Housekeeping files (README, CHANGELOG, ...) start unticked, at any depth or case. */
export function startsUnticked(relPath: string): boolean {
  const base = relPath.split('/').pop() ?? relPath;
  return UNTICKED.has(base.replace(/\.mdc?$/i, '').toLowerCase());
}

/** The path without its .md or .mdc extension. */
export function markdownSpecName(relPath: string): string {
  return relPath.replace(/\.mdc?$/i, '');
}

export function automaticNote(count: number, tools: ToolName[]): string {
  return `${count} ${count === 1 ? 'spec' : 'specs'} from ${tools.join(', ')} ${count === 1 ? 'is' : 'are'} added automatically.`;
}
