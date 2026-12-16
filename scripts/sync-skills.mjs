#!/usr/bin/env node
// Copies the project's skills from the shared folder (.agents/skills, committed)
// to the folders other agents read, so one source serves many agents.
//   --to claude   -> .claude/skills   (Claude Code)
//   --to gemini   -> .gemini/skills   (Gemini CLI)
//   --to opencode -> .opencode/skills (OpenCode)
//   --to cursor   -> .cursor/skills   (Cursor)
//   (Codex and Mochi already read .agents/skills.)
// Usage: node scripts/sync-skills.mjs [--to claude,gemini,...] [--dry-run]
// Only skills present in the source are copied; other skills in the target are left alone.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGETS = {
  claude: '.claude/skills',
  gemini: '.gemini/skills',
  opencode: '.opencode/skills',
  cursor: '.cursor/skills'
};
const SOURCE = '.agents/skills';

export function syncSkills({ root = process.cwd(), to = ['claude'], dryRun = false } = {}) {
  const src = path.join(root, SOURCE);
  if (!fs.existsSync(src)) throw new Error(`source folder not found: ${src}`);
  const skills = fs
    .readdirSync(src, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(src, e.name, 'SKILL.md')));
  const done = [];
  for (const t of to) {
    if (!TARGETS[t]) throw new Error(`unknown target "${t}". Use: ${Object.keys(TARGETS).join(', ')}`);
    for (const s of skills) {
      const dest = path.join(root, TARGETS[t], s.name);
      done.push(`${SOURCE}/${s.name} -> ${TARGETS[t]}/${s.name}`);
      if (!dryRun) fs.cpSync(path.join(src, s.name), dest, { recursive: true, force: true });
    }
  }
  return done;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    process.stdout.write('Usage: node scripts/sync-skills.mjs [--to claude,gemini,opencode,cursor] [--dry-run]\n');
    process.exit(0);
  }
  const i = args.indexOf('--to');
  try {
    const list = syncSkills({ to: i >= 0 ? args[i + 1].split(',') : ['claude'], dryRun: args.includes('--dry-run') });
    process.stdout.write(`${list.join('\n')}\n`);
  } catch (e) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(2);
  }
}
