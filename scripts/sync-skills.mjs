#!/usr/bin/env node
// Copies the project's skills from the shared folder (.agents/skills, committed)
// to the folders other agents read, so one source serves many agents.
//   --to claude   -> .claude/skills   (Claude Code)
//   --to gemini   -> .gemini/skills   (Gemini CLI)
//   --to opencode -> .opencode/skills (OpenCode)
//   --to cursor   -> .cursor/skills   (Cursor)
//   (Codex and Mochi already read .agents/skills.)
// Usage: node scripts/sync-skills.mjs [--to claude,gemini,...] [--dry-run] [--check]
//   --check  copies nothing: lists skills that are missing, different or extra in each target and exits 1 on drift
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

/* Every file of a skill folder, relative path -> text with line endings normalised (git may change them). */
function readTree(dir) {
  const files = new Map();
  const walk = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else if (e.isFile())
        files.set(rel, fs.readFileSync(path.join(d, e.name)).toString('latin1').replace(/\r\n/g, '\n'));
    }
  };
  walk(dir, '');
  return files;
}

/* Compares the shared source with each target folder. Returns problems as { target, skill, kind, detail }.
   Skills that exist only in a target are reported as "extra": they are not in the shared source. */
export function checkSkills({ root = process.cwd(), to = ['claude'] } = {}) {
  const src = path.join(root, SOURCE);
  if (!fs.existsSync(src)) throw new Error(`source folder not found: ${src}`);
  const names = (dir) =>
    fs.existsSync(dir)
      ? fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'SKILL.md')))
          .map((e) => e.name)
      : [];
  const sourceNames = names(src);
  const problems = [];
  for (const t of to) {
    if (!TARGETS[t]) throw new Error(`unknown target "${t}". Use: ${Object.keys(TARGETS).join(', ')}`);
    const dir = path.join(root, TARGETS[t]);
    if (!fs.existsSync(dir)) {
      problems.push({ target: t, skill: '*', kind: 'no-folder', detail: `${TARGETS[t]} does not exist` });
      continue;
    }
    const targetNames = names(dir);
    for (const s of sourceNames) {
      if (!targetNames.includes(s)) {
        problems.push({ target: t, skill: s, kind: 'missing', detail: 'not copied yet' });
        continue;
      }
      const a = readTree(path.join(src, s));
      const b = readTree(path.join(dir, s));
      const diff = [...new Set([...a.keys(), ...b.keys()])].filter((f) => a.get(f) !== b.get(f)).sort();
      if (diff.length) problems.push({ target: t, skill: s, kind: 'different', detail: diff.join(', ') });
    }
    for (const s of targetNames) {
      if (!sourceNames.includes(s))
        problems.push({ target: t, skill: s, kind: 'extra', detail: 'not in .agents/skills' });
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    process.stdout.write(
      'Usage: node scripts/sync-skills.mjs [--to claude,gemini,opencode,cursor] [--dry-run] [--check]\n'
    );
    process.exit(0);
  }
  const i = args.indexOf('--to');
  try {
    if (args.includes('--check')) {
      const to = i >= 0 ? args[i + 1].split(',') : ['claude'];
      const problems = checkSkills({ to });
      if (!problems.length) process.stdout.write(`Skills match .agents/skills in: ${to.join(', ')}\n`);
      for (const p of problems)
        process.stdout.write(`${p.kind.toUpperCase().padEnd(9)} ${p.target}/${p.skill}  ${p.detail}\n`);
      process.exit(problems.some((p) => p.kind !== 'extra') ? 1 : 0);
    }
    const list = syncSkills({ to: i >= 0 ? args[i + 1].split(',') : ['claude'], dryRun: args.includes('--dry-run') });
    process.stdout.write(`${list.join('\n')}\n`);
  } catch (e) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(2);
  }
}
