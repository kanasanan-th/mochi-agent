/* Checks a request to add an MCP server to a CLI's configuration. Adding a stdio server means a command will run on the
   user's machine, so everything here is allow-listed, and secret-looking values are refused (OWASP A03, A05, LLM06). */
import {
  MCP_AGENT_CAPS,
  MCP_AGENTS,
  type McpAgent,
  type McpGlobalDraft,
  type McpScope
} from '../../shared/types/mcp-global';
import { containsSecretLikeValue, isValidSlug } from './plugins.validation';

const ENV_KEY_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
const HEADER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
const COMMAND_RE = /^[A-Za-z0-9._:/\\-]{1,200}$/;
const REFERENCE_RE = /\$\{?[A-Za-z_]/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

const MAX_ARGS = 20;
const MAX_ARG_LEN = 300;
const MAX_PAIRS = 20;
const MAX_VALUE_LEN = 500;

type Checked = { ok: true; draft: McpGlobalDraft } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/* A value that may be written to the CLI's config. Real secrets are refused; and for a CLI that does not replace
   ${VAR}, a reference would be stored as that literal text and never work, so it is refused with the reason. */
function checkValue(label: string, value: string, agent: McpAgent): string | null {
  if (value.length > MAX_VALUE_LEN) return `${label} is too long (max ${MAX_VALUE_LEN} characters).`;
  if (CONTROL_RE.test(value)) return `${label} must not contain line breaks or control characters.`;
  if (containsSecretLikeValue(value)) {
    return agent === 'agy'
      ? `Blocked: ${label} looks like a real secret. agy keeps values as typed and does not read environment variables, so add this server yourself in a terminal with "agy mcp add".`
      : `Blocked: ${label} looks like a real secret. Use an environment variable reference such as \${NAME} instead.`;
  }
  if (!MCP_AGENT_CAPS[agent].envReferences && REFERENCE_RE.test(value)) {
    return `${label} uses a \${VAR} reference, but ${MCP_AGENT_CAPS[agent].label} does not replace variables, so it would be stored as plain text.`;
  }
  return null;
}

function pairs(
  raw: unknown,
  label: string,
  keyRe: RegExp,
  agent: McpAgent
): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const out: Record<string, string> = {};
  if (raw === undefined || raw === null) return { ok: true, value: out };
  if (!isRecord(raw)) return fail(`${label} must be an object.`);
  const entries = Object.entries(raw);
  if (entries.length > MAX_PAIRS) return fail(`Too many ${label} (max ${MAX_PAIRS}).`);
  for (const [k, v] of entries) {
    const key = k.trim();
    if (!keyRe.test(key)) return fail(`Invalid ${label} name "${key.slice(0, 40)}".`);
    const val = String(v ?? '').trim();
    const bad = checkValue(`${label} "${key}"`, val, agent);
    if (bad) return fail(bad);
    out[key] = val;
  }
  return { ok: true, value: out };
}

export function validateMcpGlobalDraft(raw: unknown): Checked {
  if (!isRecord(raw)) return fail('Invalid MCP server request.');
  const agent = MCP_AGENTS.find((a) => a === raw.agent);
  if (!agent) return fail('Choose which agent to add the server to.');
  const caps = MCP_AGENT_CAPS[agent];
  const scope: McpScope = raw.scope === 'project' ? 'project' : 'global';
  if (!caps.scopes.includes(scope)) {
    return fail(
      scope === 'project'
        ? `${caps.label} cannot add a project-level server from Mochi. Use a global server, or the Project MCP list for Claude Code.`
        : `${caps.label} cannot add a global server from Mochi.`
    );
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!isValidSlug(name)) return fail('Server name must be lowercase letters, numbers, or hyphens (1-41 characters).');
  const transport = raw.transport === 'http' ? 'http' : 'stdio';

  const env = pairs(raw.env, 'env variable', ENV_KEY_RE, agent);
  if (!env.ok) return env;
  const headers = pairs(raw.headers, 'header', HEADER_NAME_RE, agent);
  if (!headers.ok) return headers;

  if (transport === 'http') {
    const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return fail('A valid http:// or https:// URL is required.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      return fail('Only http:// and https:// URLs are allowed.');
    if (parsed.username || parsed.password) return fail('Do not put a user name or password in the URL.');
    const badUrl = checkValue('URL', rawUrl, agent);
    if (badUrl) return fail(badUrl);
    if (Object.keys(headers.value).length && !caps.headers) {
      return fail(`${caps.label} cannot take headers on the command line. Use the bearer token variable instead.`);
    }
    let bearer: string | undefined;
    if (
      raw.bearerTokenEnvVar !== undefined &&
      raw.bearerTokenEnvVar !== null &&
      String(raw.bearerTokenEnvVar).trim() !== ''
    ) {
      bearer = String(raw.bearerTokenEnvVar).trim();
      if (agent !== 'codex')
        return fail('The bearer token variable is only for Codex. Use a header for the other agents.');
      if (!ENV_KEY_RE.test(bearer))
        return fail('The bearer token variable must be an environment variable NAME in UPPER_SNAKE_CASE.');
    }
    return {
      ok: true,
      draft: {
        agent,
        scope,
        name,
        transport,
        url: parsed.toString(),
        headers: headers.value,
        ...(bearer ? { bearerTokenEnvVar: bearer } : {})
      }
    };
  }

  const command = typeof raw.command === 'string' ? raw.command.trim() : '';
  if (!COMMAND_RE.test(command))
    return fail('Command must be an executable name or path (letters, numbers, . _ : / \\ -).');
  const rawArgs = raw.args === undefined || raw.args === null ? [] : raw.args;
  if (!Array.isArray(rawArgs) || rawArgs.length > MAX_ARGS)
    return fail(`Arguments must be a list of at most ${MAX_ARGS} items.`);
  const args: string[] = [];
  for (const a of rawArgs) {
    const s = String(a ?? '');
    if (s.length > MAX_ARG_LEN) return fail(`An argument is too long (max ${MAX_ARG_LEN} characters).`);
    if (CONTROL_RE.test(s)) return fail('Arguments must not contain line breaks or control characters.');
    if (containsSecretLikeValue(s))
      return fail('Blocked: an argument looks like a real secret. Pass it through an environment variable instead.');
    args.push(s);
  }
  if (Object.keys(headers.value).length) return fail('Headers are only for http servers.');
  return { ok: true, draft: { agent, scope, name, transport, command, args, env: env.value } };
}

export function validateMcpName(raw: unknown): string | null {
  return typeof raw === 'string' && isValidSlug(raw.trim()) ? raw.trim() : null;
}

export function validateMcpAgent(raw: unknown): McpAgent | null {
  return MCP_AGENTS.find((a) => a === raw) ?? null;
}
