import { ACTIVITY_LIMITS, type ActivityItem } from '../../../shared/types/activity';
import {
  clipText,
  extractToolOutput,
  redactSecrets,
  type StreamParserOptions,
  type ToolLabel
} from './stream-parser.service';

/* Reads `codex exec --json`: one JSON event per line on stdout.
     {"type":"item.started"|"item.updated"|"item.completed","item":{"id","type":"command_execution"|"file_change"|
        "mcp_tool_call"|"web_search"|"reasoning"|"agent_message"|...,...}}
   Only the tool-like items become activity. The reply itself is not read from here: Codex writes it to the file given
   with -o, so a change in this format can at worst leave the activity list empty. Everything is untrusted data. */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const detail = (d: string): string => clipText(redactSecrets(d), ACTIVITY_LIMITS.detail);

function describe(item: Record<string, unknown>): ToolLabel | null {
  switch (item.type) {
    case 'command_execution':
      return { kind: 'command', name: 'shell', detail: detail(str(item.command)) };
    case 'file_change': {
      const changes = Array.isArray(item.changes) ? item.changes.filter(isRecord) : [];
      const paths = changes.map((c) => `${str(c.kind) ? str(c.kind) + ' ' : ''}${str(c.path)}`.trim()).filter(Boolean);
      return { kind: 'file', name: 'apply_patch', detail: detail(paths.join(', ')) };
    }
    case 'mcp_tool_call': {
      const name = [str(item.server), str(item.tool)].filter(Boolean).join('.') || 'mcp';
      const args = isRecord(item.arguments) ? JSON.stringify(item.arguments) : str(item.arguments);
      return { kind: 'mcp', name, detail: detail(args) };
    }
    case 'web_search':
      return { kind: 'search', name: 'web_search', detail: detail(str(item.query)) };
    default:
      return null;
  }
}

/* What a finished call returned: a command's output, an MCP result's text, or the error. Redacted and clipped. */
function resultOf(item: Record<string, unknown>): string {
  const candidates: unknown[] = [item.aggregated_output, item.output];
  if (isRecord(item.result)) candidates.push(item.result.content ?? item.result);
  else candidates.push(item.result);
  const err = isRecord(item.error) ? item.error.message : item.error;
  candidates.push(err);
  for (const c of candidates) {
    const text = extractToolOutput(c);
    if (text) return text;
  }
  return '';
}

export class CodexEventParser {
  private buffer = '';
  private readonly items: ActivityItem[] = [];
  private readonly byId = new Map<string, ActivityItem>();
  private truncated = 0;
  private sawEvents = false;
  private errorMessage: string | null = null;
  private counter = 0;
  private readonly now: () => number;

  constructor(private readonly options: StreamParserOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  push(chunk: string): void {
    this.buffer += chunk;
    let at: number;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at + 1);
      this.line(line);
    }
    if (this.buffer.length > 2_000_000) this.buffer = '';
  }

  end(): { items: ActivityItem[]; truncated: number; sawEvents: boolean; error: string | null } {
    if (this.buffer.trim()) this.line(this.buffer);
    this.buffer = '';
    return { items: this.items, truncated: this.truncated, sawEvents: this.sawEvents, error: this.errorMessage };
  }

  private line(raw: string): void {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return;
    let event: unknown;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (!isRecord(event) || typeof event.type !== 'string') return;
    if (event.type === 'error') {
      this.sawEvents = true;
      const msg = str(event.message) || (isRecord(event.error) ? str(event.error.message) : '');
      if (msg) this.errorMessage = clipText(redactSecrets(msg), 300);
      return;
    }
    if (event.type === 'turn.failed') {
      this.sawEvents = true;
      const msg = (isRecord(event.error) ? str(event.error.message) : '') || str(event.message);
      if (msg) this.errorMessage = clipText(redactSecrets(msg), 300);
      return;
    }
    if (/^(thread|turn|item)\./.test(event.type)) this.sawEvents = true;
    if (!/^item\.(started|updated|completed)$/.test(event.type) || !isRecord(event.item)) return;
    this.onItem(event.type.slice(5), event.item);
  }

  private onItem(phase: string, item: Record<string, unknown>): void {
    const label = describe(item);
    if (!label) return;
    const id = str(item.id) || `n${++this.counter}`;
    let entry = this.byId.get(id);
    if (!entry) {
      if (this.items.length >= ACTIVITY_LIMITS.items) {
        if (phase === 'started' || phase === 'completed') this.truncated++;
        return;
      }
      entry = { id, ...label, status: 'pending', startedAt: this.now(), ms: null };
      this.items.push(entry);
      this.byId.set(id, entry);
      this.options.onItem?.(entry, 'start');
    } else {
      /* the command text or the changed paths may only be complete in a later update */
      entry.detail = label.detail || entry.detail;
    }
    const status = str(item.status);
    if (phase === 'completed' || status === 'completed' || status === 'failed') {
      const failed =
        status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0) || item.error != null;
      entry.status = failed ? 'error' : 'ok';
      entry.ms = Math.max(0, this.now() - entry.startedAt);
      const out = resultOf(item);
      if (out) entry.output = out;
      this.options.onItem?.(entry, 'end');
    }
  }
}

export function parseCodexEvents(output: string, options?: StreamParserOptions) {
  const p = new CodexEventParser(options);
  p.push(output);
  return p.end();
}
