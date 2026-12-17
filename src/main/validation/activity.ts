import {
  ACTIVITY_LIMITS,
  type Activity,
  type ActivityItem,
  type ActivityKind,
  type ActivityStatus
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
export function sanitizeActivity(value: unknown): Activity | null {
  if (!isRecord(value)) return null;
  const items: ActivityItem[] = [];
  if (Array.isArray(value.items)) {
    for (const raw of value.items.slice(0, ACTIVITY_LIMITS.items)) {
      if (!isRecord(raw)) continue;
      const kind = typeof raw.kind === 'string' && KINDS.has(raw.kind) ? (raw.kind as ActivityKind) : 'tool';
      const status = typeof raw.status === 'string' && STATUSES.has(raw.status) ? (raw.status as ActivityStatus) : 'ok';
      items.push({
        id: text(raw.id, 80),
        kind,
        name: text(raw.name, 80) || 'tool',
        detail: text(raw.detail, ACTIVITY_LIMITS.detail),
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
  if (!items.length && !log.length) return null;
  return { items, truncated: num(value.truncated) ?? 0, log, ms: num(value.ms) };
}
