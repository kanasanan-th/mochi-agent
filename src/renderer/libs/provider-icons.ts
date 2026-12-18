import { snapIconSize } from './icons';

/* Inline 16x16 brand marks for each supported Agent CLI. Keeping them as
   self-contained SVG paths works offline under the app's strict CSP. */
export const PROVIDER_IDS = ['claude', 'codex', 'agy', 'opencode', 'ollama', 'gemini', 'demo'] as const;
export type ProviderIconId = (typeof PROVIDER_IDS)[number];

const FALLBACK_BODY = `<rect x="2.5" y="3" width="11" height="10" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 6.5L7.5 8 5.5 9.5M8.5 9.5h2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;

const PROVIDER_SVGS: Record<ProviderIconId, string> = {
  /* Claude: warm terracotta starburst */
  claude: `<g stroke="#d97757" stroke-width="1.65" stroke-linecap="round"><path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4"/></g><circle cx="8" cy="8" r="1.6" fill="#d97757"/>`,
  /* Codex / OpenAI: hexagonal knot */
  codex: `<g fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.2"/><path d="M8 2.2a2.6 2.6 0 012.5 1.9l2.4 1.4a2.6 2.6 0 010 4.5l-2.4 1.4a2.6 2.6 0 01-5 0L3.1 10a2.6 2.6 0 010-4.5l2.4-1.4A2.6 2.6 0 018 2.2z"/></g>`,
  /* Antigravity: stylized ascending orbital A */
  agy: `<path d="M3.2 12.6C4.7 8.4 6.3 3.4 8 3.4c1.7 0 3.3 5 4.8 9.2" fill="none" stroke="#7cc4f2" stroke-width="1.9" stroke-linecap="round"/><path d="M5.2 9.4c1.8-1 3.8-1 5.6 0" fill="none" stroke="#b69cf5" stroke-width="1.5" stroke-linecap="round"/>`,
  /* OpenCode: layered square code frame */
  opencode: `<rect x="2.5" y="2.5" width="11" height="11" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.2 6L4.5 8l1.7 2M9.8 6l1.7 2-1.7 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  /* Ollama: minimalist llama head silhouette */
  ollama: `<path d="M5.5 2.4c-.6 0-1 .7-1 1.7v2.4C3.7 7.1 3.2 8.2 3.2 9.4c0 2.3 2 4.1 4.8 4.1s4.8-1.8 4.8-4.1c0-1.2-.5-2.3-1.3-2.9V4.1c0-1-.4-1.7-1-1.7-.7 0-1.1.8-1.2 2-.4-.1-.8-.2-1.3-.2s-.9.1-1.3.2c-.1-1.2-.5-2-1.2-2z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><circle cx="6.4" cy="9" r="0.9" fill="currentColor"/><circle cx="9.6" cy="9" r="0.9" fill="currentColor"/>`,
  /* Gemini: 4-point sparkle */
  gemini: `<path d="M8 1.8c.5 3.4 2.8 5.7 6.2 6.2-3.4.5-5.7 2.8-6.2 6.2-.5-3.4-2.8-5.7-6.2-6.2 3.4-.5 5.7-2.8 6.2-6.2z" fill="#6aa6ff"/>`,
  /* Demo offline: Mochi slime silhouette */
  demo: `<path d="M2.5 10.5c0-3.3 2.4-6.3 5.5-6.3s5.5 3 5.5 6.3c0 1.8-1.8 2.8-5.5 2.8s-5.5-1-5.5-2.8z" fill="#7be8c6" fill-opacity="0.28" stroke="#5fc68a" stroke-width="1.4"/><circle cx="6.2" cy="9.6" r="0.85" fill="#5fc68a"/><circle cx="9.8" cy="9.6" r="0.85" fill="#5fc68a"/>`
};

export function providerLogoSvg(providerId: string | null | undefined, size = 14): string {
  const key = typeof providerId === 'string' ? providerId.trim().toLowerCase() : '';
  const body = Object.prototype.hasOwnProperty.call(PROVIDER_SVGS, key)
    ? PROVIDER_SVGS[key as ProviderIconId]
    : FALLBACK_BODY;
  const snapped = snapIconSize(size);
  return `<svg class="provider-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${snapped}" height="${snapped}" aria-hidden="true">${body}</svg>`;
}
