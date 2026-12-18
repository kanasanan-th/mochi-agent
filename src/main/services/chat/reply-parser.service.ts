import { stripAnsi } from '../../libs/process';
import type { OpenAction, SlimePayload } from '../../types/chat.types';

/* Validates an optional "open" UI action from the model: only http(s) URLs for browser or safe relative/file paths. */
export function sanitizeOpenAction(raw: unknown): OpenAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.type === 'browser' && typeof o.url === 'string') {
    const trimmed = o.url.trim();
    if (!trimmed || trimmed.length > 2000) return null;
    try {
      const u = new URL(trimmed);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return { type: 'browser', url: u.toString() };
      }
    } catch {
      return null;
    }
    return null;
  }
  if (o.type === 'file' && typeof o.path === 'string') {
    const p = o.path.trim();
    // eslint-disable-next-line no-control-regex
    if (!p || p.length > 500 || /[\u0000-\u001f\u007f]/.test(p)) return null;
    return { type: 'file', path: p };
  }
  return null;
}

export const VALID_EMOTIONS = new Set(['idle', 'happy', 'excited', 'confused']);
export const VALID_EFFECTS = new Set([
  'sparkles',
  'stars',
  'bubbles',
  'lightning',
  'question',
  'exclaim',
  'runes',
  'none'
]);
// Older stored replies / models may still use the previous vocabulary.
const LEGACY_EFFECTS: Record<string, string> = { hearts: 'sparkles', confetti: 'stars' };

export function normalizeSlimePayload(obj: unknown): SlimePayload {
  const o = (obj && typeof obj === 'object' ? obj : {}) as Record<string, unknown>;
  const reply = typeof o.reply === 'string' && o.reply.trim() ? o.reply.trim() : 'Ready when you are.';
  const rawEmotion = String(o.emotion || 'happy')
    .toLowerCase()
    .trim();
  let rawEffect = String(o.effect || 'sparkles')
    .toLowerCase()
    .trim();
  rawEffect = LEGACY_EFFECTS[rawEffect] || rawEffect;

  const remember = Array.isArray(o.remember)
    ? (o.remember as unknown[])
        .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
        .map((x) => x.trim().slice(0, 240))
        .slice(0, 3)
    : [];

  const open = sanitizeOpenAction(o.open);

  return {
    reply,
    emotion: VALID_EMOTIONS.has(rawEmotion) ? rawEmotion : 'happy',
    effect: VALID_EFFECTS.has(rawEffect) ? rawEffect : 'sparkles',
    remember,
    ...(open ? { open } : {})
  };
}

/* Walks a raw string and extracts balanced top-level JSON object slices (respecting strings and escapes). */
export function extractJsonObjects(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        out.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return out;
}

export function parseSlimeJson(rawOutput: string): SlimePayload {
  const cleaned = stripAnsi(rawOutput).trim();
  if (!cleaned) {
    return { reply: 'No response came back from the CLI. Try again.', emotion: 'confused', effect: 'question' };
  }

  const tryParse = (text: string): SlimePayload | null => {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && 'reply' in parsed) return normalizeSlimePayload(parsed);
    } catch {}
    return null;
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    const fenced = tryParse(fence[1].trim());
    if (fenced) return fenced;
  }

  /* Agents that emit an interim JSON before a tool call and a final JSON after produce multiple
     concatenated objects; parse each balanced object and keep the final valid reply. */
  const objects = extractJsonObjects(cleaned);
  const payloads: SlimePayload[] = [];
  for (const slice of objects) {
    const p = tryParse(slice);
    if (p) payloads.push(p);
  }
  if (payloads.length > 0) {
    const lastPayload = payloads[payloads.length - 1];
    const open = [...payloads].reverse().find((p) => p.open)?.open;
    const remember = Array.from(new Set(payloads.flatMap((p) => p.remember ?? []))).slice(0, 3);
    return {
      ...lastPayload,
      remember,
      ...(open ? { open } : {})
    };
  }

  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first !== -1 && last > first) {
    const embedded = tryParse(cleaned.slice(first, last + 1));
    if (embedded) return embedded;
  }

  return { reply: cleaned, emotion: 'idle', effect: 'none' };
}
