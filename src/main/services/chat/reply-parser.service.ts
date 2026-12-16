import { stripAnsi } from '../../libs/process';
import type { SlimePayload } from '../../types/chat.types';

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

  return {
    reply,
    emotion: VALID_EMOTIONS.has(rawEmotion) ? rawEmotion : 'happy',
    effect: VALID_EFFECTS.has(rawEffect) ? rawEffect : 'sparkles',
    remember
  };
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

  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first !== -1 && last > first) {
    const embedded = tryParse(cleaned.slice(first, last + 1));
    if (embedded) return embedded;
  }

  return { reply: cleaned, emotion: 'idle', effect: 'none' };
}
