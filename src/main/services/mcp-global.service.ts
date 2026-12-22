/* Adds, removes and switches MCP servers in a CLI's own configuration by running the CLI's "mcp" command (agy, claude,
   codex, gemini), so the CLI keeps its files in its own format. Mochi only builds an argument list and runs it
   without a shell. Nothing here runs unless a person asked for it in Plugin Studio, and what runs is exactly the
   command they were shown (see addMcpServer). */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ResolvedBinary } from '../types/chat.types';
import {
  MCP_AGENT_CAPS,
  type McpAgent,
  type McpGlobalDraft,
  type McpGlobalPreview,
  type McpGlobalResult,
  type McpScope
} from '../../shared/types/mcp-global';
import { SHELL_UNSAFE, killProcessTree, resolveBinary, spawnBinary, stripAnsi } from '../libs/process';
import { validateMcpAgent, validateMcpGlobalDraft, validateMcpName } from '../validation/mcp-global.validation';

export interface McpPlan {
  agent: McpAgent;
  args: string[];
  cwd: string;
  /* The command as text for the confirmation dialog. */
  display: string;
}

export interface McpCliResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type McpExec = (
  bin: ResolvedBinary,
  args: string[],
  opts: { cwd: string; timeoutMs: number }
) => Promise<McpCliResult>;

export interface McpDeps {
  exec?: McpExec;
  resolve?: (name: string) => Promise<ResolvedBinary | null>;
}

const TIMEOUT_MS = 20_000;
const MAX_OUTPUT = 20_000;

const pairFlags = (
  flag: string,
  obj: Record<string, string> | undefined,
  join: (k: string, v: string) => string
): string[] => Object.entries(obj ?? {}).flatMap(([k, v]) => [flag, join(k, v)]);

const quoteForDisplay = (a: string): string => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);

function plan(agent: McpAgent, args: string[], cwd: string): McpPlan {
  return { agent, args, cwd, display: [agent, ...args].map(quoteForDisplay).join(' ') };
}

/* The argument list of "<cli> mcp add ..." for one agent. Each CLI has its own flag order and names, taken from its
   documentation (Claude Code, Codex, Gemini CLI) and from "agy mcp add --help". */
export function buildAddArgs(d: McpGlobalDraft): string[] {
  const env = d.env ?? {};
  const headers = d.headers ?? {};
  const kv = (k: string, v: string): string => `${k}=${v}`;
  const header = (k: string, v: string): string => `${k}: ${v}`;
  const args = d.args ?? [];
  switch (d.agent) {
    case 'agy':
      /* Flags must come before the name. */
      return d.transport === 'http'
        ? ['mcp', 'add', '--type', 'http', ...pairFlags('-H', headers, header), d.name, d.url ?? '']
        : ['mcp', 'add', ...pairFlags('-e', env, kv), d.name, '--', d.command ?? '', ...args];
    case 'claude':
      /* A flag that takes a value must not sit right before the name, and "--" starts the server's own command. */
      return d.transport === 'http'
        ? [
            'mcp',
            'add',
            '--scope',
            'user',
            '--transport',
            'http',
            d.name,
            d.url ?? '',
            ...pairFlags('--header', headers, header)
          ]
        : [
            'mcp',
            'add',
            '--scope',
            'user',
            ...pairFlags('--env', env, kv),
            '--transport',
            'stdio',
            d.name,
            '--',
            d.command ?? '',
            ...args
          ];
    case 'codex':
      return d.transport === 'http'
        ? [
            'mcp',
            'add',
            d.name,
            '--url',
            d.url ?? '',
            ...(d.bearerTokenEnvVar ? ['--bearer-token-env-var', d.bearerTokenEnvVar] : [])
          ]
        : ['mcp', 'add', d.name, ...pairFlags('--env', env, kv), '--', d.command ?? '', ...args];
    case 'gemini': {
      /* The default scope of gemini is "project": always say which one. */
      const scope = d.scope === 'project' ? 'project' : 'user';
      return d.transport === 'http'
        ? ['mcp', 'add', '-s', scope, '-t', 'http', ...pairFlags('-H', headers, header), d.name, d.url ?? '']
        : [
            'mcp',
            'add',
            '-s',
            scope,
            '-t',
            'stdio',
            ...pairFlags('-e', env, kv),
            d.name,
            d.command ?? '',
            ...(args.length ? ['--', ...args] : [])
          ];
    }
  }
}

export function buildRemoveArgs(agent: McpAgent, scope: McpScope, name: string): string[] {
  switch (agent) {
    case 'claude':
      return ['mcp', 'remove', '--scope', 'user', name];
    case 'gemini':
      return ['mcp', 'remove', '-s', scope === 'project' ? 'project' : 'user', name];
    default:
      return ['mcp', 'remove', name];
  }
}

export function buildToggleArgs(name: string, enabled: boolean): string[] {
  return ['mcp', enabled ? 'enable' : 'disable', name];
}

/* A folder must exist before a CLI is started in it; global changes run from the temp folder. */
function workFolder(
  scope: McpScope,
  projectPath: string | null
): { ok: true; cwd: string } | { ok: false; error: string } {
  if (scope === 'global') return { ok: true, cwd: os.tmpdir() };
  try {
    if (projectPath && fs.statSync(projectPath).isDirectory()) return { ok: true, cwd: path.resolve(projectPath) };
  } catch {
    /* fall through */
  }
  return { ok: false, error: 'Select a project folder first for a project-level server.' };
}

