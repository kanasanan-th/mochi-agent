import path from 'node:path';
import type {
  PwAuthMode,
  PwBrowserChannel,
  PwProfileInput,
  PwRunMode,
  PwRunRequest,
  PwTargetType,
  PwVideoMode
} from '../../shared/types/playwright';

const TARGET_TYPES = new Set<PwTargetType>(['web', 'electron']);
const CHANNELS = new Set<PwBrowserChannel>(['msedge', 'chrome', 'chromium']);
const VIDEO_MODES = new Set<PwVideoMode>(['on', 'retain-on-failure', 'off']);
const RUN_MODES = new Set<PwRunMode>(['headless', 'headed']);
const AUTH_MODES = new Set<PwAuthMode>(['session', 'env', 'none']);

const PROFILE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9-]+(?::\d{1,5})?$/i;
const SAFE_ARTIFACT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export const PW_LIMITS = {
  maxNameLen: 64,
  maxUrlLen: 512,
  maxDomains: 16,
  maxProfiles: 24,
  minTimeoutSec: 10,
  maxTimeoutSec: 300,
  defaultTimeoutSec: 90,
  maxVideoBytes: 40 * 1024 * 1024,
  maxShotBytes: 5 * 1024 * 1024,
  maxShotsPerRun: 10,
  maxLogChars: 16_000
} as const;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isAllowedWebUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > PW_LIMITS.maxUrlLen) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isLocalhostUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function normalizeDomain(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 120) return null;
  if (trimmed.includes('://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.host.toLowerCase();
    } catch {
      return null;
    }
  }
  return DOMAIN_RE.test(trimmed) ? trimmed : null;
}

export function isSafeRelativePath(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (!trimmed || trimmed.length > 260) return false;
  if (trimmed.includes('\0') || trimmed.includes(':')) return false;
  if (path.isAbsolute(trimmed) || trimmed.startsWith('/')) return false;
  const parts = trimmed.split('/');
  if (parts.some((p) => p === '..')) return false;
  return true;
}

export function resolveInsideProject(projectPath: string, relPath: string): string | null {
  if (!projectPath || !isSafeRelativePath(relPath)) return null;
  const root = path.resolve(projectPath);
  const full = path.resolve(root, relPath);
  const rel = path.relative(root, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

export function validateProfileId(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'Profile ID must be a string' };
  const id = raw.trim().toLowerCase();
  if (!PROFILE_ID_RE.test(id)) return { ok: false, error: 'Invalid profile ID format' };
  return { ok: true, value: id };
}

export function validateArtifactId(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'Artifact ID must be a string' };
  const id = raw.trim();
  if (!SAFE_ARTIFACT_ID_RE.test(id)) return { ok: false, error: 'Invalid artifact ID' };
  return { ok: true, value: id };
}

export function validateProfileInput(raw: unknown): ValidationResult<PwProfileInput> {
  if (!isRecord(raw)) return { ok: false, error: 'Invalid profile payload' };

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > PW_LIMITS.maxNameLen) {
    return { ok: false, error: `Profile name must be 1-${PW_LIMITS.maxNameLen} characters` };
  }

  const targetType = raw.targetType as PwTargetType;
  if (!TARGET_TYPES.has(targetType)) {
    return { ok: false, error: 'targetType must be "web" or "electron"' };
  }

  const targetUrl = typeof raw.targetUrl === 'string' ? raw.targetUrl.trim() : '';
  if (targetType === 'web') {
    if (!isAllowedWebUrl(targetUrl)) {
      return { ok: false, error: 'Web targetUrl must be a valid http:// or https:// URL' };
    }
  } else {
    if (!isSafeRelativePath(targetUrl)) {
      return { ok: false, error: 'Electron targetUrl must be a relative path inside the project' };
    }
  }

  let loginUrl = '';
  if (raw.loginUrl !== undefined && raw.loginUrl !== null && String(raw.loginUrl).trim() !== '') {
    const candidate = String(raw.loginUrl).trim();
    if (!isAllowedWebUrl(candidate)) {
      return { ok: false, error: 'loginUrl must be a valid http:// or https:// URL' };
    }
    loginUrl = candidate;
  } else if (targetType === 'web') {
    loginUrl = targetUrl;
  }

  const allowedDomains: string[] = [];
  if (Array.isArray(raw.allowedDomains)) {
    for (const item of raw.allowedDomains.slice(0, PW_LIMITS.maxDomains)) {
      if (typeof item !== 'string') continue;
      const dom = normalizeDomain(item);
      if (dom && !allowedDomains.includes(dom)) allowedDomains.push(dom);
    }
  }
  if (targetType === 'web' && allowedDomains.length === 0) {
    const host = normalizeDomain(targetUrl);
    if (host) allowedDomains.push(host);
  }

  const authMode: PwAuthMode = AUTH_MODES.has(raw.authMode as PwAuthMode) ? (raw.authMode as PwAuthMode) : 'session';
  const browserChannel: PwBrowserChannel = CHANNELS.has(raw.browserChannel as PwBrowserChannel)
    ? (raw.browserChannel as PwBrowserChannel)
    : 'msedge';

  let envFile = '';
  if (raw.envFile !== undefined && raw.envFile !== null && String(raw.envFile).trim() !== '') {
    const candidate = String(raw.envFile).trim();
    if (!isSafeRelativePath(candidate)) {
      return { ok: false, error: 'envFile must be a relative path inside the project' };
    }
    envFile = candidate;
  }

  let id: string | undefined;
  if (raw.id !== undefined && raw.id !== null && String(raw.id).trim() !== '') {
    const idCheck = validateProfileId(raw.id);
    if (!idCheck.ok) return idCheck;
    id = idCheck.value;
  }

  return {
    ok: true,
    value: {
      id,
      name,
      targetType,
      targetUrl,
      loginUrl,
      allowedDomains,
      authMode,
      envFile,
      browserChannel
    }
  };
}

