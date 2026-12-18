import {
  ACTIVITY_LIMITS,
  type ActivityItem,
  type ActivityKind,
  type ActivityUsage
} from '../../../shared/types/activity';

/* Reads the line-delimited JSON that `claude -p --output-format stream-json --verbose` prints while it works: every
   tool call and its result, then a final "result" event with the reply. Everything in it comes from a model and the
   tools it ran, so it is data: it is clipped, stripped of secrets and only ever shown as plain text. Unknown events
   and broken lines are skipped; the parser never throws. */

const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi
];
const KEY_VALUE =
  /\b(api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd)(["']?\s*[=:]\s*)(["']?)[^\s"',;&]+/gi;

export function redactSecrets(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) out = out.replace(p, '[secret]');
  return out.replace(KEY_VALUE, (_m, key: string, sep: string, quote: string) => `${key}${sep}${quote}[secret]`);
}

export function clipText(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const FILE_TOOLS = new Set([
  'Read',
  'Edit',
  'Write',
  'MultiEdit',
  'NotebookEdit',
  'NotebookRead',
  'Glob',
  'Grep',
  'LS'
]);
const COMMAND_TOOLS = new Set(['Bash', 'BashOutput', 'KillShell', 'KillBash', 'SlashCommand']);
const SEARCH_TOOLS = new Set(['WebSearch', 'WebFetch']);
const AGENT_TOOLS = new Set(['Task', 'Agent']);

export interface ToolLabel {
  kind: ActivityKind;
  name: string;
  detail: string;
}

/* What to call a tool call, and the one most useful thing about it (a command, a path, a query). */
export function classifyTool(toolName: string, input: unknown): ToolLabel {
  const args = isRecord(input) ? input : {};
  const first = (...keys: string[]): string => {
    for (const k of keys) {
      const v = str(args[k]);
      if (v) return v;
    }
    return '';
  };
  const rawDetail = (d: string): string => clipText(redactSecrets(d), ACTIVITY_LIMITS.detail);

  if (toolName === 'Skill') {
    const skill = first('skill', 'command', 'name') || 'skill';
    return { kind: 'skill', name: skill, detail: rawDetail(first('args', 'arguments')) };
  }
  if (COMMAND_TOOLS.has(toolName)) {
    return {
      kind: 'command',
      name: toolName,
      detail: rawDetail(first('command', 'description', 'shell_id', 'bash_id'))
    };
  }
  if (FILE_TOOLS.has(toolName)) {
    return { kind: 'file', name: toolName, detail: rawDetail(first('file_path', 'path', 'notebook_path', 'pattern')) };
  }
  if (SEARCH_TOOLS.has(toolName)) {
    return { kind: 'search', name: toolName, detail: rawDetail(first('query', 'url', 'prompt')) };
  }
  if (AGENT_TOOLS.has(toolName)) {
    return { kind: 'agent', name: toolName, detail: rawDetail(first('description', 'prompt', 'subagent_type')) };
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(toolName);
  if (mcp) {
    const detail = first('query', 'url', 'path', 'name', 'id') || (isRecord(input) ? JSON.stringify(input) : '');
    return { kind: 'mcp', name: `${mcp[1]}.${mcp[2]}`, detail: rawDetail(detail) };
  }
  return { kind: 'tool', name: toolName || 'tool', detail: rawDetail(isRecord(input) ? JSON.stringify(input) : '') };
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/* The result event carries "usage" (this reply's token counts) and "modelUsage" (per model, with the window size and
   cost). The window size and cost are taken from the model that was used most. */
export function readUsage(event: Record<string, unknown>): ActivityUsage | null {
  const u = isRecord(event.usage) ? event.usage : null;
  if (!u) return null;
  const inputTokens = count(u.input_tokens);
  const cacheReadTokens = count(u.cache_read_input_tokens);
  const cacheWriteTokens = count(u.cache_creation_input_tokens);
  let contextWindow: number | null = null;
  let best = -1;
  if (isRecord(event.modelUsage)) {
    for (const m of Object.values(event.modelUsage)) {
      if (!isRecord(m)) continue;
      const used = count(m.inputTokens) + count(m.outputTokens);
      if (used > best && count(m.contextWindow) > 0) {
        best = used;
        contextWindow = count(m.contextWindow);
      }
    }
  }
  const cost =
    typeof event.total_cost_usd === 'number' && Number.isFinite(event.total_cost_usd) ? event.total_cost_usd : null;
  return {
    contextTokens: inputTokens + cacheReadTokens + cacheWriteTokens,
    inputTokens,
    outputTokens: count(u.output_tokens),
    cacheReadTokens,
    cacheWriteTokens,
    contextWindow,
    costUsd: cost !== null && cost >= 0 ? cost : null
  };
}

export interface StreamOutcome {
  /* The reply from the final "result" event, or null when there was none. */
  text: string | null;
  isError: boolean;
  items: ActivityItem[];
  /* Calls beyond the limit that were counted but not kept. */
  truncated: number;
  /* The job time the CLI reported, in ms. */
  ms: number | null;
  /* True once any recognised event (not just any text) was read. */
  sawEvents: boolean;
  /* Tokens and cost the result event reported, when it did. */
  usage: ActivityUsage | null;
}

export interface StreamParserOptions {
  /* Called when a call starts and again when its result arrives (status and ms are then set). */
  onItem?: (item: ActivityItem, phase: 'start' | 'end') => void;
  now?: () => number;
}

export class ClaudeStreamParser {
  private buffer = '';
  private readonly byId = new Map<string, ActivityItem>();
  private readonly items: ActivityItem[] = [];
  private truncated = 0;
  private text: string | null = null;
  private isError = false;
  private ms: number | null = null;
  private sawEvents = false;
  private usage: ActivityUsage | null = null;
  /* What the model had in its window at its last call: the result event adds up every call of the job. */
  private lastCall = 0;
  private counter = 0;
  private readonly now: () => number;

  constructor(private readonly options: StreamParserOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  /* Feed raw output as it arrives; lines may be split across chunks. */
  push(chunk: string): void {
    this.buffer += chunk;
    let at: number;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at + 1);
      this.line(line);
    }
    /* A runaway line without a newline must not grow without bound. */
    if (this.buffer.length > 2_000_000) this.buffer = '';
  }

  end(): StreamOutcome {
    if (this.buffer.trim()) this.line(this.buffer);
    this.buffer = '';
    return {
      text: this.text,
      isError: this.isError,
      items: this.items,
      truncated: this.truncated,
      ms: this.ms,
      sawEvents: this.sawEvents,
      usage: this.usage
    };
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
    if (!isRecord(event)) return;
    switch (event.type) {
      case 'assistant':
        this.sawEvents = true;
        this.readCall(event);
        this.blocks(event, (b) => this.onUse(b));
        break;
      case 'user':
        this.sawEvents = true;
        this.blocks(event, (b) => this.onResult(b));
        break;
      case 'result':
        this.sawEvents = true;
        this.isError =
          event.is_error === true || (typeof event.subtype === 'string' && event.subtype.startsWith('error'));
        if (typeof event.result === 'string') this.text = event.result;
        if (typeof event.duration_ms === 'number' && Number.isFinite(event.duration_ms))
          this.ms = Math.round(event.duration_ms);
        this.usage = readUsage(event);
        if (this.usage && this.lastCall > 0) this.usage.contextTokens = this.lastCall;
        break;
      default:
        if (event.type === 'system') this.sawEvents = true;
    }
  }

  private readCall(event: Record<string, unknown>): void {
    const message = event.message;
    const u = isRecord(message) && isRecord(message.usage) ? message.usage : null;
    if (!u) return;
    const total = count(u.input_tokens) + count(u.cache_read_input_tokens) + count(u.cache_creation_input_tokens);
    if (total > 0) this.lastCall = total;
  }

  private blocks(event: Record<string, unknown>, visit: (block: Record<string, unknown>) => void): void {
    const message = event.message;
    const content = isRecord(message) ? message.content : null;
    if (!Array.isArray(content)) return;
    for (const b of content) if (isRecord(b)) visit(b);
  }

  private onUse(block: Record<string, unknown>): void {
    if (block.type !== 'tool_use') return;
    const label = classifyTool(str(block.name), block.input);
    const id = str(block.id) || `n${++this.counter}`;
    if (this.items.length >= ACTIVITY_LIMITS.items) {
      this.truncated++;
      return;
    }
    const item: ActivityItem = { id, ...label, status: 'pending', startedAt: this.now(), ms: null };
    this.items.push(item);
    this.byId.set(id, item);
    this.options.onItem?.(item, 'start');
  }

  private onResult(block: Record<string, unknown>): void {
    if (block.type !== 'tool_result') return;
    const item = this.byId.get(str(block.tool_use_id));
    if (!item) return;
    item.status = block.is_error === true ? 'error' : 'ok';
    item.ms = Math.max(0, this.now() - item.startedAt);
    const out = extractToolOutput(block.content);
    if (out) item.output = out;
    this.options.onItem?.(item, 'end');
  }
}

export function extractToolOutput(raw: unknown): string {
  let text = '';
  if (typeof raw === 'string') {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map((part) =>
        isRecord(part) && typeof part.text === 'string' ? part.text : typeof part === 'string' ? part : ''
      )
      .filter(Boolean)
      .join(' ');
  } else if (isRecord(raw)) {
    const pieces = [raw.output, raw.stdout, raw.stderr, raw.result, raw.text, raw.message, raw.error]
      .map((v) => (typeof v === 'string' ? v.trim() : ''))
      .filter(Boolean);
    text = pieces.join(' | ');
  }
  if (!text.trim()) return '';
  return clipText(redactSecrets(text), ACTIVITY_LIMITS.output);
}

/* One-shot helper for tests and fixtures. */
export function parseClaudeStream(output: string, options?: StreamParserOptions): StreamOutcome {
  const p = new ClaudeStreamParser(options);
  p.push(output);
  return p.end();
}
