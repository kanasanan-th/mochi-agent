/* Pure helpers for formatting model display names and reconciling provider/model
   selections when CLIs are rescanned or switched. Kept DOM-free so they can be
   unit tested with node:test. */

import type { ModelEntry, ProviderEntry, Selection } from '../types/model.types';

const SPECIAL_CASE = new Map<string, string>([
  ['gpt', 'GPT'],
  ['openai', 'OpenAI'],
  ['deepseek', 'DeepSeek'],
  ['ai', 'AI'],
  ['cli', 'CLI'],
  ['llm', 'LLM'],
  ['vl', 'VL'],
  ['moe', 'MoE'],
  ['o1', 'O1'],
  ['o3', 'O3'],
  ['o4', 'O4'],
  ['r1', 'R1']
]);

/* Short numeric version segment: "0" or 1-2 digit number without leading zero
   (avoids merging 4-digit years like "2024" or zero-padded months like "08"). */
const isVersionPart = (tok: string) => /^(?:0|[1-9]\d?)$/.test(tok);

function formatSegment(seg: unknown): string {
  const cleaned = String(seg || '')
    .replace(/:latest$/i, '')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'default') return 'Default';

  /* Split on delimiters, then split glued word+number tokens only when the word
     prefix has 2+ letters (e.g. "qwen2.5" -> "qwen", "2.5") so single-letter
     identifiers like "o3", "r1", "v2", "q4" stay intact. */
  const rawTokens = cleaned.split(/[-_:\s]+/).filter(Boolean);
  const expanded: string[] = [];
  for (const tok of rawTokens) {
    const m = tok.match(/^([a-z]{2,})(\d+(?:\.\d+)?[a-z]?)$/i);
    if (m && m[1] !== undefined && m[2] !== undefined) expanded.push(m[1], m[2]);
    else expanded.push(tok);
  }

  // Merge consecutive short version parts into dot notation: ["4", "6"] -> "4.6"
  const merged: string[] = [];
  for (let i = 0; i < expanded.length; i++) {
    let cur = expanded[i] as string;
    if (isVersionPart(cur)) {
      while (i + 1 < expanded.length && isVersionPart(expanded[i + 1])) {
        cur += `.${expanded[++i]}`;
      }
    }
    merged.push(cur);
  }

  return merged
    .map((w) => {
      const lower = w.toLowerCase();
      const special = SPECIAL_CASE.get(lower);
      if (special !== undefined) return special;
      // Preserve "4o" style suffix (e.g. GPT 4o Mini).
      if (/^\d+o$/i.test(w)) return w.toLowerCase();
      // Parameter counts & context windows: 8b, 14b, 70b, 1.5b, 32k -> 8B, 14B...
      if (/^\d+(?:\.\d+)?[bmk]$/i.test(w)) return w.toUpperCase();
      // Quantization tokens: q4, q8, fp16, bf16
      if (/^(?:q\d+|fp\d+|bf\d+|k|m|s|l)$/i.test(w)) return w.toUpperCase();
      if (/^\d/.test(w)) return w;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function formatModelName(raw: unknown): string {
  const text = String(raw || '').trim();
  if (!text || text.toLowerCase() === 'default') return 'Default';
  if (text.includes('/')) {
    return text
      .split('/')
      .map((s) => formatSegment(s))
      .filter(Boolean)
      .join(' / ');
  }
  return formatSegment(text);
}

/* Formats a model entry from a provider list. Preserves already-human labels
   (mixed case with no slug delimiters), otherwise formats dynamically. */
export function formatModelLabel(provider: ProviderEntry | null | undefined, id: string): string {
  const m = provider?.models?.find((x) => x.id === id);
  const raw = m?.label || id;
  if (m?.label && !/[-_:/]/.test(m.label) && /[A-Z]/.test(m.label)) return m.label;
  return formatModelName(raw);
}

// Ensures the active provider and model remain valid after a CLI rescan or switch.
export function reconcileSelection(providers: unknown, providerId: string, modelId: string): Selection {
  const list: ProviderEntry[] = Array.isArray(providers) ? providers : [];
  let nextProvider = providerId;
  if (!list.some((p) => p.id === nextProvider && p.available)) {
    const firstReal = list.find((p) => p.available && p.id !== 'demo');
    const fallback = firstReal || list.find((p) => p.available) || list[0];
    nextProvider = fallback ? fallback.id : 'demo';
  }
  const active = list.find((p) => p.id === nextProvider);
  const models: ModelEntry[] = active?.models?.length ? active.models : [{ id: 'default', label: 'Default' }];
  const nextModel = models.some((m) => m.id === modelId) ? modelId : (models[0] as ModelEntry).id;
  return {
    provider: nextProvider,
    model: nextModel,
    changed: nextProvider !== providerId || nextModel !== modelId
  };
}
