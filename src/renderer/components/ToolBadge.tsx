/// <reference types="vite/client" />

import type { ToolName } from '../../shared/types';
import { MarkdownIcon } from './SidebarIcons';

/** Placeholder brand values; real logos go in assets/logos/<slug>.svg and replace the monogram automatically. */
export const TOOL_BRANDS: Record<
  ToolName,
  { slug: string; mark: string; color: string; line: string; tint: string }
> = {
  'Claude Code': {
    slug: 'claude-code',
    mark: 'CC',
    color: '#d97757',
    line: '#e8b4a0',
    tint: '#fbe7de',
  },
  Codex: {
    slug: 'codex',
    mark: 'Cx',
    color: '#0f8a68',
    line: '#9fd3c2',
    tint: '#dff2ea',
  },
  Cursor: {
    slug: 'cursor',
    mark: 'Cu',
    color: '#26251e',
    line: '#bdbab0',
    tint: '#ebe9e2',
  },
  Devin: {
    slug: 'devin',
    mark: 'Dv',
    color: '#3b6fd8',
    line: '#aec4ef',
    tint: '#e2eafa',
  },
  Markdown: {
    slug: 'markdown',
    mark: 'MD',
    color: '#8a867b',
    line: '#cfcbbf',
    tint: '#ebe9e2',
  },
};

const logos = import.meta.glob('../assets/logos/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export function ToolBadge({ tool }: { tool: ToolName }) {
  if (tool === 'Markdown') return <MarkdownIcon size={20} />;
  const brand = TOOL_BRANDS[tool];
  const url = logos[`../assets/logos/${brand.slug}.svg`];
  if (url)
    return (
      <img
        className="tool-logo"
        src={url}
        alt=""
        aria-hidden="true"
        width={20}
        height={20}
      />
    );
  return (
    <span
      className="tool-badge"
      aria-hidden="true"
      style={{ background: brand.color }}
    >
      {brand.mark}
    </span>
  );
}
