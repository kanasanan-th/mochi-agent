/* What a CLI can already use (MCP servers), plus skills and custom commands
   found on disk, so the chat can list them, expand /commands and switch MCP
   servers off for a run. */
//
/* Only names, descriptions and short non-secret hints (a command name or a
   host) are ever sent to the page. Server definitions (which may hold tokens)
   stay in this process. */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  ClaudeMcpArgs,
  Frontmatter,
  McpDefinition,
  McpListing,
  McpServerDef,
  Root,
  SlashExpansion,
  ToolEntry,
  ToolsListing,
  ToolSource
} from '../types/tools.types';

const MAX_BODY = 60 * 1024;

/* Files that could not be read or parsed during one listTools() call, so a broken config shows up as a warning
   instead of a server or skill that silently vanishes. Listing is synchronous, so a module-level sink is safe. */
let warningSink: string[] | null = null;
const warn = (text: string): void => {
  if (warningSink && warningSink.length < 20 && !warningSink.includes(text)) warningSink.push(text);
};
const home = os.homedir();

const readText = (p: string): string | null => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

const isDir = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const sameDir = (a: string | null | undefined, b: string | null | undefined): boolean => {
  if (!a || !b) return false;
  const norm = (p: string): string => path.resolve(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
};

// "---\nkey: value\n---\nbody" -> { meta, body }
function parseFrontmatter(text: unknown): Frontmatter {
  const m = String(text || '').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: String(text || '') };
  const meta: Record<string, string> = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    /* A block scalar ("description: >-" followed by indented lines) is joined into one line. */
    if (/^[>|][+-]?$/.test(v)) {
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(' ');
    }
    v = v.replace(/^(['"])(.*)\1$/, '$2');
    meta[kv[1]] = v;
  }
  return { meta, body: m[2] };
}

const clip = (s: unknown, n = 140): string => {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// ---------------------------------------------------------------------------
// MCP servers
// ---------------------------------------------------------------------------
function hintFor(def: McpServerDef | null | undefined): string {
  if (!def || typeof def !== 'object') return '';
  if (def.url) {
    try {
      return new URL(String(def.url)).host;
    } catch {
      return 'http';
    }
  }
  if (def.command) return path.basename(String(def.command)).replace(/\.(exe|cmd|bat)$/i, '');
  return '';
}

// Claude Code: ~/.claude.json (global and per-project) and <project>/.mcp.json.
/* Narrows parsed JSON to a plain object, otherwise an empty one. */
function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function claudeMcpDefinitions(projectPath?: string | null): Record<string, McpDefinition> {
  const defs: Record<string, McpDefinition> = {};
  const add = (obj: unknown, source: ToolSource): void => {
    for (const [name, def] of Object.entries(asRecord(obj))) {
      if (def && typeof def === 'object' && !(name in defs)) defs[name] = { def: def as McpServerDef, source };
    }
  };
  try {
    const j = asRecord(JSON.parse(readText(path.join(home, '.claude.json')) || '{}'));
    if (projectPath) {
      for (const [p, v] of Object.entries(asRecord(j.projects))) {
        if (sameDir(p, projectPath)) add(asRecord(v).mcpServers, 'project');
      }
    }
    add(j.mcpServers, 'user');
  } catch {
    warn('~/.claude.json is not valid JSON, so its MCP servers are not listed');
  }
  if (projectPath) {
    try {
      add(asRecord(JSON.parse(readText(path.join(projectPath, '.mcp.json')) || '{}')).mcpServers, 'project file');
    } catch {
      warn('.mcp.json is not valid JSON, so its MCP servers are not listed');
    }
  }
  return defs;
}

// Codex: [mcp_servers.<name>] tables in ~/.codex/config.toml.
function codexMcpDefinitions(): Record<string, McpDefinition> {
  const text = readText(path.join(home, '.codex', 'config.toml'));
  const defs: Record<string, McpDefinition> = {};
  if (!text) return defs;
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = line.match(/^\[(.+)\]$/);
    if (header) {
      const m = header[1].match(/^mcp_servers\.(?:"([^"]+)"|([\w-]+))$/);
      current = m ? m[1] || m[2] : null;
      if (current && !defs[current]) defs[current] = { def: {}, source: 'user', enabled: true };
      continue;
    }
    if (!current) continue;
    const kv = line.match(/^(command|url|enabled)\s*=\s*(.+)$/);
    if (!kv) continue;
    const val = kv[2].replace(/\s+#.*$/, '').trim();
    const entry = defs[current];
    if (kv[1] === 'enabled') entry.enabled = val !== 'false';
    else entry.def[kv[1]] = val.replace(/^["']|["']$/g, '');
  }
  return defs;
}

/* Reads the "mcpServers" object of a JSON file into `defs` (a name found earlier wins). A remote server may call its
   address url, serverUrl or httpUrl; the rest of the app only knows url. Returns false when the file is broken. */
function addJsonServers(defs: Record<string, McpDefinition>, file: string, source: ToolSource): boolean {
  const text = readText(file);
  if (!text || !text.trim()) return true;
  let servers: Record<string, unknown>;
  try {
    servers = asRecord(asRecord(JSON.parse(text)).mcpServers);
  } catch {
    return false;
  }
  for (const [name, raw] of Object.entries(servers)) {
    if (name in defs || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const def: McpServerDef = { ...(raw as Record<string, unknown>) };
    const url = [def.url, def.serverUrl, def.httpUrl].find((u) => typeof u === 'string' && u);
    if (url) def.url = url;
    defs[name] = { def, source, enabled: (raw as Record<string, unknown>).disabled !== true };
  }
  return true;
}

/* Antigravity (agy): ~/.gemini/config/mcp_config.json for every project, <project>/.agents/mcp_config.json for one. */
function agyMcpDefinitions(projectPath?: string | null): Record<string, McpDefinition> {
  const defs: Record<string, McpDefinition> = {};
  if (projectPath && !addJsonServers(defs, path.join(projectPath, '.agents', 'mcp_config.json'), 'project file')) {
    warn('.agents/mcp_config.json is not valid JSON, so its MCP servers are not listed');
  }
  if (!addJsonServers(defs, path.join(home, '.gemini', 'config', 'mcp_config.json'), 'user')) {
    warn('~/.gemini/config/mcp_config.json is not valid JSON, so its MCP servers are not listed');
  }
  return defs;
}

/* Gemini CLI: "mcpServers" in ~/.gemini/settings.json (user) and <project>/.gemini/settings.json (project). */
function geminiMcpDefinitions(projectPath?: string | null): Record<string, McpDefinition> {
  const defs: Record<string, McpDefinition> = {};
  if (projectPath && !addJsonServers(defs, path.join(projectPath, '.gemini', 'settings.json'), 'project file')) {
    warn('.gemini/settings.json is not valid JSON, so its MCP servers are not listed');
  }
  if (!addJsonServers(defs, path.join(home, '.gemini', 'settings.json'), 'user')) {
    warn('~/.gemini/settings.json is not valid JSON, so its MCP servers are not listed');
  }
  return defs;
}

/* Which CLIs keep MCP servers where Mochi can read them. */
export const MCP_READABLE_PROVIDERS = ['claude', 'codex', 'agy', 'gemini'];

function listMcp(provider: string, projectPath?: string | null): McpListing[] {
  const defs: Record<string, McpDefinition> =
    provider === 'claude'
      ? claudeMcpDefinitions(projectPath)
      : provider === 'codex'
        ? codexMcpDefinitions()
        : provider === 'agy'
          ? agyMcpDefinitions(projectPath)
          : provider === 'gemini'
            ? geminiMcpDefinitions(projectPath)
            : {};
  return Object.entries(defs).map(([name, d]) => ({
    name,
    detail: hintFor(d.def),
    source: d.source,
    // Switching off is enforced for these two; other CLIs manage their own.
    switchable: provider === 'claude' || provider === 'codex',
    configuredOff: d.enabled === false
  }));
}

// Args that start Claude with exactly the servers switched on.
//
/* Claude Code runs Mochi's jobs with --restricted, which loads no MCP servers
   at all (not the user's own, not the claude.ai connectors). So nothing is
   added unless at least one server is on; then only those servers are loaded
   (--strict-mcp-config ignores every other source).
   Returns { args, cleanup }. */
function claudeMcpArgs(
  projectPath: string | null | undefined,
  enabledNames?: Iterable<string> | null,
  /* Servers Mochi itself provides for this run (the Playwright test server), always loaded. */
  builtin?: Record<string, McpServerDef>
): ClaudeMcpArgs {
  const wanted = new Set(enabledNames || []);
  if (!wanted.size && !builtin) return { args: [], cleanup() {} };
  const servers: Record<string, McpServerDef> = { ...builtin };
  for (const [name, d] of Object.entries(claudeMcpDefinitions(projectPath))) {
    if (wanted.has(name)) servers[name] = d.def;
  }
  if (!Object.keys(servers).length) return { args: [], cleanup() {} };
  const file = path.join(
    os.tmpdir(),
    `mochi-mcp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }), { mode: 0o600 });
  return {
    args: ['--mcp-config', file, '--strict-mcp-config'],
    cleanup() {
      try {
        fs.unlinkSync(file);
      } catch {}
    }
  };
}

/* Codex loads every configured server unless told otherwise, so switch off the
   ones that are not enabled. `knownNames` is every server Mochi listed. */
function codexMcpArgs(knownNames?: Iterable<string> | null, enabledNames?: Iterable<string> | null): string[] {
  const on = new Set(enabledNames || []);
  const args: string[] = [];
  for (const name of knownNames || []) {
    if (on.has(name)) continue;
    // Only plain names can be written safely as a TOML key on the command line.
    if (/^[\w-]+$/.test(name)) args.push('-c', `mcp_servers.${name}.enabled=false`);
  }
  return args;
}

// ---------------------------------------------------------------------------
// Skills and custom commands
// ---------------------------------------------------------------------------
/* Antigravity (agy) keeps its skills in three more places: its global config, the skills bundled with the app
   (swarm and others), and the workspace folders it walks up from the current directory. */
const agyBuiltinSkills = (): string => path.join(home, '.gemini', 'antigravity', 'builtin', 'skills');

/* Mochi ships its own reusable engineering skills (.agents/skills). Include them as a fallback so they stay
   available even when the user opens an external project outside Mochi's own repo. */
function mochiBundledSkills(): string | null {
  const candidates = [
    typeof process.resourcesPath === 'string' ? path.join(process.resourcesPath, 'bundled-skills') : '',
    path.resolve(__dirname, '..', '.agents', 'skills'),
    path.resolve(__dirname, '..', '..', '..', '.agents', 'skills')
  ].filter(Boolean);
  for (const dir of candidates) {
    if (isDir(dir)) return dir;
  }
  return null;
}

function skillRoots(projectPath?: string | null, provider?: string): Root[] {
  const roots: Root[] = [];
  if (projectPath) {
    roots.push({ dir: path.join(projectPath, '.claude', 'skills'), source: 'project' });
    roots.push({ dir: path.join(projectPath, '.agents', 'skills'), source: 'project' });
  }
  roots.push({ dir: path.join(home, '.claude', 'skills'), source: 'user' });
  roots.push({ dir: path.join(home, '.agents', 'skills'), source: 'user' });
  roots.push({ dir: path.join(home, '.codex', 'skills'), source: 'user' });
  if (provider === 'agy') {
    roots.push({ dir: path.join(home, '.gemini', 'config', 'skills'), source: 'user' });
    roots.push({ dir: agyBuiltinSkills(), source: 'built-in' });
  }
  const bundled = projectPath ? mochiBundledSkills() : null;
  if (bundled && !roots.some((r) => sameDir(r.dir, bundled))) {
    roots.push({ dir: bundled, source: 'built-in' });
  }
  return roots;
}

function commandRoots(projectPath?: string | null): Root[] {
  const roots: Root[] = [];
  if (projectPath) roots.push({ dir: path.join(projectPath, '.claude', 'commands'), source: 'project' });
  roots.push({ dir: path.join(home, '.claude', 'commands'), source: 'user' });
  roots.push({ dir: path.join(home, '.codex', 'prompts'), source: 'user' });
  return roots;
}

function listSkills(projectPath?: string | null, provider?: string): ToolEntry[] {
  const seen = new Map<string, ToolEntry>();
  for (const { dir, source } of skillRoots(projectPath, provider)) {
    if (!isDir(dir)) continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      warn(`skills folder "${path.basename(dir)}" could not be read`);
    }
    for (const e of entries) {
      if (!e.isDirectory() && !e.isSymbolicLink()) continue;
      const file = path.join(dir, e.name, 'SKILL.md');
      const text = readText(file);
      if (text === null) continue;
      const { meta } = parseFrontmatter(text);
      const name = (meta.name || e.name).trim();
      if (!/^[\w.:-]+$/.test(name)) {
        warn(`skill folder "${e.name}" has an invalid name in its SKILL.md, so it is not listed`);
        continue;
      }
      if (seen.has(name)) continue;
      seen.set(name, {
        name,
        description: clip(meta.description),
        source,
        file,
        userOnly: /^(true|yes|1)$/i.test((meta['disable-model-invocation'] || '').trim())
      });
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function listCommands(projectPath?: string | null): ToolEntry[] {
  const seen = new Map<string, ToolEntry>();
  const visit = (dir: string, prefix: string, source: ToolSource, depth: number): void => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth < 1 && !e.name.startsWith('.')) {
        visit(full, `${e.name}:`, source, depth + 1);
      } else if (e.isFile() && /\.md$/i.test(e.name)) {
        const name = prefix + e.name.replace(/\.md$/i, '');
        if (!/^[\w.:-]+$/.test(name) || seen.has(name)) continue;
        const text = readText(full) || '';
        const { meta, body } = parseFrontmatter(text);
        const firstLine = body.split(/\r?\n/).find((l) => l.trim()) || '';
        seen.set(name, {
          name,
          description: clip(meta.description || firstLine.replace(/^#+\s*/, '')),
          source,
          file: full
        });
      }
    }
  };
  for (const { dir, source } of commandRoots(projectPath)) {
    if (isDir(dir)) visit(dir, '', source, 0);
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function listTools(provider: string, projectPath?: string | null): ToolsListing {
  const strip = ({ file, ...rest }: ToolEntry): Omit<ToolEntry, 'file'> => rest; // never send file paths to the page
  const warnings: string[] = [];
  warningSink = warnings;
  try {
    return {
      mcp: listMcp(provider, projectPath),
      /* Only Claude Code and Codex keep MCP servers where Mochi can read them. */
      mcpSupported: MCP_READABLE_PROVIDERS.includes(provider),
      skills: listSkills(projectPath, provider).map(strip),
      commands: listCommands(projectPath).map(strip),
      warnings
    };
  } finally {
    warningSink = null;
  }
}

/* "/review src/a.ts" -> the command's text with arguments filled in, or the
   skill's instructions followed by the task. Unknown names pass through. */
function expandSlash(text: string, projectPath?: string | null, provider?: string): SlashExpansion {
  const m = String(text || '').match(/^\/([\w.:-]+)(?:\s+([\s\S]*))?$/);
  if (!m) return { text, used: null };
  const [, name, rawArgs] = m;
  const args = (rawArgs || '').trim();

  const command = listCommands(projectPath).find((c) => c.name === name);
  if (command) {
    const { body } = parseFrontmatter(readText(command.file) || '');
    let out = body.slice(0, MAX_BODY).trim();
    if (!out) return { text, used: null };
    if (/\$ARGUMENTS/.test(out)) out = out.replace(/\$ARGUMENTS/g, args);
    else if (args) out += `\n\n${args}`;
    return { text: out, used: { kind: 'command', name } };
  }

  const skill = listSkills(projectPath, provider).find((s) => s.name === name);
  /* agy runs its own skills (including the user-only ones such as /swarm) when the prompt starts with the slash
     command, so the text is passed on unchanged; pasting the skill's text into the prompt would lose its
     bundled files, tools and the user-only flag. */
  if (skill && provider === 'agy') return { text, used: { kind: 'skill', name }, native: true };
  if (skill) {
    const { body } = parseFrontmatter(readText(skill.file) || '');
    const instructions = body.slice(0, MAX_BODY).trim();
    /* Relative paths in the skill (scripts/, references/) are relative to its own folder, which is not the project. */
    const skillDir = path.dirname(skill.file);
    const out =
      `Follow the skill "${name}" below for this task. Its text is guidance from the user's own skill library.\n` +
      `Skill folder: ${skillDir}\nResolve any relative path in the skill (scripts/, references/, assets/) against this folder; do not search the disk for them.\n\n` +
      `--- skill: ${name} ---\n${instructions}\n--- end of skill ---\n\n` +
      `Task: ${args || '(no extra details given; use the skill on the project as described)'}`;
    return { text: out, used: { kind: 'skill', name } };
  }
  return { text, used: null };
}

export { listTools, expandSlash, claudeMcpArgs, codexMcpArgs, parseFrontmatter };
