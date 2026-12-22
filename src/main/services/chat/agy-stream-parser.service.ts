import {
  ACTIVITY_LIMITS,
  type ActivityItem,
  type ActivityKind,
  type ActivityUsage
} from '../../../shared/types/activity';
import {
  clipText,
  extractToolOutput,
  redactSecrets,
  type StreamOutcome,
  type StreamParserOptions,
  type ToolLabel
} from './stream-parser.service';

/* Reads `agy --output-format stream-json`: one JSON object per line.
     {"event":"init","init":{"model","tools":[...],"expanded_commands":[{"name","type"}]}}
     {"event":"step_update","step_update":{"step_index","state":"ACTIVE"|"DONE","step_type":"tool"|"agent_response"|
        "user_input"|...,"tool_name","tool_info":{"name","parameters":{...}},"duration_seconds","text_delta"}}
     {"event":"result","result":{"status":"SUCCESS","response":"..."}}
   Like the Claude parser it treats everything as untrusted data, skips what it does not know and never throws. */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

function readAgyUsage(result: Record<string, unknown>): ActivityUsage | null {
  const u = isRecord(result.usage) ? result.usage : null;
  if (!u) return null;
  const inputTokens = count(u.input_tokens);
  const outputTokens = count(u.output_tokens);
  const cacheReadTokens = count(u.cache_read_tokens ?? u.cache_read_input_tokens);
  const cacheWriteTokens = count(u.cache_write_tokens ?? u.cache_creation_input_tokens);
  if (inputTokens === 0 && outputTokens === 0 && cacheReadTokens === 0 && cacheWriteTokens === 0) return null;
  return {
    contextTokens: inputTokens + cacheReadTokens + cacheWriteTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    contextWindow: null,
    costUsd: null
  };
}

function readDeniedActions(result: Record<string, unknown>): string[] {
  if (!Array.isArray(result.denied_actions)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of result.denied_actions) {
    if (!isRecord(entry)) continue;
    const display = clipText(redactSecrets(str(entry.display_name)), 40);
    const action = clipText(redactSecrets(str(entry.action)), 40);
    const label =
      display && action && display.toLowerCase() !== action.toLowerCase()
        ? `${display} (${action})`
        : display || action;
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
    if (out.length >= 10) break;
  }
  return out;
}

/* agy's tool names, grouped the same way as the Claude ones. */
const COMMAND_TOOLS = new Set(['run_command', 'command_status', 'send_command_input', 'run_workflow']);
const FILE_TOOLS = new Set([
  'view_file',
  'read_file',
  'list_dir',
  'find_by_name',
  'grep_search',
  'write_to_file',
  'write_file',
  'replace_file_content',
  'multi_replace_file_content',
  'sed_file',
  'notebook_edit',
  'notebook_execution'
]);
const SEARCH_TOOLS = new Set(['search_web', 'read_url_content', 'open_browser_url', 'read_browser_page']);
const AGENT_TOOLS = new Set([
  'invoke_subagent',
  'define_subagent',
  'manage_subagents',
  'browser_subagent',
  'send_message'
]);

/* The most telling parameter first: a command, a path, a query. */
const PARAM_KEYS = [
  'CommandLine',
  'Command',
  'command',
  'TargetFile',
  'AbsolutePath',
  'Path',
  'path',
  'DirectoryPath',
  'SearchPath',
  'Query',
  'query',
  'Url',
  'URL',
  'Pattern',
  'Name',
  'name',
  'Prompt',
  'Message'
];

/* Extracts a skill name when a file-read tool opens a SKILL.md inside a skills/<name>/ directory. */
function skillNameFromPath(filePath: string): string | null {
  if (!filePath) return null;
  const m = /(?:^|[\\/])skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i.exec(filePath.trim());
  return m ? clipText(redactSecrets(m[1]), 60) : null;
}

