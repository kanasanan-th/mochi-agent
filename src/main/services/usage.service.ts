/* Adds up the token counts that replies reported, for the "usage" card. Pure: the database hands over the rows. */
import type { ActivityUsage } from '../../shared/types/activity';
import { sanitizeUsage } from '../validation/activity';
import type { UsageTotals } from '../../shared/types/slime-api';

export type { UsageTotals };

export const emptyTotals = (): UsageTotals => ({
  replies: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0
});

export function addUsage(total: UsageTotals, u: ActivityUsage | null | undefined): void {
  if (!u) return;
  total.replies += 1;
  total.inputTokens += u.inputTokens;
  total.outputTokens += u.outputTokens;
  total.cacheReadTokens += u.cacheReadTokens;
  total.cacheWriteTokens += u.cacheWriteTokens;
  total.costUsd += u.costUsd ?? 0;
}

/* Each row is the stored Activity JSON of one reply; broken or foreign rows are skipped. */
export function sumActivityRows(rows: readonly string[]): UsageTotals {
  const total = emptyTotals();
  for (const raw of rows) {
    try {
      const parsed: unknown = JSON.parse(raw);
      const usage =
        typeof parsed === 'object' && parsed !== null ? sanitizeUsage((parsed as { usage?: unknown }).usage) : null;
      addUsage(total, usage);
    } catch {
      /* not JSON: skip */
    }
  }
  return total;
}

/* Midnight of the day `now` falls in, in the computer's time zone. */
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
