import type { ActivityUsage } from '../../shared/types/activity';
import type { UsageTotals } from '../../shared/types/slime-api';

/* Turns the token counts the CLI reported into what the usage card shows. Pure. */

export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}K`.replace('.0K', 'K');
  return `${(n / 1_000_000).toFixed(1)}M`.replace('.0M', 'M');
}

export function formatCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '';
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(usd < 10 ? 2 : 1)}`;
}

export interface ContextShare {
  used: number;
  /* The model's window when the CLI said it. Without it there is no share to show. */
  window: number | null;
  /* 0-100, one decimal at most; null without a window. */
  pct: number | null;
}

export function contextShare(usage: ActivityUsage | null | undefined): ContextShare | null {
  if (!usage || usage.contextTokens <= 0) return null;
  const window = usage.contextWindow && usage.contextWindow > 0 ? usage.contextWindow : null;
  const pct = window ? Math.min(100, Math.round((usage.contextTokens / window) * 1000) / 10) : null;
  return { used: usage.contextTokens, window, pct };
}

/* The newest reply with token counts gives the context now; all of them add up to the chat's totals. */
export function summarizeReplies(replies: readonly { activity?: { usage?: ActivityUsage | null } | null }[]): {
  last: ActivityUsage | null;
  totals: UsageTotals;
} {
  const totals: UsageTotals = {
    replies: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0
  };
  let last: ActivityUsage | null = null;
  for (const r of replies) {
    const u = r.activity?.usage;
    if (!u) continue;
    last = u;
    totals.replies += 1;
    totals.inputTokens += u.inputTokens;
    totals.outputTokens += u.outputTokens;
    totals.cacheReadTokens += u.cacheReadTokens;
    totals.cacheWriteTokens += u.cacheWriteTokens;
    totals.costUsd += u.costUsd ?? 0;
  }
  return { last, totals };
}

/* Severity for the colour of the bar. */
export const contextLevel = (pct: number | null): 'ok' | 'warn' | 'high' =>
  pct === null || pct < 60 ? 'ok' : pct < 85 ? 'warn' : 'high';
