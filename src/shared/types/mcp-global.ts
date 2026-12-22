/* Adding and removing MCP servers in the CLI's own configuration (global for every project, or one project).
   Mochi never writes those files itself: it asks the CLI to do it with the CLI's own "mcp" command. */

export type McpAgent = 'agy' | 'claude' | 'codex' | 'gemini';
export const MCP_AGENTS: McpAgent[] = ['agy', 'claude', 'codex', 'gemini'];

export type McpScope = 'global' | 'project';

export interface McpGlobalDraft {
  agent: McpAgent;
  scope: McpScope;
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  /* Codex only: the NAME of an environment variable that holds the bearer token (never the token). */
  bearerTokenEnvVar?: string;
}

export interface McpAgentCaps {
  label: string;
  /* Which scopes the CLI's "mcp add" can write through Mochi. */
  scopes: McpScope[];
  /* The CLI can switch a server off and on without removing it. */
  toggle: boolean;
  /* The CLI replaces ${VAR} in env values and headers when it starts a server. agy keeps the text as it is. */
  envReferences: boolean;
  /* Headers can be given on the command line (Codex only takes a bearer token variable). */
  headers: boolean;
}

export const MCP_AGENT_CAPS: Record<McpAgent, McpAgentCaps> = {
  agy: { label: 'Antigravity (agy)', scopes: ['global'], toggle: true, envReferences: false, headers: true },
  claude: { label: 'Claude Code', scopes: ['global'], toggle: false, envReferences: true, headers: true },
  codex: { label: 'Codex', scopes: ['global'], toggle: false, envReferences: true, headers: false },
  gemini: { label: 'Gemini CLI', scopes: ['global', 'project'], toggle: false, envReferences: true, headers: true }
};

/* How to register the bundled "mochi-web" server (web_search and web_fetch) as an MCP server of an agent. */
export type MochiWebPreset =
  { ok: true; name: string; command: string; args: string[]; nodeFound: boolean } | { ok: false; error: string };

export type McpGlobalPreview = { ok: true; command: string; cwd: string } | { ok: false; error: string };
export type McpGlobalResult = { ok: true; output: string } | { ok: false; error: string };