export function planAdd(
  rawDraft: unknown,
  projectPath: string | null
): { ok: true; plan: McpPlan; draft: McpGlobalDraft } | { ok: false; error: string } {
  const checked = validateMcpGlobalDraft(rawDraft);
  if (!checked.ok) return checked;
  const folder = workFolder(checked.draft.scope, projectPath);
  if (!folder.ok) return folder;
  return { ok: true, plan: plan(checked.draft.agent, buildAddArgs(checked.draft), folder.cwd), draft: checked.draft };
}

export function previewMcpAdd(rawDraft: unknown, projectPath: string | null): McpGlobalPreview {
  const p = planAdd(rawDraft, projectPath);
  return p.ok ? { ok: true, command: p.plan.display, cwd: p.plan.cwd } : p;
}

const defaultExec: McpExec = (bin, args, { cwd, timeoutMs }) =>
  new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let done = false;
    const finish = (code: number | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    const child = spawnBinary(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);
    child.stdout?.on('data', (c: Buffer) => {
      if (stdout.length < MAX_OUTPUT) stdout += c.toString();
    });
    child.stderr?.on('data', (c: Buffer) => {
      if (stderr.length < MAX_OUTPUT) stderr += c.toString();
    });
    child.on('error', (err) => {
      stderr += err.message;
      finish(null);
    });
    child.on('close', (code) => finish(code));
  });

/* Runs one plan. A CLI that is started through cmd.exe (a .cmd shim on Windows) would read & | ^ % ! < > and quotes
   in an argument as shell syntax, so those are refused there. */
export async function runPlan(p: McpPlan, deps: McpDeps = {}): Promise<McpGlobalResult> {
  const bin = await (deps.resolve ?? resolveBinary)(p.agent);
  if (!bin) return { ok: false, error: `${MCP_AGENT_CAPS[p.agent].label} was not found on this computer.` };
  if (bin.shell && p.args.some((a) => SHELL_UNSAFE.test(a))) {
    return {
      ok: false,
      error: `${MCP_AGENT_CAPS[p.agent].label} starts through cmd.exe here, which would misread special characters in this request (& | ^ % ! < > or quotes). Add it in a terminal instead.`
    };
  }
  const res = await (deps.exec ?? defaultExec)(bin, p.args, { cwd: p.cwd, timeoutMs: TIMEOUT_MS });
  const text = stripAnsi(`${res.stdout}\n${res.stderr}`).trim().slice(0, 600);
  if (res.timedOut) return { ok: false, error: `${p.agent} did not finish in ${TIMEOUT_MS / 1000}s and was stopped.` };
  if (res.code !== 0 || /^\s*error\b/im.test(text))
    return { ok: false, error: text || `${p.agent} exited with code ${res.code}.` };
  return { ok: true, output: text };
}

/* Adds the server. `confirmedCommand` is the text the person saw and approved: if the request now builds a different
   command, nothing runs. */
export async function addMcpServer(
  rawDraft: unknown,
  projectPath: string | null,
  confirmedCommand: unknown,
  deps?: McpDeps
): Promise<McpGlobalResult> {
  const p = planAdd(rawDraft, projectPath);
  if (!p.ok) return p;
  if (typeof confirmedCommand !== 'string' || confirmedCommand !== p.plan.display) {
    return { ok: false, error: 'The command changed after it was shown. Preview it again and confirm.' };
  }
  return runPlan(p.plan, deps);
}

export async function removeMcpServer(
  rawAgent: unknown,
  rawScope: unknown,
  rawName: unknown,
  projectPath: string | null,
  deps?: McpDeps
): Promise<McpGlobalResult> {
  const agent = validateMcpAgent(rawAgent);
  const name = validateMcpName(rawName);
  if (!agent || !name) return { ok: false, error: 'Invalid agent or server name.' };
  const scope: McpScope = rawScope === 'project' ? 'project' : 'global';
  if (!MCP_AGENT_CAPS[agent].scopes.includes(scope))
    return { ok: false, error: `${MCP_AGENT_CAPS[agent].label} cannot remove a ${scope} server from Mochi.` };
  const folder = workFolder(scope, projectPath);
  if (!folder.ok) return folder;
  return runPlan(plan(agent, buildRemoveArgs(agent, scope, name), folder.cwd), deps);
}

/* Only agy can switch a server off and on without removing it. This changes the real agy configuration. */
export async function toggleMcpServer(
  rawAgent: unknown,
  rawName: unknown,
  enabled: unknown,
  deps?: McpDeps
): Promise<McpGlobalResult> {
  const agent = validateMcpAgent(rawAgent);
  const name = validateMcpName(rawName);
  if (!agent || !name) return { ok: false, error: 'Invalid agent or server name.' };
  if (!MCP_AGENT_CAPS[agent].toggle)
    return { ok: false, error: `${MCP_AGENT_CAPS[agent].label} cannot switch a server off and on from Mochi.` };
  return runPlan(plan(agent, buildToggleArgs(name, enabled === true), os.tmpdir()), deps);
}
