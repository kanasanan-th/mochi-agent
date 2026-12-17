import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as tools from '../tools.service';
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
import { SYSTEM_PROMPT, formatMemories, imagePaths, ollamaImages } from './prompt.service';
import { resolveAgyModelId } from './providers.service';
import { ClaudeStreamParser } from './stream-parser.service';
import { AgyStreamParser } from './agy-stream-parser.service';
import { CodexEventParser } from './codex-stream-parser.service';

export function callOllamaApi({
  model,
  userText,
  history,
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
        content: `${SYSTEM_PROMPT}\nEffort: ${effort.toUpperCase()}.${formatMemories(memories) ? `\n\n${formatMemories(memories)}` : ''}`
      },
      ...history.slice(-8).map((m) => ({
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
  // MCP servers the user switched off: start Claude with only the others.
  const mcp = tools.claudeMcpArgs(ctx.workspace.root, ctx.mcpOn);
  args.push(...mcp.args);
  for (const dir of new Set(imagePaths(ctx.attachments).map((p) => path.dirname(p)))) args.push('--add-dir', dir);
  if (ctx.mode === 'ask') args.push('--disallowedTools', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit');

  const parser = new ClaudeStreamParser({
    onItem: (item, phase) => {
      if (phase !== 'start') return;
      const what = item.detail ? `${item.name}: ${item.detail}` : item.name;
      onLog({ jobId, level: 'tool', text: clip(what, 110), time: Date.now() });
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
      if (phase !== 'start') return;
      const what = item.detail ? `${item.name}: ${item.detail}` : item.name;
      onLog({ jobId, level: 'tool', text: clip(what, 110), time: Date.now() });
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
  return requireOutput(run, 'codex');
}

export async function runAgy(ctx: RunContext): Promise<string> {
  const { prompt, model, effort, cwd, jobId, onLog, providerInfo } = ctx;
  const bin = await resolveBinary('agy');
  if (!bin) throw new Error('agy CLI not found in PATH');

  /* agy takes the prompt through -p=<prompt> (stdin is not read) and the flag
     must not be followed by another option, hence the "=" form. */
  /* stream-json lists every tool call as it happens and which slash commands agy expanded; the reply comes from the
     final "result" event. */
  const args = ['--sandbox', '--mode', ctx.mode === 'ask' ? 'plan' : 'accept-edits', '--output-format', 'stream-json'];

  if (model && model !== 'default') {
    const entry = providerInfo?.models?.find((m) => m.id === model);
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

  const parser = new AgyStreamParser({
    onItem: (item, phase) => {
      if (phase !== 'start') return;
      const what = item.detail ? `${item.name}: ${item.detail}` : item.name;
      onLog({ jobId, level: 'tool', text: clip(what, 110), time: Date.now() });
    }
  });
  const run = await runProcess({
    bin,
    args,
    stdinText: '',
    cwd,
    jobId,
    onLog,
    label: 'agy',
    onStdout: (chunk) => parser.push(chunk)
  });
  const outcome = parser.end();
  ctx.recordActivity?.({ items: outcome.items, truncated: outcome.truncated, ms: outcome.ms });
  for (const c of outcome.expanded)
    onLog({ jobId, level: 'info', text: `agy expanded /${c.name} (${c.type})`, time: Date.now() });
  /* The user started the message with /name: say so when agy did not run it, instead of answering something else. */
  if (ctx.expectSlash && !outcome.expanded.some((c) => c.name === ctx.expectSlash)) {
    onLog({
      jobId,
      level: 'warn',
      text: `agy did not expand /${ctx.expectSlash}: it was treated as plain text`,
      time: Date.now()
    });
  }
  if (outcome.isError) throw new Error(clip(outcome.text || 'agy returned an error', 300));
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
  const { prompt, model, history, memories, attachments, effort, workspace, text, cwd, jobId, onLog } = ctx;
  try {
    return await callOllamaApi({
      model,
      userText: text,
      history,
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
