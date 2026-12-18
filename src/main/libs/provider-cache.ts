import type { ModelOption, Provider } from '../types/chat.types';

/* The providers found by the last detection, shared by the IPC handlers that need them. */
let lastProviders: Provider[] = [];

export const getLastProviders = (): Provider[] => lastProviders;

export const setLastProviders = (providers: Provider[]): void => {
  lastProviders = providers;
};

/* Validates cached provider entries loaded from SQLite (allow-list fields, bounded sizes)
   so corrupt or tampered settings can never break startup or model resolution. */
export function sanitizeCachedProviders(raw: unknown): Provider[] {
  if (!Array.isArray(raw)) return [];
  const out: Provider[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.slice(0, 40) : '';
    const name = typeof r.name === 'string' ? r.name.slice(0, 80) : '';
    const cmd = typeof r.cmd === 'string' ? r.cmd.slice(0, 40) : '';
    if (!id || !name || !cmd) continue;
    const models: ModelOption[] = [];
    if (Array.isArray(r.models)) {
      for (const m of r.models.slice(0, 120)) {
        if (!m || typeof m !== 'object') continue;
        const mr = m as Record<string, unknown>;
        const mid = typeof mr.id === 'string' ? mr.id.slice(0, 120) : '';
        const mlabel = typeof mr.label === 'string' ? mr.label.slice(0, 120) : mid;
        if (!mid) continue;
        let variants: Record<string, string> | null | undefined;
        if (mr.variants && typeof mr.variants === 'object' && !Array.isArray(mr.variants)) {
          const vmap: Record<string, string> = {};
          for (const [vk, vv] of Object.entries(mr.variants as Record<string, unknown>).slice(0, 10)) {
            if (typeof vv === 'string' && vv.length <= 120) vmap[vk.slice(0, 20)] = vv;
          }
          variants = Object.keys(vmap).length ? vmap : null;
        }
        models.push(variants !== undefined ? { id: mid, label: mlabel, variants } : { id: mid, label: mlabel });
      }
    }
    out.push({
      id,
      name,
      cmd,
      available: Boolean(r.available),
      path: typeof r.path === 'string' ? r.path.slice(0, 260) : null,
      models
    });
  }
  return out;
}