export function classifyAgyTool(toolName: string, parameters: unknown): ToolLabel {
  const params = isRecord(parameters) ? parameters : {};

  /* agy calls MCP servers via call_mcp_tool({ ServerName, ToolName, Arguments }). */
  if (toolName === 'call_mcp_tool') {
    const server = str(params.ServerName) || str(params.server_name) || str(params.server);
    const tool = str(params.ToolName) || str(params.tool_name) || str(params.tool);
    const mcpName = [server, tool].filter(Boolean).join('.') || 'call_mcp_tool';
    const rawArgs = params.Arguments ?? params.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs
        : isRecord(rawArgs) && Object.keys(rawArgs).length
          ? JSON.stringify(rawArgs)
          : '';
    return {
      kind: 'mcp',
      name: clipText(redactSecrets(mcpName), 80),
      detail: clipText(redactSecrets(argsStr), ACTIVITY_LIMITS.detail)
    };
  }

  let detail = '';
  for (const k of PARAM_KEYS) {
    const v = str(params[k]);
    if (v) {
      detail = v;
      break;
    }
  }
  if (FILE_TOOLS.has(toolName)) {
    const filePath = str(params.Path) || str(params.AbsolutePath) || str(params.TargetFile) || str(params.path);
    const skillName = toolName === 'read_file' || toolName === 'view_file' ? skillNameFromPath(filePath) : null;
    if (skillName) {
      return {
        kind: 'skill',
        name: skillName,
        detail: clipText(redactSecrets(filePath), ACTIVITY_LIMITS.detail)
      };
    }
  }
  if (!detail && Object.keys(params).length) detail = JSON.stringify(params);
  const clean = clipText(redactSecrets(detail), ACTIVITY_LIMITS.detail);
  const kind: ActivityKind = COMMAND_TOOLS.has(toolName)
    ? 'command'
    : FILE_TOOLS.has(toolName)
      ? 'file'
      : SEARCH_TOOLS.has(toolName)
        ? 'search'
        : AGENT_TOOLS.has(toolName)
          ? 'agent'
          : 'tool';
  return { kind, name: toolName || 'tool', detail: clean };
}

export interface AgyOutcome extends StreamOutcome {
  /* Slash commands and skills agy says it expanded for this prompt ("system" ones such as plan are left out). */
  expanded: { name: string; type: string }[];
  /* Tool/permission actions agy auto-denied in headless mode (e.g. "Bash (command)"). */
  deniedActions: string[];
  /* Intercepted native ask_question tool call converted to a fenced mochi-ask block. */
  askQuestionBlock: string | null;
}

/* Converts agy's native ask_question({ questions: [...] }) payload into a safe mochi-ask JSON block. */
function convertAskQuestion(params: unknown): string | null {
  if (!isRecord(params) || !Array.isArray(params.questions)) return null;
  const out: Array<{
    id: string;
    text: string;
    type: 'choice' | 'multi' | 'text';
    options?: Array<{ value: string; label: string }>;
  }> = [];
  for (const [i, raw] of params.questions.slice(0, 4).entries()) {
    if (!isRecord(raw)) continue;
    const text = clipText(redactSecrets(str(raw.question) || str(raw.text)), 240);
    if (!text) continue;
    const rawOpts = Array.isArray(raw.options) ? raw.options : [];
    const options = rawOpts
      .slice(0, 6)
      .map((o, j) => {
        const label = clipText(redactSecrets(typeof o === 'string' ? o : str(isRecord(o) ? o.label : '')), 120);
        return label ? { value: `o${j + 1}`, label } : null;
      })
      .filter((x): x is { value: string; label: string } => x !== null);
    const type: 'choice' | 'multi' | 'text' =
      options.length >= 2 ? (raw.is_multi_select === true || raw.multi === true ? 'multi' : 'choice') : 'text';
    out.push({ id: `q${i + 1}`, text, type, ...(type !== 'text' ? { options } : {}) });
  }
  if (!out.length) return null;
  return `\`\`\`mochi-ask\n${JSON.stringify({ title: 'คำถามจาก Agent', questions: out })}\n\`\`\``;
}

export class AgyStreamParser {
  private buffer = '';
  private readonly items: ActivityItem[] = [];
  private readonly bySteps = new Map<number, ActivityItem>();
  private truncated = 0;
  private deltas = '';
  private text: string | null = null;
  private isError = false;
  private ms: number | null = null;
  private sawEvents = false;
  private usage: ActivityUsage | null = null;
  private expanded: { name: string; type: string }[] = [];
  private deniedActions: string[] = [];
  private askQuestionBlock: string | null = null;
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

