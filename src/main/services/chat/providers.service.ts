import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execText, resolveBinary, stripAnsi, binCache } from '../../libs/process';
import type { ModelOption, Provider } from '../../types/chat.types';

export function fetchOllamaTags(): Promise<string[]> {
  return new Promise<string[]>((resolve) => {
    const req = http.get('http://127.0.0.1:11434/api/tags', { timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body) as { models?: { name?: string }[] };
          resolve((parsed.models || []).map((m) => m.name).filter((n): n is string => Boolean(n)));
        } catch {
          resolve([]);
        }
      });
    });
    req.on('error', () => resolve([]));
    req.on('timeout', () => {
      req.destroy();
      resolve([]);
    });
  });
}

// ---------------------------------------------------------------------------
// Model discovery. Every provider returns [{ id, label, variants? }].
// ---------------------------------------------------------------------------
const DEFAULT_MODEL: ModelOption = { id: 'default', label: 'Default' };

interface CodexModelEntry {
  slug?: string;
  display_name?: string;
  visibility?: string;
}

function readCodexModels(): ModelOption[] {
  try {
    const file = path.join(os.homedir(), '.codex', 'models_cache.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as { models?: CodexModelEntry[] };
    const list = (json.models || [])
      .filter((m) => m && m.slug && (m.visibility === 'list' || m.visibility === undefined))
      .map((m) => ({ id: m.slug as string, label: m.display_name || (m.slug as string) }));
    return list;
  } catch {
    return [];
  }
}

/* agy exposes the effort as a suffix of the model id (…-low|medium|high|xhigh).
   Group them into one entry per family so Model and Effort stay independent. */
export function groupAgyModels(stdout: string): ModelOption[] {
  const rows = stripAnsi(stdout)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^fetching/i.test(l))
    .map((l) => {
      const [id, ...rest] = l.split(/\t+|\s{2,}/);
      return { id: (id || '').trim(), label: rest.join(' ').trim() };
    })
    .filter((r) => /^[a-z0-9._-]+$/i.test(r.id));

  const families = new Map<string, ModelOption>();
  for (const row of rows) {
    const m = row.id.match(/^(.*)-(low|medium|high|xhigh)$/i);
    if (m) {
      const key = m[1];
      const fam = families.get(key) || {
        id: key,
        label: row.label.replace(/\s*\((low|medium|high|xhigh)\)\s*$/i, '').trim() || key,
        variants: {}
      };
      (fam.variants as Record<string, string>)[m[2].toLowerCase()] = row.id;
      families.set(key, fam);
    } else {
      families.set(row.id, { id: row.id, label: row.label || row.id, variants: null });
    }
  }
  return [...families.values()];
}

export function resolveAgyModelId(modelEntry: ModelOption | null | undefined, effort?: string): string | null {
  if (!modelEntry || !modelEntry.variants) return null;
  const order = [effort ?? '', 'medium', 'high', 'low', 'xhigh'];
  for (const key of order) {
    if (modelEntry.variants[key]) return modelEntry.variants[key];
  }
  return null;
}

const PROVIDER_SPECS = [
  { id: 'claude', name: 'Claude Code', cmd: 'claude' },
  { id: 'codex', name: 'Codex CLI', cmd: 'codex' },
  { id: 'agy', name: 'Antigravity', cmd: 'agy' },
  { id: 'opencode', name: 'OpenCode', cmd: 'opencode' },
  { id: 'ollama', name: 'Ollama', cmd: 'ollama' },
  { id: 'gemini', name: 'Gemini CLI', cmd: 'gemini' }
] as const;

const DEMO_PROVIDER: Provider = {
  id: 'demo',
  name: 'Demo (offline)',
  cmd: 'demo',
  available: true,
  path: 'built-in',
  models: [
    { id: 'slime-mini', label: 'Slime Mini' },
    { id: 'slime-turbo', label: 'Slime Turbo' }
  ]
};

