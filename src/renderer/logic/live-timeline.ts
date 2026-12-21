import type { AgentLogEntry, ChatMessage } from '../../shared/types/slime-api';

export type LiveStepKind = 'skill' | 'mcp' | 'tool' | 'cmd' | 'file' | 'info' | 'warn' | 'err';
export type LiveStepStatus = 'run' | 'ok' | 'warn' | 'fail';

export interface LiveStep {
  kind: LiveStepKind;
  badge: string;
  text: string;
  status: LiveStepStatus;
  time: number;
}

export const MAX_LIVE_STEPS = 12;

/* Formats elapsed milliseconds as M:SS (e.g. 0:14, 1:05). */
export function formatElapsed(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* True for periodic "waiting for <cli> (16s)" heartbeat lines that update the status line
   without adding noise rows to the live timeline list. */
export function isHeartbeatLog(entry: AgentLogEntry): boolean {
  return entry.level === 'info' && /^waiting for\s+.+\(\d+s\)$/i.test(String(entry.text || '').trim());
}

/* Converts a streamed agent:log entry into a timeline step, or null if it should not create a row. */
export function logEntryToLiveStep(entry: AgentLogEntry): LiveStep | null {
  const text = String(entry.text || '').trim();
  if (!text) return null;
  if (entry.level === 'scope' || entry.level === 'diag') return null;
  if (isHeartbeatLog(entry)) return null;

  const time = typeof entry.time === 'number' && Number.isFinite(entry.time) ? entry.time : Date.now();

  if (entry.level === 'err') {
    return { kind: 'err', badge: 'err', text, status: 'fail', time };
  }
  if (entry.level === 'warn') {
    return { kind: 'warn', badge: 'warn', text, status: 'warn', time };
  }
  if (entry.level === 'tool') {
    if (/^\[skill\]\s+/i.test(text)) {
      return { kind: 'skill', badge: 'skill', text: text.replace(/^\[skill\]\s+/i, ''), status: 'run', time };
    }
    if (/^\[mcp\]\s+/i.test(text)) {
      return { kind: 'mcp', badge: 'mcp', text: text.replace(/^\[mcp\]\s+/i, ''), status: 'run', time };
    }
    const isFile =
      /^(view_file|read_file|read|edit|write|replace|multi_replace|apply_patch|list_dir|find_by_name|grep)/i.test(text);
    const isCmd = /^(run_command|bash|shell|powershell|cmd)/i.test(text);
    const kind: LiveStepKind = isFile ? 'file' : isCmd ? 'cmd' : 'tool';
    return { kind, badge: kind, text, status: 'run', time };
  }
  if (entry.level === 'run') {
    return { kind: 'cmd', badge: 'run', text, status: 'run', time };
  }
  if (entry.level === 'start') {
    return { kind: 'info', badge: 'init', text, status: 'run', time };
  }
  if (entry.level === 'ok' || entry.level === 'out') {
    return { kind: 'info', badge: 'done', text, status: 'ok', time };
  }
  return { kind: 'info', badge: 'step', text, status: 'run', time };
}

/* Appends a new step to an immutable-style list: marks the previous active step as completed
   and caps the visible list to the most recent MAX_LIVE_STEPS entries. */
export function appendLiveStep(
  steps: LiveStep[],
  next: LiveStep,
  maxSteps = MAX_LIVE_STEPS
): {
  steps: LiveStep[];
  hiddenCount: number;
} {
  const updated = steps.map((s) => (s.status === 'run' ? { ...s, status: 'ok' as const } : s));
  updated.push(next);
  if (updated.length <= maxSteps) return { steps: updated, hiddenCount: 0 };
  const hiddenCount = updated.length - maxSteps;
  return { steps: updated.slice(-maxSteps), hiddenCount };
}

/* Builds a plain-text diagnostic log for the "Copy Log" button on a failed reply. */
export function formatErrorLog(msg: ChatMessage): string {
  const lines: string[] = [];
  const header = [msg.provider || 'agent', msg.model && msg.model !== 'default' ? msg.model : null, msg.effort]
    .filter(Boolean)
    .join(' / ');
  lines.push(`=== Mochi Error Log (${header || 'unknown'}) ===`);
  lines.push(String(msg.content || '').trim());

  const items = msg.activity?.items ?? [];
  if (items.length > 0) {
    lines.push('', '--- Steps ---');
    for (const it of items) {
      const dur = it.ms !== null && it.ms !== undefined ? ` (${it.ms}ms)` : '';
      lines.push(`[${it.status}] ${it.kind} ${it.name}${it.detail ? `: ${it.detail}` : ''}${dur}`);
    }
  }

  const log = msg.activity?.log ?? [];
  if (log.length > 0) {
    lines.push('', '--- Job Log ---');
    for (const l of log) {
      lines.push(`[${l.level}] ${l.text}`);
    }
  }
  return lines.join('\n');
}
