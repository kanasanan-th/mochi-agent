/* Validation & security guards for Plugin Studio inputs (OWASP A03 / A07 / secret hygiene). */

import type { InstructionRuleDraft, McpServerDraft, PluginBundleDraft, SkillDraft } from '../../shared/types/plugins';

/* agentskills.io name rule: 1-64 lowercase alphanumeric + hyphens, no leading/trailing hyphen, no consecutive "--". */
const SKILL_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const XML_TAG_RE = /<\/?[a-zA-Z][^>]*>/;
const ENV_KEY_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
const COMMAND_RE = /^[A-Za-z0-9._:/\\-]{1,200}$/;
const SECRET_VALUE_RE =
  /(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|AIza[A-Za-z0-9_-]{12,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{12,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/;

export function isValidSkillName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  return SKILL_NAME_RE.test(s) && !s.includes('--');
}

export function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG_RE.test(value.trim());
}

export function containsSecretLikeValue(text: string): boolean {
  return SECRET_VALUE_RE.test(text);
}

export function validateSkillDraft(raw: unknown): { ok: true; draft: SkillDraft } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid skill payload.' };
  }
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!isValidSkillName(name)) {
    return {
      ok: false,
      error:
        'Skill name must be 1–64 lowercase letters, numbers, or single hyphens (no leading, trailing, or consecutive "--").'
    };
  }
  const description = typeof o.description === 'string' ? o.description.trim() : '';
  if (!description || description.length > 1024) {
    return { ok: false, error: 'Description is required (max 1,024 characters per agentskills.io).' };
  }
  if (XML_TAG_RE.test(description)) {
    return { ok: false, error: 'Description must not contain raw XML/HTML tags.' };
  }
  const body = typeof o.body === 'string' ? o.body.trim() : '';
  if (!body || body.length > 60_000) {
    return { ok: false, error: 'Skill instructions body is required (max 60 KB).' };
  }
  if (containsSecretLikeValue(description) || containsSecretLikeValue(body)) {
    return { ok: false, error: 'Blocked: skill content looks like it contains a real API key or secret.' };
  }
  const license = typeof o.license === 'string' && o.license.trim() ? o.license.trim().slice(0, 120) : undefined;
  const compatibility =
    typeof o.compatibility === 'string' && o.compatibility.trim() ? o.compatibility.trim() : undefined;
  if (compatibility && compatibility.length > 500) {
    return { ok: false, error: 'Compatibility field must be at most 500 characters.' };
  }
  const allowedTools =
    typeof o.allowedTools === 'string' && o.allowedTools.trim() ? o.allowedTools.trim().slice(0, 300) : undefined;
  const scope = o.scope === 'user' ? 'user' : 'project';
  return {
    ok: true,
    draft: {
      name,
      description,
      body,
      scope,
      ...(license ? { license } : {}),
      ...(compatibility ? { compatibility } : {}),
      ...(allowedTools ? { allowedTools } : {})
    }
  };
}

export function validateMcpServerDraft(
  raw: unknown
): { ok: true; draft: McpServerDraft } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid MCP server payload.' };
  }
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!SLUG_RE.test(name)) {
    return { ok: false, error: 'MCP server name must be lowercase letters, numbers, or hyphens (1–41 chars).' };
  }
  const transport = o.transport === 'http' ? 'http' : 'stdio';

  const env: Record<string, string> = {};
  if (o.env && typeof o.env === 'object' && !Array.isArray(o.env)) {
    for (const [k, v] of Object.entries(o.env as Record<string, unknown>)) {
      const key = k.trim();
      const val = String(v ?? '').trim();
      if (!key) continue;
      if (!ENV_KEY_RE.test(key)) {
        return { ok: false, error: `Invalid env variable name "${key}". Use UPPER_SNAKE_CASE.` };
      }
      if (containsSecretLikeValue(val)) {
        return {
          ok: false,
          error: `Blocked: "${key}" looks like a real secret. Reference an environment variable like \${${key}} instead.`
        };
      }
      if (val.length > 300) {
        return { ok: false, error: `Env value for "${key}" is too long (max 300 chars).` };
      }
      env[key] = val;
    }
  }

  if (transport === 'http') {
    const rawUrl = typeof o.url === 'string' ? o.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, error: 'Valid http:// or https:// URL is required for HTTP MCP servers.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only http:// and https:// URLs are allowed for MCP servers.' };
    }
    if (containsSecretLikeValue(rawUrl)) {
      return { ok: false, error: 'Blocked: do not embed secrets directly in the MCP URL.' };
    }
    return { ok: true, draft: { name, transport: 'http', url: parsed.toString(), env } };
  }

  const command = typeof o.command === 'string' ? o.command.trim() : '';
  if (!command || !COMMAND_RE.test(command)) {
    return { ok: false, error: 'A valid executable command name is required (no shell metacharacters).' };
  }
  const args = Array.isArray(o.args)
    ? o.args
        .map((a) => String(a ?? '').trim())
        .filter(Boolean)
        .slice(0, 30)
    : [];
  for (const arg of args) {
    if (arg.length > 300 || /[;&|`$<>]/.test(arg)) {
      return { ok: false, error: `Invalid argument "${arg}": shell metacharacters are not allowed.` };
    }
    if (containsSecretLikeValue(arg)) {
      return { ok: false, error: 'Blocked: do not put secrets directly in MCP arguments.' };
    }
  }
  return { ok: true, draft: { name, transport: 'stdio', command, args, env } };
}

export function validateInstructionDraft(
  raw: unknown
): { ok: true; draft: InstructionRuleDraft } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid instruction payload.' };
  }
  const o = raw as Record<string, unknown>;
  const title = typeof o.title === 'string' ? o.title.trim() : '';
  if (!title || title.length > 100) {
    return { ok: false, error: 'Rule title is required (max 100 characters).' };
  }
  const content = typeof o.content === 'string' ? o.content.trim() : '';
  if (!content || content.length > 1200) {
    return { ok: false, error: 'Rule content is required (max 1200 characters).' };
  }
  if (containsSecretLikeValue(title) || containsSecretLikeValue(content)) {
    return { ok: false, error: 'Blocked: instruction rule looks like it contains a real secret.' };
  }
  const scope = o.scope === 'project' ? 'project' : 'global';
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : undefined;
  const enabled = o.enabled !== false;
  return { ok: true, draft: { id, title, content, scope, enabled } };
}

export function validatePluginBundleDraft(
  raw: unknown
): { ok: true; draft: PluginBundleDraft } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid plugin bundle payload.' };
  }
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' ? o.id.trim() : '';
  if (!SLUG_RE.test(id)) {
    return { ok: false, error: 'Bundle ID must be lowercase letters, numbers, or hyphens (1–41 chars).' };
  }
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : id;
  const description = typeof o.description === 'string' ? o.description.trim().slice(0, 300) : '';
  const cleanSlugs = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? Array.from(new Set(arr.map((x) => String(x ?? '').trim()).filter((x) => SLUG_RE.test(x)))).slice(0, 30)
      : [];
  const instructionIds = Array.isArray(o.instructionIds)
    ? Array.from(new Set(o.instructionIds.map((x) => String(x ?? '').trim()).filter(Boolean))).slice(0, 30)
    : [];
  return {
    ok: true,
    draft: {
      id,
      name,
      description,
      enabled: o.enabled !== false,
      skills: cleanSlugs(o.skills),
      mcps: cleanSlugs(o.mcps),
      instructionIds
    }
  };
}
