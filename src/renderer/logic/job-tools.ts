/* Small pure helpers for the tool list of a job in the Jobs tab. */
import type { ActivityItem } from '../../shared/types/activity';

/* Only these CLIs report their tool calls; the others print plain text, so Mochi has nothing to list. */
export const TOOL_REPORTING_PROVIDERS = ['claude', 'codex', 'agy'];

export const reportsTools = (provider: string): boolean => TOOL_REPORTING_PROVIDERS.includes(provider);

export function formatToolMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function toolStatusMark(status: ActivityItem['status']): string {
  return status === 'ok' ? '✓' : status === 'error' ? '✕' : '…';
}

/* "2 file · 1 mcp · 1 command": counts by kind, most used first. */
export function summarizeToolKinds(tools: ActivityItem[] | null | undefined): string {
  const counts = new Map<string, number>();
  for (const t of tools || []) counts.set(t.kind, (counts.get(t.kind) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([kind, n]) => `${n} ${kind}`)
    .join(' · ');
}
