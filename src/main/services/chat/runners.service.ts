import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as tools from '../tools.service';
import { PW_MCP_SERVER_NAME, getPwMcpBridge } from '../playwright/mcp-bridge.service';
import {
  SHELL_UNSAFE,
  clip,
  meaningfulStderr,
  requireOutput,
  resolveBinary,
  runProcess,
  stripAnsi
} from '../../libs/process';
import type {
  Attachment,
  Effort,
  HistoryMessage,
  LogHandler,
  Memory,
  RunContext,
  RunResult,
  SlimePayload,
  Workspace
} from '../../types/chat.types';

interface OllamaCallParams {
  model: string | undefined;
  userText: string;
  history: HistoryMessage[];
  chatNotes?: string;
  memories: Memory[];
  attachments: Attachment[];
  effort: Effort;
  workspace?: Workspace;
  jobId: number;
  onLog?: LogHandler;
}

interface DemoParams {
  userText: string;
  effort: Effort;
  workspace: Workspace;
  jobId: number;
  onLog?: LogHandler;
}
import { recentCount } from './notes.service';
import { SYSTEM_PROMPT, formatMemories, imagePaths, ollamaImages } from './prompt.service';
import { resolveAgyModelId, waitForInFlightProviders } from './providers.service';
import { getLastProviders } from '../../libs/provider-cache';
import { ClaudeStreamParser } from './stream-parser.service';
import { AgyStreamParser } from './agy-stream-parser.service';
import { agyReadOnlySettings } from '../helpers/read-only.service';
import { CodexEventParser } from './codex-stream-parser.service';