  end(): AgyOutcome {
    if (this.buffer.trim()) this.line(this.buffer);
    this.buffer = '';
    /* No final "result" event (it was cut off): the streamed pieces are all there is. */
    const text = this.text ?? (this.deltas.trim() ? this.deltas : null);
    return {
      text,
      isError: this.isError,
      items: this.items,
      truncated: this.truncated,
      ms: this.ms,
      sawEvents: this.sawEvents,
      usage: this.usage,
      expanded: this.expanded,
      deniedActions: this.deniedActions,
      askQuestionBlock: this.askQuestionBlock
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
    switch (event.event) {
      case 'init':
        this.sawEvents = true;
        this.onInit(event.init);
        break;
      case 'step_update':
        this.sawEvents = true;
        if (isRecord(event.step_update)) this.onStep(event.step_update);
        break;
      case 'result':
        this.sawEvents = true;
        this.onResult(event.result);
        break;
      default:
    }
  }

  private onInit(init: unknown): void {
    if (!isRecord(init) || !Array.isArray(init.expanded_commands)) return;
    this.expanded = init.expanded_commands
      .filter(isRecord)
      .map((c) => ({ name: str(c.name).slice(0, 80), type: str(c.type).slice(0, 20) }))
      .filter((c) => c.name && c.type !== 'system')
      .slice(0, 10);
    /* Surface expanded slash commands/skills live and record them in Activity. */
    for (const [idx, c] of this.expanded.entries()) {
      if (this.items.length >= ACTIVITY_LIMITS.items) {
        this.truncated++;
        continue;
      }
      const item: ActivityItem = {
        id: `exp-${idx}`,
        kind: 'skill',
        name: clipText(redactSecrets(c.name), 80),
        detail: c.type ? clipText(redactSecrets(c.type), 40) : '',
        status: 'ok',
        startedAt: this.now(),
        ms: 0
      };
      this.items.push(item);
      this.options.onItem?.(item, 'start');
    }
  }

  private onStep(step: Record<string, unknown>): void {
    const type = str(step.step_type);
    const state = str(step.state);
    const index = typeof step.step_index === 'number' ? step.step_index : -1;
    if (type === 'agent_response') {
      if (typeof step.text_delta === 'string') this.deltas += step.text_delta;
      return;
    }
    /* agy reports its own sub-agents as a step type of their own, with the task in subagent_info. */
    if (type !== 'tool' && type !== 'subagent') return;
    const info = isRecord(step.tool_info) ? step.tool_info : {};
    const name = str(step.tool_name) || str(info.name) || (type === 'subagent' ? 'invoke_subagent' : '');
    if (name === 'ask_question' && !this.askQuestionBlock) {
      this.askQuestionBlock = convertAskQuestion(info.parameters);
    }
    let item = this.bySteps.get(index);
    if (!item) {
      if (this.items.length >= ACTIVITY_LIMITS.items) {
        if (state === 'ACTIVE') this.truncated++;
        return;
      }
      const label = classifyAgyTool(name, info.parameters ?? step.subagent_info);
      item = { id: `s${index}`, ...label, status: 'pending', startedAt: this.now(), ms: null };
      this.items.push(item);
      if (index >= 0) this.bySteps.set(index, item);
      this.options.onItem?.(item, 'start');
    }
    if (state === 'DONE' || state === 'ERROR') {
      item.status = state === 'ERROR' || step.error || info.error ? 'error' : 'ok';
      const secs =
        typeof step.duration_seconds === 'number' &&
        Number.isFinite(step.duration_seconds) &&
        step.duration_seconds >= 0
          ? step.duration_seconds
          : null;
      item.ms = secs !== null ? Math.max(0, Math.round(secs * 1000)) : Math.max(0, this.now() - item.startedAt);
      const out = extractToolOutput(
        step.output ?? step.result ?? info.output ?? info.result ?? info.stdout ?? step.error ?? info.error
      );
      if (out) item.output = out;
      this.options.onItem?.(item, 'end');
    }
  }

  private onResult(result: unknown): void {
    if (!isRecord(result)) return;
    if (typeof result.response === 'string') this.text = result.response;
    const status = str(result.status).toUpperCase();
    if (status && status !== 'SUCCESS') this.isError = true;
    if (
      typeof result.duration_seconds === 'number' &&
      Number.isFinite(result.duration_seconds) &&
      result.duration_seconds >= 0
    ) {
      this.ms = Math.round(result.duration_seconds * 1000);
    }
    this.usage = readAgyUsage(result);
    this.deniedActions = readDeniedActions(result);
  }
}

export function parseAgyStream(output: string, options?: StreamParserOptions): AgyOutcome {
  const p = new AgyStreamParser(options);
  p.push(output);
  return p.end();
}
