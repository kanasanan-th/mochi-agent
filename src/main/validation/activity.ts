import {
  ACTIVITY_LIMITS,
  type Activity,
  type ActivityItem,
  type ActivityKind,
  type ActivityStatus,
  type ActivityUsage
} from '../../shared/types/activity';

const KINDS: ReadonlySet<string> = new Set<ActivityKind>([
  'skill',
  'command',
  'file',
  'mcp',
  'search',
  'agent',
  'tool'
]);
const STATUSES: ReadonlySet<string> = new Set<ActivityStatus>(['ok', 'error', 'pending']);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;

/* Anything read back from the database (or a corrupt file) is checked and clipped again before it is used: wrong
   types are dropped, lists and texts are cut to their limits. Returns null when there is nothing usable. */
const TOKEN_MAX = 1e10;
const token = (v: unknown): number => {
  const n = num(v);
  return n !== null && n >= 0 && n <= TOKEN_MAX ? Math.round(n) : 0;
};

/* Token counts come from a CLI: keep only plain, bounded numbers. */
export function sanitizeUsage(value: unknown): ActivityUsage | null {
  if (!isRecord(value)) return null;
  const inputTokens = token(value.inputTokens);
  const outputTokens = token(value.outputTokens);
  const cacheReadTokens = token(value.cacheReadTokens);
  const cacheWriteTokens = token(value.cacheWriteTokens);
  const contextTokens = token(value.contextTokens) || inputTokens + cacheReadTokens + cacheWriteTokens;
  if (!contextTokens && !outputTokens) return null;
  const window = num(value.contextWindow);
  const cost = typeof value.costUsd === 'number' && Number.isFinite(value.costUsd) ? value.costUsd : null;
  return {
    contextTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    contextWindow: window !== null && window > 0 && window <= TOKEN_MAX ? Math.round(window) : null,
    costUsd: cost !== null && cost >= 0 && cost < 1e6 ? cost : null
  };
}

export function sanitizeActivity(value: unknown): Activity | null {
  if (!isRecord(value)) return null;
  const items: ActivityItem[] = [];
  if (Array.isArray(value.items)) {
    for (const raw of value.items.slice(0, ACTIVITY_LIMITS.items)) {
      if (!isRecord(raw)) continue;
      const kind = typeof raw.kind === 'string' && KINDS.has(raw.kind) ? (raw.kind as ActivityKind) : 'tool';
      const status = typeof raw.status === 'string' && STATUSES.has(raw.status) ? (raw.status as ActivityStatus) : 'ok';
      const out = text(raw.output, ACTIVITY_LIMITS.output);
      items.push({
        id: text(raw.id, 80),
        kind,
        name: text(raw.name, 80) || 'tool',
        detail: text(raw.detail, ACTIVITY_LIMITS.detail),
        ...(out ? { output: out } : {}),
        status,
        startedAt: num(raw.startedAt) ?? 0,
        ms: num(raw.ms)
      });
    }
  }
  const log: Activity['log'] = [];
  if (Array.isArray(value.log)) {
    for (const raw of value.log.slice(-ACTIVITY_LIMITS.log)) {
      if (!isRecord(raw)) continue;
      log.push({
        level: text(raw.level, 16) || 'info',
        text: text(raw.text, ACTIVITY_LIMITS.logText),
        time: num(raw.time) ?? 0
      });
    }
  }
  const usage = sanitizeUsage(value.usage);
  if (!items.length && !log.length && !usage) return null;
  return { items, truncated: num(value.truncated) ?? 0, log, ms: num(value.ms), ...(usage ? { usage } : {}) };
}