function staticModelsFor(id: string): ModelOption[] {
  if (id === 'claude') {
    return [
      DEFAULT_MODEL,
      { id: 'sonnet', label: 'Sonnet' },
      { id: 'opus', label: 'Opus' },
      { id: 'haiku', label: 'Haiku' }
    ];
  }
  if (id === 'codex') {
    const list = readCodexModels();
    return list.length ? [DEFAULT_MODEL, ...list] : [DEFAULT_MODEL];
  }
  if (id === 'gemini') {
    return [
      DEFAULT_MODEL,
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }
    ];
  }
  return [DEFAULT_MODEL];
}

/* Fast startup detection: checks which CLI binaries exist (via PATH) and reads local caches only.
   Slow model-listing subprocesses (agy models, opencode models, ollama list) are deferred to the
   background detectProviders() pass so the app window becomes interactive immediately. */
export async function detectProvidersFast(cached: Provider[] = []): Promise<Provider[]> {
  const byId = new Map(cached.map((p) => [p.id, p]));
  const results: Provider[] = await Promise.all(
    PROVIDER_SPECS.map(async (spec) => {
      const bin = await resolveBinary(spec.cmd);
      const prev = byId.get(spec.id);
      let models = staticModelsFor(spec.id);
      if (['agy', 'opencode', 'ollama'].includes(spec.id) && prev?.models?.length) {
        models = prev.models;
      }
      return {
        id: spec.id,
        name: spec.name,
        cmd: spec.cmd,
        available: Boolean(bin) || (spec.id === 'ollama' && Boolean(prev?.available && prev.models?.length)),
        path: bin ? bin.path : null,
        models
      };
    })
  );
  results.push(DEMO_PROVIDER);
  return results;
}

let inFlightDetect: Promise<Provider[]> | null = null;

export function waitForInFlightProviders(): Promise<Provider[] | null> {
  return inFlightDetect ?? Promise.resolve(null);
}

export async function detectProviders(): Promise<Provider[]> {
  if (inFlightDetect) return inFlightDetect;
  const run = (async (): Promise<Provider[]> => {
    binCache.clear();

    const results: Provider[] = await Promise.all(
      PROVIDER_SPECS.map(async (spec) => {
        const bin = await resolveBinary(spec.cmd);
        let available = Boolean(bin);
        let models: ModelOption[] = staticModelsFor(spec.id);

        if (spec.id === 'agy' && bin) {
          const grouped = groupAgyModels(await execText(bin, ['models'], 15000));
          models = grouped.length ? [DEFAULT_MODEL, ...grouped] : [DEFAULT_MODEL];
        } else if (spec.id === 'opencode' && bin) {
          const out = stripAnsi(await execText(bin, ['models'], 8000));
          const list = out
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => /^[\w.-]+\/[\w.:#-]+$/.test(l))
            .map((id) => ({ id, label: id }));
          models = list.length ? [DEFAULT_MODEL, ...list] : [DEFAULT_MODEL];
        } else if (spec.id === 'ollama') {
          const tags = await fetchOllamaTags();
          if (tags.length) {
            available = true;
            models = tags.map((id) => ({ id, label: id }));
          } else if (bin) {
            const out = await execText(bin, ['list'], 4000);
            const parsed = out
              .split(/\r?\n/)
              .slice(1)
              .map((l) => l.trim().split(/\s+/)[0])
              .filter(Boolean)
              .map((id) => ({ id, label: id }));
            models = parsed.length ? parsed : [DEFAULT_MODEL];
          }
        }

        return {
          id: spec.id,
          name: spec.name,
          cmd: spec.cmd,
          available,
          path: bin ? bin.path : null,
          models
        };
      })
    );

    results.push(DEMO_PROVIDER);
    return results;
  })();

  inFlightDetect = run;
  try {
    return await run;
  } finally {
    if (inFlightDetect === run) inFlightDetect = null;
  }
}
