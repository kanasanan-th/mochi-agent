#!/usr/bin/env node
// Checks every skill under .agents/skills against the Agent Skills specification
// (https://agentskills.io/specification) and the project's own rules:
//   name   1-64 chars, a-z 0-9 and single hyphens, equals the folder name
//   description  1-1024 chars; compatibility <= 500 chars
//   SKILL.md under 500 lines; relative links point at files that exist
//   every script supports --help and exits 0
// Usage: node scripts/validate-skills.mjs [SKILLS_DIR]    Exit 1 when a problem is found.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseFrontmatter(text) {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const fm = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (kv && !line.startsWith(' ')) {
      key = kv[1];
      fm[key] = kv[2].replace(/^["']|["']$/g, '');
    } else if (key && line.startsWith(' ')) fm[key] = `${fm[key]} ${line.trim()}`.trim();
  }
  return fm;
}

export function validateSkill(dir, { runScripts = true } = {}) {
  const problems = [];
  const folder = path.basename(dir);
  const file = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(file)) return [`${folder}: SKILL.md is missing`];
  const text = fs.readFileSync(file, 'utf8');
  const fm = parseFrontmatter(text);
  if (!fm) return [`${folder}: SKILL.md has no YAML frontmatter`];
  const { name = '', description = '', compatibility = '' } = fm;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64)
    problems.push(`${folder}: name "${name}" must be 1-64 chars of a-z, 0-9 and single hyphens`);
  if (name !== folder) problems.push(`${folder}: name "${name}" must equal the folder name`);
  if (!description.trim()) problems.push(`${folder}: description is empty`);
  if (description.length > 1024) problems.push(`${folder}: description is ${description.length} chars (max 1024)`);
  if (compatibility.length > 500) problems.push(`${folder}: compatibility is ${compatibility.length} chars (max 500)`);
  if (!/\buse when\b/i.test(description))
    problems.push(`${folder}: description should say when to use the skill ("Use when ...")`);
  const lines = text.split('\n').length;
  if (lines > 500) problems.push(`${folder}: SKILL.md has ${lines} lines (max 500); move detail into references/`);
  // Relative links and script paths mentioned in the body must exist.
  const body = text.replace(/^---[\s\S]*?\n---\n/, '');
  for (const m of body.matchAll(/\]\(((?!https?:|#|mailto:)[^)\s]+)\)/g)) {
    const target = m[1].split('#')[0];
    if (target && !fs.existsSync(path.join(dir, target))) problems.push(`${folder}: link target not found: ${target}`);
  }
  for (const m of body.matchAll(/\b(scripts\/[\w.-]+\.(?:mjs|js|py|sh))/g)) {
    if (!fs.existsSync(path.join(dir, m[1]))) problems.push(`${folder}: script not found: ${m[1]}`);
  }
  if (runScripts && fs.existsSync(path.join(dir, 'scripts'))) {
    for (const s of fs.readdirSync(path.join(dir, 'scripts')).filter((f) => f.endsWith('.mjs'))) {
      const r = spawnSync(process.execPath, [path.join(dir, 'scripts', s), '--help'], {
        encoding: 'utf8',
        timeout: 20000
      });
      if (r.status !== 0 || !/usage/i.test(r.stdout || ''))
        problems.push(`${folder}: scripts/${s} --help must print usage and exit 0`);
    }
  }
  return problems;
}

export function validateAll(root, opts) {
  if (!fs.existsSync(root)) return [`skills folder not found: ${root}`];
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(root, e.name));
  return dirs.flatMap((d) => validateSkill(d, opts));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(process.argv[2] || '.agents/skills');
  const problems = validateAll(root);
  if (problems.length) {
    process.stderr.write(`${problems.map((p) => `- ${p}`).join('\n')}\n`);
    process.exit(1);
  }
  process.stdout.write(`All skills in ${root} are valid.\n`);
}
