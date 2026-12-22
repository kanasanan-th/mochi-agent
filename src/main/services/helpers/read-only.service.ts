/* Makes an agy run read-only for real. "--mode plan" alone is not enough: agy edits files in it when the prompt says
   the plan is approved (checked with agy 1.6.1). Deny rules are enforced by agy itself, also inside its own sub-agents.
   They are passed for this run only and never saved. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { isRecord } from '../../validation/ipc-input';

export const READ_ONLY_DENY = ['write_file(*)', 'command(*)', 'unsandboxed(*)', 'mcp(*)', 'execute_url(*)'];

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : [];

const userSettingsFile = (): string => path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');

/* It is not documented whether --settings adds to or replaces the user's own rules, so their deny and ask rules are
   carried over. A settings file that cannot be read stops the run instead of dropping those rules. */
export function agyReadOnlySettings(secretsRoot: string | null, settingsFile: string = userSettingsFile()): string {
  let deny: string[] = [];
  let ask: string[] = [];
  let text: string | null = null;
  try {
    text = fs.readFileSync(settingsFile, 'utf8').replace(/^\uFEFF/, '');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('agy settings.json cannot be read');
  }
  if (text !== null && text.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('agy settings.json is not valid JSON, so its permission rules cannot be kept');
    }
    const rules = isRecord(parsed) && isRecord(parsed.permissions) ? parsed.permissions : {};
    deny = strings(rules.deny);
    ask = strings(rules.ask);
  }
  let secrets: string[] = [];
  try {
    secrets = (secretsRoot ? fs.readdirSync(secretsRoot) : [])
      .filter((n) => /^\.env(\.|$)/i.test(n) && !/\.(example|sample|template)$/i.test(n))
      .map((n) => `read_file(${path.join(secretsRoot ?? '', n).replace(/\\/g, '/')})`);
  } catch {}
  return JSON.stringify({
    permissions: { deny: [...new Set([...READ_ONLY_DENY, ...secrets, ...deny])], ...(ask.length ? { ask } : {}) }
  });
}