export function validateRunRequest(raw: unknown): ValidationResult<PwRunRequest> {
  if (!isRecord(raw)) return { ok: false, error: 'Invalid run request' };

  const projectPath = typeof raw.projectPath === 'string' ? raw.projectPath.trim() : '';
  if (!projectPath) return { ok: false, error: 'projectPath is required' };

  let profileId: string | null = null;
  if (raw.profileId !== undefined && raw.profileId !== null && String(raw.profileId).trim() !== '') {
    const idCheck = validateProfileId(raw.profileId);
    if (!idCheck.ok) return idCheck;
    profileId = idCheck.value;
  }

  let testFile: string | null = null;
  if (raw.testFile !== undefined && raw.testFile !== null && String(raw.testFile).trim() !== '') {
    const candidate = String(raw.testFile).trim();
    if (!isSafeRelativePath(candidate)) {
      return { ok: false, error: 'testFile must be a relative path inside the project' };
    }
    testFile = candidate.replace(/\\/g, '/');
  }

  const mode: PwRunMode = RUN_MODES.has(raw.mode as PwRunMode) ? (raw.mode as PwRunMode) : 'headless';
  const videoMode: PwVideoMode = VIDEO_MODES.has(raw.videoMode as PwVideoMode) ? (raw.videoMode as PwVideoMode) : 'on';

  const rawTimeout =
    typeof raw.timeoutSec === 'number' && Number.isFinite(raw.timeoutSec)
      ? Math.round(raw.timeoutSec)
      : PW_LIMITS.defaultTimeoutSec;
  const timeoutSec = Math.max(PW_LIMITS.minTimeoutSec, Math.min(PW_LIMITS.maxTimeoutSec, rawTimeout));

  return {
    ok: true,
    value: {
      projectPath,
      profileId,
      testFile,
      useProjectScript: Boolean(raw.useProjectScript),
      mode,
      videoMode,
      timeoutSec
    }
  };
}

/* Strip common credential/token patterns before returning logs to the renderer or AI agent. */
const SECRET_PATTERNS: RegExp[] = [
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
  /(Authorization\s*:\s*)[^\r\n]{6,}/gi,
  /(Cookie\s*:\s*)[^\r\n]{6,}/gi,
  /(Set-Cookie\s*:\s*)[^\r\n]{6,}/gi,
  /((?:api[_-]?key|token|secret|password|passwd|session[_-]?id)\s*[=:]\s*["']?)[^\s"'&;,\r\n]{4,}/gi,
  /\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g
];

export function redactPlaywrightLog(input: string, maxChars: number = PW_LIMITS.maxLogChars): string {
  if (!input) return '';
  let out = input;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (_m, prefix?: string) =>
      typeof prefix === 'string' &&
      prefix.length > 0 &&
      !prefix.startsWith('sk-') &&
      !prefix.startsWith('ghp_') &&
      !prefix.startsWith('eyJ')
        ? `${prefix}[REDACTED]`
        : '[REDACTED]'
    );
  }
  if (out.length > maxChars) {
    out = `${out.slice(0, maxChars)}\n... [truncated]`;
  }
  return out;
}

/* The real image type, from the first bytes, never from a name or content type a test report gave. Only the two
   formats Playwright writes are accepted. */
export function sniffShotType(head: Uint8Array | Buffer | null | undefined): 'png' | 'jpeg' | null {
  if (!head || head.length < 12) return null;
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  return null;
}
