import type { SpecType } from '../../shared/types';

export const TYPE_LABELS: Record<SpecType, string> = {
  workflow: 'Slash workflows',
  instruction: 'Instructions',
  subagent: 'Subagents',
  hooks: 'Hooks',
};

export const TYPE_ORDER = Object.keys(TYPE_LABELS) as SpecType[];