export function callOllamaApi({
  model,
  userText,
  history,
  chatNotes,
  memories,
  attachments,
  effort,
  jobId,
  onLog
}: OllamaCallParams): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const chosen = model && model !== 'default' ? model : 'llama3.2';
    onLog?.({ jobId, level: 'run', text: `ollama api /api/chat model=${chosen}`, time: Date.now() });

    const messages = [
      {
        role: 'system',
        content: `${SYSTEM_PROMPT}\nEffort: ${effort.toUpperCase()}.${formatMemories(memories) ? `\n\n${formatMemories(memories)}` : ''}${chatNotes ? `\n\n${chatNotes}` : ''}`
      },
      ...history.slice(-recentCount('ollama')).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content
      })),
      { role: 'user', content: userText, ...ollamaImages(chosen, attachments) }
    ];
    const payload = JSON.stringify({ model: chosen, messages, stream: false, format: 'json' });

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 11434,
        path: '/api/chat',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        timeout: 180000
      },
      (res) => {
        let body = '';
        res.on('data', (c) => {
          body += c;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`Ollama HTTP ${res.statusCode}: ${clip(body, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(body)?.message?.content || body);
          } catch {
            resolve(body);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Ollama request timed out'));
    });
    req.write(payload);
    req.end();
  });
}

export function runDemo({ userText, effort, workspace, jobId, onLog }: DemoParams): Promise<string> {
  return new Promise<string>((resolve) => {
    const where = workspace.root ? path.basename(workspace.cwd) : 'no project';
    onLog?.({ jobId, level: 'scope', text: `cwd ${workspace.cwd}`, time: Date.now() });
    setTimeout(() => {
      onLog?.({ jobId, level: 'out', text: `demo provider reading "${where}"`, time: Date.now() });
    }, 250);

    const delay = effort === 'high' ? 1500 : effort === 'medium' ? 850 : 450;
    setTimeout(() => {
      const lower = userText.toLowerCase();
      let payload: SlimePayload;
      if (/[?]|งง|อะไร|ทำไม|how|why|what/.test(lower)) {
        payload = {
          reply: `Scope is "${where}" and effort is ${effort}. This is the offline demo provider, so pick a real CLI above to run actual work.`,
          emotion: 'confused',
          effect: 'question'
        };
      } else if (/เย้|สุดยอด|yay|awesome|great|!/.test(lower)) {
        payload = { reply: `Noted. Everything stays inside "${where}".`, emotion: 'excited', effect: 'exclaim' };
      } else {
        payload = {
          reply: `Understood: "${clip(userText, 80)}". Working inside "${where}" only (demo, effort ${effort}).`,
          emotion: 'happy',
          effect: effort === 'high' ? 'lightning' : 'sparkles'
        };
      }
      resolve(JSON.stringify(payload));
    }, delay);
  });
}

// ---------------------------------------------------------------------------
// Provider adapters: each returns the raw model text.
// ---------------------------------------------------------------------------
export async function runClaude(ctx: RunContext): Promise<string> {
  const { prompt, model, effort, cwd, jobId, onLog } = ctx;
  const bin = await resolveBinary('claude');
  if (!bin) throw new Error('claude CLI not found in PATH');

  /* stream-json prints every tool call as it happens, so the job can show what the agent is doing and the chat can
     list it afterwards; the reply comes from the final "result" event. */
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--restricted'];
  // Ask mode: edits are refused (in print mode nothing can be approved).
  if (ctx.mode === 'ask') args.push('--permission-mode', 'default');
  else args.push('--permission-mode', 'acceptEdits');
  if (model && model !== 'default') args.push('--model', model);
  if (effort) args.push('--effort', effort);
  if (ctx.blockedTools?.length) args.push('--disallowedTools', ...ctx.blockedTools);
  // MCP servers the user switched off: start Claude with only the others.
  /* Mochi's own Playwright server: the agent can run the test of the feature it built (see mcp-bridge.service). */
  const pwReg = ctx.workspace.root
    ? (getPwMcpBridge()?.register(ctx.workspace.root, ctx.mode === 'ask' ? 'ask' : 'edit') ?? null)
    : null;
  const mcp = tools.claudeMcpArgs(
    ctx.workspace.root,
    ctx.mcpOn,
    pwReg
      ? { [PW_MCP_SERVER_NAME]: { type: 'http', url: pwReg.url, headers: { Authorization: `Bearer ${pwReg.token}` } } }
      : undefined
  );
  args.push(...mcp.args);
  if (pwReg) args.push('--allowedTools', `mcp__${PW_MCP_SERVER_NAME}`);
  for (const dir of new Set(imagePaths(ctx.attachments).map((p) => path.dirname(p)))) args.push('--add-dir', dir);
  if (ctx.mode === 'ask') args.push('--disallowedTools', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit');

  const formatToolLog = (item: { kind: string; name: string; detail: string }): string => {
    const prefix = item.kind === 'skill' ? '[skill] ' : item.kind === 'mcp' ? '[mcp] ' : '';
    const what = item.detail ? `${item.name}: ${item.detail}` : item.name;
    return clip(`${prefix}${what}`, 120);
  };

  const parser = new ClaudeStreamParser({
    onItem: (item, phase) => {
      ctx.recordJobItem?.(item, phase);
      if (phase === 'start') {
        if (item.kind === 'skill' || item.kind === 'mcp') ctx.recordJobTool?.(item.kind, item.name);
        onLog({ jobId, level: 'tool', text: formatToolLog(item), time: Date.now() });
      } else if (phase === 'end' && item.output) {
        onLog({
          jobId,
          level: item.status === 'error' ? 'warn' : 'out',
          text: clip(`${item.name} → ${item.output}`, 180),
          time: Date.now()
        });
      }
    }
  });
  let run: RunResult;
  try {
    run = await runProcess({
      bin,
      args,
      stdinText: prompt,
      cwd,
      jobId,
      onLog,
      label: 'claude',
      onStdout: (chunk) => parser.push(chunk)
    });
  } finally {
    mcp.cleanup();
    pwReg?.dispose();
  }

  const outcome = parser.end();
  ctx.recordActivity?.({
    items: outcome.items,
    truncated: outcome.truncated,
    ms: outcome.ms,
    usage: outcome.usage
  });
  if (outcome.isError) throw new Error(clip(outcome.text || 'Claude returned an error', 300));
  if (outcome.text !== null) return outcome.text;
  if (outcome.sawEvents) {
    /* It was working but ended without a reply (killed, out of quota, crashed). */
    throw new Error(meaningfulStderr(run.stderr) || 'Claude stopped before it gave a reply');
  }
  return requireOutput(run, 'claude');
}

export async function runCodex(ctx: RunContext): Promise<string> {
  const { prompt, model, effort, cwd, jobId, onLog } = ctx;
  const bin = await resolveBinary('codex');
  if (!bin) throw new Error('codex CLI not found in PATH');

  const outFile = path.join(os.tmpdir(), `mochi-codex-${process.pid}-${jobId}-${Date.now()}.txt`);
  const args = [
    'exec',
    '--skip-git-repo-check',
    '--ephemeral',
    '-s',
    ctx.mode === 'ask' ? 'read-only' : 'workspace-write',
    '--color',
    'never',
    /* --json prints every tool call as an event; the reply still comes from the -o file below. */
    '--json',
    '-o',
    outFile
  ];
  if (model && model !== 'default') args.push('-m', model);
  if (effort) args.push('-c', `model_reasoning_effort=${effort}`);
  args.push(...tools.codexMcpArgs(ctx.mcpAll, ctx.mcpOn));
  for (const img of imagePaths(ctx.attachments)) args.push(`--image=${img}`);
  args.push('-');

  const parser = new CodexEventParser({
    onItem: (item, phase) => {
      ctx.recordJobItem?.(item, phase);
      if (phase !== 'start') return;
      if (item.kind === 'skill' || item.kind === 'mcp') ctx.recordJobTool?.(item.kind, item.name);
      const prefix = item.kind === 'skill' ? '[skill] ' : item.kind === 'mcp' ? '[mcp] ' : '';
      const what = item.detail ? `${item.name}: ${item.detail}` : item.name;
      onLog({ jobId, level: 'tool', text: clip(`${prefix}${what}`, 120), time: Date.now() });
    }
  });
  let run = await runProcess({
    bin,
    args,
    stdinText: prompt,
    cwd,
    jobId,
    onLog,
    label: 'codex',
    onStdout: (chunk) => parser.push(chunk)
  });
  /* An older Codex that does not know --json: run again without it, and without a tool list. */
  if (
    run.code !== 0 &&
    /unexpected argument '--json'|unknown (?:option|flag).*--json|unrecognized.*--json/i.test(run.stderr)
  ) {
    onLog({ jobId, level: 'warn', text: 'this codex has no --json: running without the tool list', time: Date.now() });
    run = await runProcess({
      bin,
      args: args.filter((a) => a !== '--json'),
      stdinText: prompt,
      cwd,
      jobId,
      onLog,
      label: 'codex'
    });
  }
  const events = parser.end();
  ctx.recordActivity?.({ items: events.items, truncated: events.truncated, ms: null });

  let text = '';
  try {
    text = fs.readFileSync(outFile, 'utf8');
  } catch {}
  try {
    fs.unlinkSync(outFile);
  } catch {}

  if (text.trim()) return text;
  if (events.error) throw new Error(events.error);
  if (run.code !== 0) {
    throw new Error(meaningfulStderr(run.stderr) || `codex exited with code ${run.code}`);
  }
  if (events.sawEvents) {
    throw new Error(meaningfulStderr(run.stderr) || 'codex stopped before it gave a reply');
  }
  return requireOutput(run, 'codex');
}

/*
 * agy's "--mode accept-edits" only auto-approves file edits and blocks every shell command
 * in headless (-p) mode. Using "--mode auto" together with "--sandbox" allows sandboxed
 * commands and workspace edits in Edit mode. "plan" alone does not stop edits, so agyLimits adds deny rules in Ask mode.
 */
export function agyModeFor(mode?: string): 'plan' | 'auto' {
  return mode === 'ask' ? 'plan' : 'auto';
}

/* The flags that make agy refuse every change: always in Ask mode and for helpers, never in Edit mode. An agy that does
   not know them fails to start, so Ask never runs without its limits. Helpers also may not read .env files. */
export function agyLimits(
  ctx: Pick<RunContext, 'mode' | 'readOnly' | 'workspace' | 'cwd'>,
  settingsFile?: string
): string[] {
  if (ctx.mode !== 'ask' && !ctx.readOnly) return [];
  const secretsRoot = ctx.readOnly ? (ctx.workspace.root ?? ctx.cwd) : null;
  return ['--no-server', '--settings', agyReadOnlySettings(secretsRoot, settingsFile)];
}

export function isUnsupportedAgyAutoMode(run: Pick<RunResult, 'code' | 'stderr'>): boolean {
  if (run.code === 0) return false;
  return /(?:invalid|unknown|unrecognized|unsupported).*(?:mode|value).*auto|invalid value ['"]?auto['"]?/i.test(
    run.stderr || ''
  );
}

export async function runAgy(ctx: RunContext): Promise<string> {
  const { prompt, model, effort, cwd, jobId, onLog, providerInfo } = ctx;
  const bin = await resolveBinary('agy');
  if (!bin) throw new Error('agy CLI not found in PATH');

  /* agy takes the prompt through -p=<prompt> (stdin is not read) and the flag
     must not be followed by another option, hence the "=" form. */
  /* stream-json lists every tool call as it happens and which slash commands agy expanded; the reply comes from the
     final "result" event. */
  const args = ['--sandbox', '--mode', agyModeFor(ctx.mode), '--output-format', 'stream-json'];
  args.push(...agyLimits(ctx));

  if (model && model !== 'default') {
    let agyInfo = providerInfo;
    let entry = agyInfo?.models?.find((m) => m.id === model);
    if (!entry?.variants) {
      const latest = getLastProviders().find((p) => p.id === 'agy') || null;
      if (latest) {
        agyInfo = latest;
        entry = agyInfo.models?.find((m) => m.id === model);
      }
    }
    /* If background model discovery is still running and we don't yet know this model's
       effort variants, wait briefly for it so we pass the exact variant id agy expects. */
    if (!entry?.variants) {
      const refreshed = await waitForInFlightProviders();
      const found = refreshed?.find((p) => p.id === 'agy');
      if (found) entry = found.models?.find((m) => m.id === model);
    }
    const variantId = resolveAgyModelId(entry, effort);
    if (variantId) {
      args.push('--model', variantId);
    } else {
      args.push('--model', model);
      if (effort) args.push('--effort', effort);
    }
  } else if (effort) {
    args.push('--effort', effort);
  }
  /* Grant agy sandbox read access to directories holding attached screenshots or files
     (e.g. mochi-captures in temp), matching runClaude's --add-dir behaviour. */
  for (const dir of new Set((ctx.attachments || []).map((p) => path.dirname(p)).filter(Boolean))) {
    args.push('--add-dir', dir);
  }
  const promptArg = `-p=${prompt}`;
  if (bin.shell && SHELL_UNSAFE.test(prompt)) {
    throw new Error(
      `agy is installed as a wrapper script (${bin.path}) that can only run through cmd.exe, ` +
        'which cannot pass this message safely. Install agy as a native .exe or through npm.'
    );
  }
  // Windows limits a whole command line to 32,767 characters.
  if (promptArg.length > 30000) {
    throw new Error('This conversation is too long to pass to agy. Start a new chat and try again.');
  }
  args.push(promptArg);

  const makeParser = () =>
    new AgyStreamParser({
      onItem: (item, phase) => {
        ctx.recordJobItem?.(item, phase);
        if (phase === 'start') {
          if (item.kind === 'skill' || item.kind === 'mcp') ctx.recordJobTool?.(item.kind, item.name);
          const prefix = item.kind === 'skill' ? '[skill] ' : item.kind === 'mcp' ? '[mcp] ' : '';
          const what = item.detail ? `${item.name}: ${item.detail}` : item.name;
          onLog({ jobId, level: 'tool', text: clip(`${prefix}${what}`, 120), time: Date.now() });
        } else if (phase === 'end' && item.output) {
          onLog({
            jobId,
            level: item.status === 'error' ? 'warn' : 'out',
            text: clip(`${item.name} → ${item.output}`, 180),
            time: Date.now()
          });
        }
      }
    });
  let parser = makeParser();
  let run = await runProcess({
    bin,
    args,
    stdinText: '',
    cwd,
    jobId,
    onLog,
    label: 'agy',
    timeoutMs: ctx.timeoutMs,
    onStdout: (chunk) => parser.push(chunk)
  });
  /* Older agy (< v1.3.5) may not recognise "--mode auto": fall back cleanly to "accept-edits". */
  if (ctx.mode !== 'ask' && isUnsupportedAgyAutoMode(run)) {
    onLog({
      jobId,
      level: 'warn',
      text: 'this agy version does not support --mode auto: falling back to --mode accept-edits',
      time: Date.now()
    });
    const fallbackArgs = args.map((a, i) => (i > 0 && args[i - 1] === '--mode' ? 'accept-edits' : a));
    parser = makeParser();
    run = await runProcess({
      bin,
      args: fallbackArgs,
      stdinText: '',
      cwd,
      jobId,
      onLog,
      label: 'agy',
      onStdout: (chunk) => parser.push(chunk)
    });
  }
  const outcome = parser.end();
  ctx.recordActivity?.({
    items: outcome.items,
    truncated: outcome.truncated,
    ms: outcome.ms,
    usage: outcome.usage
  });
  if (outcome.deniedActions.length > 0) {
    onLog({
      jobId,
      level: 'warn',
      text: clip(`agy denied permission: ${outcome.deniedActions.join(', ')}`, 160),
      time: Date.now()
    });
  }
  /* The user started the message with /name: say so when agy did not run it, instead of answering something else. */
  if (ctx.expectSlash && !outcome.expanded.some((c) => c.name === ctx.expectSlash)) {
    onLog({
      jobId,
      level: 'warn',
      text: `agy did not expand /${ctx.expectSlash}: it was treated as plain text`,
      time: Date.now()
    });
  }
  if (outcome.askQuestionBlock && !(outcome.text && /```mochi-ask/i.test(outcome.text))) {
    onLog({
      jobId,
      level: 'warn',
      text: 'intercepted native ask_question: converted to mochi-ask card',
      time: Date.now()
    });
    const extra = outcome.text?.trim() ? `${outcome.text.trim()}\n\n` : '';
    return JSON.stringify({
      reply: `${extra}${outcome.askQuestionBlock}`,
      emotion: 'confused',
      effect: 'question'
    });
  }
  if (outcome.isError) throw new Error(clip(outcome.text || 'agy returned an error', 300));
  if (!outcome.text?.trim() && outcome.deniedActions.length > 0) {
    const list = outcome.deniedActions.join(', ');
    const isMcp = outcome.deniedActions.some((a) => /\bmcp\b/i.test(a));
    const isShell = outcome.deniedActions.some((a) => /command|bash|shell|powershell/i.test(a));
    const hint = isMcp
      ? 'Allow this MCP tool in agy settings, or ask without using external MCP tools.'
      : isShell
        ? 'Try asking Mochi to read files directly without shell commands, or allow the action in agy settings.'
        : 'Allow the action in agy settings or switch to Edit mode.';
    throw new Error(`agy blocked ${list} in headless mode (permission required). ${hint}`);
  }
  if (outcome.text !== null) return outcome.text;
  if (outcome.sawEvents) throw new Error(meaningfulStderr(run.stderr) || 'agy stopped before it gave a reply');
  return requireOutput(run, 'agy');
}

