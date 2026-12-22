/* Persistence and file-system management for Mochi Plugin Studio:
   Skills (.agents/skills/<name>/SKILL.md), Project MCP (.mcp.json),
   Custom Instruction Rules (SQLite settings), AGENTS.md sync, and Plugin Bundles (.mochi/plugins/<id>/plugin.json). */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { SlimeDatabase } from '../repositories/database.repository';
import type {
  InstructionRule,
  McpConfigEntry,
  PluginActionResult,
  PluginBundle,
  PluginStudioState,
  ProjectInstructionFile,
  SkillAuditCheck,
  SkillAuditReport,
  SkillDraft,
  SkillRecord,
  SkillScope
} from '../../shared/types/plugins';
import {
  containsSecretLikeValue,
  isValidSkillName,
  isValidSlug,
  validateInstructionDraft,
  validateMcpServerDraft,
  validatePluginBundleDraft,
  validateSkillDraft
} from '../validation/plugins.validation';

const INSTRUCTIONS_KEY = 'custom_instructions';
const MAX_RULES = 40;
const MAX_AGENTS_MD_BYTES = 120 * 1024;

function isInside(parentDir: string, targetPath: string): boolean {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function normDir(p: string | null | undefined): string {
  if (!p) return '';
  return path.resolve(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function readUtf8(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function parseSkillMarkdown(raw: string): { name: string; description: string; body: string } {
  const m = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { name: '', description: '', body: raw.trim() };
  const lines = m[1].split(/\r?\n/);
  let name = '';
  let description = '';
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^[>|][+-]?$/.test(v)) {
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(' ');
    }
    v = v.replace(/^(['"])(.*)\1$/, '$2');
    if (kv[1] === 'name') name = v;
    else if (kv[1] === 'description') description = v;
  }
  return { name, description, body: m[2].trim() };
}

export function formatSkillMarkdown(
  name: string,
  description: string,
  body: string,
  extras?: { license?: string; compatibility?: string; allowedTools?: string }
): string {
  const cleanDesc = description.replace(/\r?\n/g, ' ').trim();
  const fm = [`name: ${name}`, `description: >-\n  ${cleanDesc}`];
  if (extras?.license) fm.push(`license: ${extras.license}`);
  if (extras?.compatibility) fm.push(`compatibility: ${extras.compatibility.replace(/\r?\n/g, ' ').trim()}`);
  if (extras?.allowedTools) fm.push(`allowed-tools: ${extras.allowedTools}`);
  return `---\n${fm.join('\n')}\n---\n\n${body.trim()}\n`;
}

/* Audits a skill draft (or existing skill directory on disk) against the official agentskills.io specification.
   Always non-blocking: returns a 0-100 score and actionable checks without preventing the user from saving. */
export function auditSkill(
  rawDraft: Partial<SkillDraft>,
  projectPath: string | null,
  userHome: string = os.homedir()
): SkillAuditReport {
  const name = typeof rawDraft.name === 'string' ? rawDraft.name.trim() : '';
  const description = typeof rawDraft.description === 'string' ? rawDraft.description.trim() : '';
  const body = typeof rawDraft.body === 'string' ? rawDraft.body : '';
  const compatibility = typeof rawDraft.compatibility === 'string' ? rawDraft.compatibility.trim() : '';
  const scope: SkillScope = rawDraft.scope === 'user' ? 'user' : 'project';

  const checks: SkillAuditCheck[] = [];
  let score = 100;
  const deduct = (pts: number) => {
    score = Math.max(0, score - pts);
  };

  /* 1. Name rules (agentskills.io: 1-64 chars, lowercase a-z/0-9/hyphen, no leading/trailing/consecutive hyphens) */
  if (isValidSkillName(name)) {
    checks.push({
      id: 'spec.name',
      severity: 'pass',
      title: 'Name format (agentskills.io)',
      detail: `"${name}" conforms to 1–64 lowercase alphanumeric & single-hyphen spec.`
    });
  } else {
    deduct(25);
    checks.push({
      id: 'spec.name',
      severity: 'error',
      title: 'Name format (agentskills.io)',
      detail: 'Must be 1–64 lowercase a–z, 0–9, or single hyphens (no leading, trailing, or "--").'
    });
  }

  /* 2. Description rules (required, <= 1024 chars, no XML tags) */
  const hasXml = /<\/?[a-zA-Z][^>]*>/.test(description);
  if (!description) {
    deduct(25);
    checks.push({
      id: 'spec.description',
      severity: 'error',
      title: 'Description required',
      detail: 'Add a short description so agents can discover when this skill applies.'
    });
  } else if (description.length > 1024 || hasXml) {
    deduct(20);
    checks.push({
      id: 'spec.description',
      severity: 'error',
      title: 'Description constraints',
      detail: hasXml
        ? 'Remove raw XML/HTML tags from description (parser & prompt-injection safety).'
        : `Description is ${description.length} chars (agentskills.io max is 1,024).`
    });
  } else {
    checks.push({
      id: 'spec.description',
      severity: 'pass',
      title: 'Description constraints',
      detail: `${description.length} / 1,024 chars, clean text.`
    });
  }

  /* 3. Advisory discovery clarity (intent + activation context; never forces specific English keywords) */
  if (description && description.length < 30) {
    deduct(10);
    checks.push({
      id: 'spec.discovery',
      severity: 'warn',
      title: 'Discovery clarity (progressive disclosure)',
      detail:
        'Description is very short. Briefly state what the skill does and the situations where an agent should pick it.'
    });
  } else if (description) {
    checks.push({
      id: 'spec.discovery',
      severity: 'pass',
      title: 'Discovery clarity (progressive disclosure)',
      detail: 'Provides enough context for Level-1 startup discovery.'
    });
  }

  /* 4. Frontmatter startup token budget (~100 tokens recommended) */
  const fullMarkdown = formatSkillMarkdown(name || 'skill', description, body, {
    license: rawDraft.license,
    compatibility,
    allowedTools: rawDraft.allowedTools
  });
  const fmChars = name.length + description.length + compatibility.length + (rawDraft.license?.length || 0);
  const estimatedFrontmatterTokens = Math.max(1, Math.ceil(fmChars / 4));
  if (estimatedFrontmatterTokens > 260) {
    deduct(10);
    checks.push({
      id: 'spec.frontmatter-budget',
      severity: 'warn',
      title: 'Startup token budget',
      detail: `Frontmatter is ~${estimatedFrontmatterTokens} tokens (agentskills.io targets ~100 tokens at startup).`
    });
  } else {
    checks.push({
      id: 'spec.frontmatter-budget',
      severity: 'pass',
      title: 'Startup token budget',
      detail: `Lightweight frontmatter (~${estimatedFrontmatterTokens} tokens).`
    });
  }

  /* 5. Progressive disclosure: 500-line body guideline */
  const lineCount = fullMarkdown.split(/\r?\n/).length;
  if (!body.trim()) {
    deduct(20);
    checks.push({
      id: 'spec.body',
      severity: 'error',
      title: 'Instructions body',
      detail: 'SKILL.md body is empty. Add concrete workflow steps or guidelines.'
    });
  } else if (lineCount > 500) {
    deduct(10);
    checks.push({
      id: 'spec.body-lines',
      severity: 'warn',
      title: 'Progressive disclosure (500-line guideline)',
      detail: `SKILL.md is ${lineCount} lines (recommended <= 500). Consider moving deep docs to references/ or helpers to scripts/.`
    });
  } else {
    checks.push({
      id: 'spec.body-lines',
      severity: 'pass',
      title: 'Progressive disclosure (500-line guideline)',
      detail: `${lineCount} / 500 lines — lean context footprint.`
    });
  }

  /* 6. Compatibility field constraint (<= 500 chars) */
  if (compatibility && compatibility.length > 500) {
    deduct(10);
    checks.push({
      id: 'spec.compatibility',
      severity: 'error',
      title: 'Compatibility field',
      detail: `Compatibility is ${compatibility.length} chars (max 500).`
    });
  }

  /* 7. Secret hygiene */
  if (containsSecretLikeValue(description) || containsSecretLikeValue(body)) {
    deduct(30);
    checks.push({
      id: 'sec.secrets',
      severity: 'error',
      title: 'Secret hygiene',
      detail: 'Detected text resembling a real API key or private token. Remove secrets from SKILL.md.'
    });
  } else {
    checks.push({
      id: 'sec.secrets',
      severity: 'pass',
      title: 'Secret hygiene',
      detail: 'No credential or secret patterns detected.'
    });
  }

  /* 8. On-disk directory layout & relative link check (scripts/, references/, assets/) */
  const root = skillRoot(scope, projectPath, userHome);
  const subdirectories: string[] = [];
  if (root && isValidSkillName(name)) {
    const skillDir = path.join(root, name);
    if (fs.existsSync(skillDir)) {
      for (const sub of ['scripts', 'references', 'assets']) {
        if (fs.existsSync(path.join(skillDir, sub))) subdirectories.push(`${sub}/`);
      }
      /* Check relative markdown links inside the skill body (excluding code fences and URLs). */
      const stripped = body.replace(/```[\s\S]*?```/g, '');
      const broken: string[] = [];
      for (const m of stripped.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
        const href = m[1].split('#')[0];
        if (!href || /^(?:https?:|mailto:|#)/i.test(href)) continue;
        const resolved = path.resolve(skillDir, href);
        if (!fs.existsSync(resolved)) broken.push(href);
      }
      if (broken.length) {
        deduct(10);
        checks.push({
          id: 'spec.links',
          severity: 'warn',
          title: 'Bundled resource links',
          detail: `Relative link(s) not found in skill folder: ${broken.slice(0, 3).join(', ')}`
        });
      } else {
        checks.push({
          id: 'spec.structure',
          severity: 'info',
          title: 'Skill directory structure',
          detail: subdirectories.length
            ? `Folder matches name "${name}". Bundled: ${subdirectories.join(', ')}`
            : `Folder matches name "${name}". Optional folders (scripts/, references/, assets/) can be added when needed.`
        });
      }
    }
  }

  const hasError = checks.some((c) => c.severity === 'error');
  const hasWarn = checks.some((c) => c.severity === 'warn');
  const grade = hasError ? 'fail' : hasWarn ? 'warn' : 'pass';
  return { score, grade, lineCount, estimatedFrontmatterTokens, subdirectories, checks };
}

function skillRoot(scope: SkillScope, projectPath: string | null, userHome: string): string | null {
  if (scope === 'user') return path.join(userHome, '.agents', 'skills');
  if (!projectPath) return null;
  return path.join(projectPath, '.agents', 'skills');
}

function scanSkillsInDir(dir: string, scope: SkillScope, sourceLabel: string): SkillRecord[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const list: SkillRecord[] = [];
  for (const e of entries) {
    if (!e.isDirectory() && !e.isSymbolicLink()) continue;
    const filePath = path.join(dir, e.name, 'SKILL.md');
    const raw = readUtf8(filePath);
    if (raw === null) continue;
    const parsed = parseSkillMarkdown(raw);
    const name = parsed.name || e.name;
    let issue: string | null = null;
    if (!isValidSkillName(name)) issue = 'Name must be 1–64 lowercase a–z, 0–9, or single hyphens';
    else if (!parsed.description) issue = 'Missing description';
    else if (parsed.description.length > 1024) issue = 'Description exceeds 1,024 chars';
    list.push({
      name,
      description: parsed.description,
      body: parsed.body,
      scope,
      sourceLabel,
      filePath,
      valid: issue === null,
      validationIssue: issue
    });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function scanAllSkills(projectPath: string | null, userHome: string): SkillRecord[] {
  const dirs: Array<{ dir: string; scope: SkillScope; label: string }> = [];
  if (projectPath) {
    dirs.push({ dir: path.join(projectPath, '.agents', 'skills'), scope: 'project', label: '.agents/skills' });
    dirs.push({ dir: path.join(projectPath, '.claude', 'skills'), scope: 'project', label: '.claude/skills' });
  }
  dirs.push({ dir: path.join(userHome, '.agents', 'skills'), scope: 'user', label: '~/.agents/skills' });
  dirs.push({ dir: path.join(userHome, '.claude', 'skills'), scope: 'user', label: '~/.claude/skills' });
  dirs.push({ dir: path.join(userHome, '.codex', 'skills'), scope: 'user', label: '~/.codex/skills' });
  dirs.push({ dir: path.join(userHome, '.gemini', 'config', 'skills'), scope: 'user', label: '~/.gemini/skills' });

  const seen = new Set<string>();
  const out: SkillRecord[] = [];
  for (const d of dirs) {
    for (const sk of scanSkillsInDir(d.dir, d.scope, d.label)) {
      const key = `${sk.scope}:${sk.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(sk);
    }
  }
  return out;
}

function scanProjectInstructionFiles(projectPath: string | null): ProjectInstructionFile[] {
  if (!projectPath) return [];
  const fixed: Array<{ rel: string; label: string }> = [
    { rel: 'AGENTS.md', label: 'AGENTS.md (Primary)' },
    { rel: 'CLAUDE.md', label: 'CLAUDE.md (Claude Code)' },
    { rel: 'GEMINI.md', label: 'GEMINI.md (Gemini / Agy)' },
    { rel: '.github/copilot-instructions.md', label: 'Copilot Instructions' }
  ];
  const out: ProjectInstructionFile[] = [];
  for (const f of fixed) {
    const full = path.join(projectPath, f.rel);
    const raw = readUtf8(full);
    const exists = raw !== null;
    const pointsToAgents = exists && (f.rel === 'AGENTS.md' || /AGENTS\.md/i.test(raw));
    out.push({
      relativePath: f.rel,
      label: f.label,
      exists,
      pointsToAgents,
      sizeBytes: exists ? Buffer.byteLength(raw, 'utf8') : 0
    });
  }
  const cursorDir = path.join(projectPath, '.cursor', 'rules');
  try {
    for (const e of fs.readdirSync(cursorDir, { withFileTypes: true })) {
      if (!e.isFile() || !/\.(?:mdc|md)$/i.test(e.name)) continue;
      const rel = `.cursor/rules/${e.name}`;
      const raw = readUtf8(path.join(cursorDir, e.name)) || '';
      out.push({
        relativePath: rel,
        label: `Cursor Rule (${e.name})`,
        exists: true,
        pointsToAgents: /AGENTS\.md/i.test(raw),
        sizeBytes: Buffer.byteLength(raw, 'utf8')
      });
    }
  } catch {}
  return out;
}

function readProjectMcpJson(projectPath: string | null): McpConfigEntry[] {
  if (!projectPath) return [];
  const filePath = path.join(projectPath, '.mcp.json');
  const raw = readUtf8(filePath);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const servers = parsed?.mcpServers;
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return [];
    const out: McpConfigEntry[] = [];
    for (const [name, def] of Object.entries(servers as Record<string, unknown>)) {
      if (!def || typeof def !== 'object' || Array.isArray(def)) continue;
      const d = def as Record<string, unknown>;
      const url = typeof d.url === 'string' ? d.url : '';
      const command = typeof d.command === 'string' ? d.command : '';
      const args = Array.isArray(d.args) ? d.args.map((a) => String(a)) : [];
      const env: Record<string, string> = {};
      if (d.env && typeof d.env === 'object' && !Array.isArray(d.env)) {
        for (const [k, v] of Object.entries(d.env as Record<string, unknown>)) {
          env[k] = String(v ?? '');
        }
      }
      out.push({
        name,
        transport: url ? 'http' : 'stdio',
        command,
        args,
        url,
        env,
        source: 'project'
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function readAllInstructionRules(db: SlimeDatabase): InstructionRule[] {
  const raw = db.getSetting<unknown>(INSTRUCTIONS_KEY, []);
  if (!Array.isArray(raw)) return [];
  const out: InstructionRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id.trim() : '';
    const title = typeof o.title === 'string' ? o.title.trim() : '';
    const content = typeof o.content === 'string' ? o.content.trim() : '';
    if (!id || !title || !content) continue;
    out.push({
      id,
      title,
      content,
      scope: o.scope === 'project' ? 'project' : 'global',
      projectPath: typeof o.projectPath === 'string' ? o.projectPath : null,
      enabled: o.enabled !== false,
      createdAt: typeof o.createdAt === 'number' ? o.createdAt : Date.now()
    });
  }
  return out;
}

export function getActiveInstructionsForPrompt(db: SlimeDatabase, projectPath: string | null): InstructionRule[] {
  const target = normDir(projectPath);
  return readAllInstructionRules(db).filter((r) => {
    if (!r.enabled) return false;
    if (r.scope === 'global') return true;
    return Boolean(target) && normDir(r.projectPath) === target;
  });
}

function readProjectBundles(projectPath: string | null): PluginBundle[] {
  if (!projectPath) return [];
  const root = path.join(projectPath, '.mochi', 'plugins');
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: PluginBundle[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || !isValidSlug(e.name)) continue;
    const raw = readUtf8(path.join(root, e.name, 'plugin.json'));
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const checked = validatePluginBundleDraft({ ...parsed, id: e.name });
      if (!checked.ok) continue;
      out.push({
        id: checked.draft.id,
        name: checked.draft.name,
        description: checked.draft.description,
        enabled: checked.draft.enabled !== false,
        skills: checked.draft.skills,
        mcps: checked.draft.mcps,
        instructionIds: checked.draft.instructionIds,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
      });
    } catch {}
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function getPluginStudioState(
  db: SlimeDatabase,
  projectPath: string | null,
  userHome: string = os.homedir()
): PluginStudioState {
  const cleanProject = projectPath && projectPath.trim() ? path.resolve(projectPath.trim()) : null;
  const skills = scanAllSkills(cleanProject, userHome);
  const allRules = readAllInstructionRules(db);
  const targetNorm = normDir(cleanProject);
  const visibleRules = allRules.filter(
    (r) => r.scope === 'global' || (Boolean(targetNorm) && normDir(r.projectPath) === targetNorm)
  );
  const agentsPath = cleanProject ? path.join(cleanProject, 'AGENTS.md') : null;
  const agentsRaw = agentsPath ? readUtf8(agentsPath) : null;

  return {
    projectPath: cleanProject,
    skills,
    mcps: readProjectMcpJson(cleanProject),
    instructions: visibleRules,
    projectInstructionFiles: scanProjectInstructionFiles(cleanProject),
    agentsMd: agentsRaw ?? '',
    agentsMdExists: agentsRaw !== null,
    bundles: readProjectBundles(cleanProject)
  };
}

export function saveSkill(
  rawDraft: unknown,
  projectPath: string | null,
  userHome: string = os.homedir()
): PluginActionResult<{ filePath: string }> {
  const checked = validateSkillDraft(rawDraft);
  if (!checked.ok) return checked;
  const { name, description, body, scope, license, compatibility, allowedTools } = checked.draft;
  const root = skillRoot(scope, projectPath, userHome);
  if (!root) return { ok: false, error: 'Select a project folder before creating a project-scoped skill.' };
  const targetDir = path.join(root, name);
  const targetFile = path.join(targetDir, 'SKILL.md');
  if (!isInside(root, targetFile)) {
    return { ok: false, error: 'Invalid skill path.' };
  }
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(
      targetFile,
      formatSkillMarkdown(name, description, body, { license, compatibility, allowedTools }),
      'utf8'
    );
    return { ok: true, filePath: targetFile };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to write SKILL.md.' };
  }
}

export function deleteSkill(
  name: unknown,
  scope: unknown,
  projectPath: string | null,
  userHome: string = os.homedir()
): PluginActionResult {
  if (!isValidSkillName(name)) return { ok: false, error: 'Invalid skill name.' };
  const cleanScope: SkillScope = scope === 'user' ? 'user' : 'project';
  const root = skillRoot(cleanScope, projectPath, userHome);
  if (!root) return { ok: false, error: 'No project folder selected.' };
  const targetDir = path.join(root, name);
  if (!isInside(root, targetDir)) return { ok: false, error: 'Invalid skill path.' };
  if (!fs.existsSync(targetDir)) return { ok: false, error: 'Skill not found.' };
  try {
    fs.rmSync(targetDir, { recursive: true, force: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to delete skill.' };
  }
}

export function saveMcpServer(rawDraft: unknown, projectPath: string | null): PluginActionResult<{ filePath: string }> {
  if (!projectPath || !projectPath.trim()) {
    return { ok: false, error: 'Select a project folder before saving .mcp.json.' };
  }
  const checked = validateMcpServerDraft(rawDraft);
  if (!checked.ok) return checked;
  const { name, transport, command, args, url, env } = checked.draft;
  const filePath = path.join(path.resolve(projectPath), '.mcp.json');
  let doc: Record<string, unknown> = {};
  const existing = readUtf8(filePath);
  if (existing) {
    try {
      const parsed = JSON.parse(existing);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        doc = parsed as Record<string, unknown>;
      }
    } catch {
      return { ok: false, error: 'Existing .mcp.json is not valid JSON. Fix it before saving.' };
    }
  }
  const servers =
    doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
      ? { ...(doc.mcpServers as Record<string, unknown>) }
      : {};
  const entry: Record<string, unknown> =
    transport === 'http'
      ? /* Claude Code reads an entry with a url but no type as a stdio server and skips it, so the type is required. */
        { type: 'http', url }
      : {
          command,
          ...(args && args.length ? { args } : {}),
          ...(env && Object.keys(env).length ? { env } : {})
        };
  servers[name] = entry;
  doc.mcpServers = servers;
  try {
    fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    return { ok: true, filePath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to write .mcp.json.' };
  }
}

export function deleteMcpServer(name: unknown, projectPath: string | null): PluginActionResult {
  if (!isValidSlug(name)) return { ok: false, error: 'Invalid MCP server name.' };
  if (!projectPath || !projectPath.trim()) return { ok: false, error: 'No project folder selected.' };
  const filePath = path.join(path.resolve(projectPath), '.mcp.json');
  const existing = readUtf8(filePath);
  if (!existing) return { ok: false, error: '.mcp.json not found.' };
  try {
    const doc = JSON.parse(existing) as Record<string, unknown>;
    const servers =
      doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
        ? { ...(doc.mcpServers as Record<string, unknown>) }
        : null;
    if (!servers || !(name in servers)) return { ok: false, error: `MCP server "${name}" not found.` };
    delete servers[name];
    doc.mcpServers = servers;
    fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not update .mcp.json.' };
  }
}

export function saveInstructionRule(
  db: SlimeDatabase,
  rawDraft: unknown,
  projectPath: string | null
): PluginActionResult<{ rule: InstructionRule }> {
  const checked = validateInstructionDraft(rawDraft);
  if (!checked.ok) return checked;
  const { id, title, content, scope, enabled } = checked.draft;
  if (scope === 'project' && (!projectPath || !projectPath.trim())) {
    return { ok: false, error: 'Select a project folder for a project-scoped instruction.' };
  }
  const all = readAllInstructionRules(db);
  const existingIdx = id ? all.findIndex((r) => r.id === id) : -1;
  if (existingIdx === -1 && all.length >= MAX_RULES) {
    return { ok: false, error: `Instruction rule limit reached (${MAX_RULES}). Delete an older rule first.` };
  }
  const rule: InstructionRule = {
    id: existingIdx !== -1 ? all[existingIdx].id : `rule-${crypto.randomBytes(4).toString('hex')}`,
    title,
    content,
    scope,
    projectPath: scope === 'project' && projectPath ? path.resolve(projectPath) : null,
    enabled: enabled !== false,
    createdAt: existingIdx !== -1 ? all[existingIdx].createdAt : Date.now()
  };
  if (existingIdx !== -1) all[existingIdx] = rule;
  else all.unshift(rule);
  db.setSetting(INSTRUCTIONS_KEY, all);
  return { ok: true, rule };
}

export function toggleInstructionRule(db: SlimeDatabase, id: unknown, enabled: boolean): PluginActionResult {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return { ok: false, error: 'Invalid instruction ID.' };
  const all = readAllInstructionRules(db);
  const hit = all.find((r) => r.id === cleanId);
  if (!hit) return { ok: false, error: 'Instruction rule not found.' };
  hit.enabled = Boolean(enabled);
  db.setSetting(INSTRUCTIONS_KEY, all);
  return { ok: true };
}

export function deleteInstructionRule(db: SlimeDatabase, id: unknown): PluginActionResult {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return { ok: false, error: 'Invalid instruction ID.' };
  const all = readAllInstructionRules(db);
  const next = all.filter((r) => r.id !== cleanId);
  if (next.length === all.length) return { ok: false, error: 'Instruction rule not found.' };
  db.setSetting(INSTRUCTIONS_KEY, next);
  return { ok: true };
}

export function saveAgentsMd(content: unknown, projectPath: string | null): PluginActionResult<{ filePath: string }> {
  if (!projectPath || !projectPath.trim()) {
    return { ok: false, error: 'Select a project folder before saving AGENTS.md.' };
  }
  const text = typeof content === 'string' ? content : '';
  if (Buffer.byteLength(text, 'utf8') > MAX_AGENTS_MD_BYTES) {
    return { ok: false, error: 'AGENTS.md is too large (max 120 KB).' };
  }
  if (containsSecretLikeValue(text)) {
    return { ok: false, error: 'Blocked: AGENTS.md looks like it contains a real API key or secret.' };
  }
  const filePath = path.join(path.resolve(projectPath), 'AGENTS.md');
  try {
    fs.writeFileSync(filePath, text, 'utf8');
    return { ok: true, filePath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to write AGENTS.md.' };
  }
}

export function syncCliInstructionPointers(projectPath: string | null): PluginActionResult<{ files: string[] }> {
  if (!projectPath || !projectPath.trim()) {
    return { ok: false, error: 'Select a project folder first.' };
  }
  const root = path.resolve(projectPath);
  const agentsPath = path.join(root, 'AGENTS.md');
  if (!fs.existsSync(agentsPath)) {
    return { ok: false, error: 'Create and save AGENTS.md first before syncing CLI pointers.' };
  }
  const targets: Array<{ name: string; body: string }> = [
    { name: 'CLAUDE.md', body: '# CLAUDE.md\n\n@AGENTS.md\n\nSee `AGENTS.md` for all project rules and workflow.\n' },
    { name: 'GEMINI.md', body: '# GEMINI.md\n\n@AGENTS.md\n\nSee `AGENTS.md` for all project rules and workflow.\n' },
    {
      name: path.join('.github', 'copilot-instructions.md'),
      body: '# Copilot Instructions\n\nSee `AGENTS.md` in the repository root for all project rules and workflow.\n'
    }
  ];
  const written: string[] = [];
  try {
    for (const t of targets) {
      const p = path.join(root, t.name);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, t.body, 'utf8');
      written.push(t.name.replace(/\\/g, '/'));
    }
    return { ok: true, files: written };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to sync pointer files.' };
  }
}

export function savePluginBundle(
  rawDraft: unknown,
  projectPath: string | null
): PluginActionResult<{ bundle: PluginBundle }> {
  if (!projectPath || !projectPath.trim()) {
    return { ok: false, error: 'Select a project folder before saving a plugin bundle.' };
  }
  const checked = validatePluginBundleDraft(rawDraft);
  if (!checked.ok) return checked;
  const root = path.join(path.resolve(projectPath), '.mochi', 'plugins');
  const dir = path.join(root, checked.draft.id);
  const filePath = path.join(dir, 'plugin.json');
  if (!isInside(root, filePath)) return { ok: false, error: 'Invalid bundle path.' };
  const bundle: PluginBundle = {
    id: checked.draft.id,
    name: checked.draft.name,
    description: checked.draft.description,
    enabled: checked.draft.enabled !== false,
    skills: checked.draft.skills,
    mcps: checked.draft.mcps,
    instructionIds: checked.draft.instructionIds,
    updatedAt: Date.now()
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
    return { ok: true, bundle };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to save plugin bundle.' };
  }
}

export function togglePluginBundle(
  db: SlimeDatabase,
  id: unknown,
  enabled: boolean,
  projectPath: string | null
): PluginActionResult<{ bundle: PluginBundle }> {
  if (!isValidSlug(id)) return { ok: false, error: 'Invalid bundle ID.' };
  if (!projectPath || !projectPath.trim()) return { ok: false, error: 'No project folder selected.' };
  const bundles = readProjectBundles(projectPath);
  const hit = bundles.find((b) => b.id === id);
  if (!hit) return { ok: false, error: 'Plugin bundle not found.' };
  const saved = savePluginBundle({ ...hit, enabled: Boolean(enabled) }, projectPath);
  if (!saved.ok) return saved;
  /* Synchronize any bundled instruction rules so toggling the bundle toggles its rules together. */
  if (hit.instructionIds.length) {
    const all = readAllInstructionRules(db);
    let changed = false;
    for (const r of all) {
      if (hit.instructionIds.includes(r.id)) {
        r.enabled = Boolean(enabled);
        changed = true;
      }
    }
    if (changed) db.setSetting(INSTRUCTIONS_KEY, all);
  }
  return saved;
}

export function deletePluginBundle(id: unknown, projectPath: string | null): PluginActionResult {
  if (!isValidSlug(id)) return { ok: false, error: 'Invalid bundle ID.' };
  if (!projectPath || !projectPath.trim()) return { ok: false, error: 'No project folder selected.' };
  const root = path.join(path.resolve(projectPath), '.mochi', 'plugins');
  const dir = path.join(root, id);
  if (!isInside(root, dir)) return { ok: false, error: 'Invalid bundle path.' };
  if (!fs.existsSync(dir)) return { ok: false, error: 'Plugin bundle not found.' };
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to delete plugin bundle.' };
  }
}
