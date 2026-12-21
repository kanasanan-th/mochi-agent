export type ToolProvider = string;
export type ToolSource = 'project' | 'user' | 'project file' | 'built-in';

export interface Frontmatter {
  meta: Record<string, string>;
  body: string;
}

/* A server definition read from a CLI config; untrusted shape, may hold secrets. */
export interface McpServerDef {
  url?: unknown;
  command?: unknown;
  [key: string]: unknown;
}

export interface McpDefinition {
  def: McpServerDef;
  source: ToolSource;
  enabled?: boolean;
}

export interface McpListing {
  name: string;
  detail: string;
  source: ToolSource;
  switchable: boolean;
  configuredOff: boolean;
}

export interface ClaudeMcpArgs {
  args: string[];
  cleanup(): void;
}

export interface Root {
  dir: string;
  source: ToolSource;
}

export interface ToolEntry {
  name: string;
  description: string;
  source: ToolSource;
  file: string;
  /* True when only the user can start it (a slash command), not the model on its own. */
  userOnly?: boolean;
}

export type PublicToolEntry = Omit<ToolEntry, 'file'>;

export interface ToolsListing {
  mcp: McpListing[];
  /* False when Mochi cannot read this CLI's MCP servers (the CLI manages them itself). */
  mcpSupported: boolean;
  skills: PublicToolEntry[];
  commands: PublicToolEntry[];
  /* Config files that could not be read or parsed, so the page can say why something is missing. */
  warnings: string[];
}

export interface UsedSlash {
  kind: 'command' | 'skill';
  name: string;
}

export interface SlashExpansion {
  text: string;
  used: UsedSlash | null;
  /* True when the CLI expands the slash command itself: the text is passed on unchanged, at the start of the prompt. */
  native?: boolean;
}