export async function runOpenCode(ctx: RunContext): Promise<string> {
  const { prompt, model, cwd, jobId, onLog } = ctx;
  const bin = await resolveBinary('opencode');
  if (!bin) throw new Error('opencode CLI not found in PATH');

  const args = ['run'];
  // opencode's built-in "plan" agent is its read-only agent.
  if (ctx.mode === 'ask') args.push('--agent', 'plan');
  if (model && model !== 'default') args.push('-m', model);

  const run = await runProcess({ bin, args, stdinText: prompt, cwd, jobId, onLog, label: 'opencode' });
  const out = requireOutput(run, 'opencode');
  // opencode prefixes the answer with a "> agent · model" header line.
  return stripAnsi(out).replace(/^\s*>\s.*·.*\r?\n/, '');
}

export async function runGemini(ctx: RunContext): Promise<string> {
  const { prompt, model, cwd, jobId, onLog } = ctx;
  const bin = await resolveBinary('gemini');
  if (!bin) throw new Error('gemini CLI not found in PATH');

  const args = [];
  if (model && model !== 'default') args.push('-m', model);
  /* Headless Gemini cannot ask for approval, so edits need auto_edit; in Ask
     mode they stay at the default, where they are refused. */
  if (ctx.mode !== 'ask') args.push('--approval-mode', 'auto_edit');
  const run = await runProcess({ bin, args, stdinText: prompt, cwd, jobId, onLog, label: 'gemini' });
  return requireOutput(run, 'gemini');
}

export async function runOllama(ctx: RunContext): Promise<string> {
  const { prompt, model, history, chatNotes, memories, attachments, effort, workspace, text, cwd, jobId, onLog } = ctx;
  try {
    return await callOllamaApi({
      model,
      userText: text,
      history,
      chatNotes,
      memories,
      attachments,
      effort,
      workspace,
      jobId,
      onLog
    });
  } catch (apiErr) {
    const bin = await resolveBinary('ollama');
    if (!bin) throw apiErr;
    const chosen = model && model !== 'default' ? model : 'llama3.2';
    const run = await runProcess({
      bin,
      args: ['run', chosen],
      stdinText: prompt,
      cwd,
      jobId,
      onLog,
      label: 'ollama'
    });
    return requireOutput(run, 'ollama');
  }
}
