#!/usr/bin/env node
// Checks that a requirements brief (Markdown or the HTML template) is ready: every section is there and the
// acceptance criteria can be checked. Reads the file only; it never edits it.
// Usage: node scripts/check_brief.mjs FILE [--format json] [--fail-on error|none]
//   --help        show this text
//   --format      text (default) or json
//   --fail-on     error (default) exits 1 when a section is missing; none always exits 0
import fs from 'node:fs';

const SECTIONS = [
  ['goal', /\bgoal\b|เป้าหมาย/i],
  ['scope', /\bscope\b|ขอบเขต/i],
  ['non-goals', /non-?goals?|สิ่งที่ไม่ทำ/i],
  ['constraints', /constraints?|ข้อจำกัด/i],
  ['acceptance criteria', /acceptance criteria|เกณฑ์(?:สำเร็จ|การยอมรับ)/i],
  ['risks', /\brisks?\b|ความเสี่ยง/i],
  ['assumptions', /assumptions?|สมมติฐาน/i],
  ['open questions', /open questions?|คำถามที่ยังเหลือ|ยังไม่รู้/i]
];

// Words that describe a solution, not what the user sees: a criterion built on them cannot be checked from outside.
const SOLUTION_WORDS = /\b(?:use|uses|using|implement|implements|library|framework|modal|redux|class|function)\b/i;

export function stripMarkup(text) {
  return String(text)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/?(?:li|p|ul|ol|section|div|main|body|header|footer|br|tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

/* Splits the brief into { heading, body } using Markdown headings, or the headings left after removing HTML tags. */
export function splitSections(raw) {
  const isHtml = /<h[1-6][\s>]/i.test(raw);
  const text = isHtml ? stripMarkup(raw.replace(/<h[1-6][^>]*>/gi, '\n## ').replace(/<\/h[1-6]>/gi, '\n')) : raw;
  const out = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^\s{0,3}#{1,6}\s+(.*\S)\s*$/);
    if (h) {
      current = { heading: h[1], body: '' };
      out.push(current);
    } else if (current) {
      current.body += `${line}\n`;
    }
  }
  return out;
}

const PLACEHOLDER = /^\s*[-*\d.)\s]*\[[^\]]*\]\s*$/;

function hasContent(body) {
  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.some((l) => !PLACEHOLDER.test(l));
}

export function checkBrief(raw) {
  const findings = [];
  const sections = splitSections(raw);
  for (const [name, re] of SECTIONS) {
    const sec = sections.find((s) => re.test(s.heading));
    if (!sec) findings.push({ level: 'error', section: name, message: `missing section: ${name}` });
    else if (!hasContent(sec.body)) {
      findings.push({ level: 'error', section: name, message: `section is empty or still a template: ${name}` });
    }
  }
  const ac = sections.find((s) => SECTIONS[4][1].test(s.heading));
  if (ac && hasContent(ac.body)) {
    const items = ac.body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^(?:[-*]|\d+[.)])\s+/.test(l) || /^\s*given\b/i.test(l));
    if (!items.length)
      findings.push({ level: 'warn', section: 'acceptance criteria', message: 'no list of criteria found' });
    for (const item of items) {
      const gwt = /given/i.test(item) && /when/i.test(item) && /then/i.test(item);
      const checkable =
        /\b(?:pass|fail|shows?|sees?|appears?|returns?|exit code|test|screenshot)\b|เห็น|แสดง|ผ่าน|ไม่ผ่าน/i.test(item);
      if (!gwt && !checkable) {
        findings.push({
          level: 'warn',
          section: 'acceptance criteria',
          message: `not clearly checkable: "${item.slice(0, 80)}"`
        });
      }
      if (SOLUTION_WORDS.test(item) && !gwt) {
        findings.push({
          level: 'warn',
          section: 'acceptance criteria',
          message: `names a solution, not an outcome: "${item.slice(0, 80)}"`
        });
      }
    }
  }
  return findings;
}

function main(argv) {
  const args = argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(
      'Usage: node scripts/check_brief.mjs FILE [--format json] [--fail-on error|none]\n' +
        'Checks that a requirements brief has every section and checkable acceptance criteria.\n'
    );
    return 0;
  }
  const file = args.find(
    (a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--format' && args[args.indexOf(a) - 1] !== '--fail-on'
  );
  if (!file) {
    process.stderr.write('Give the brief file to check. See --help.\n');
    return 2;
  }
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    process.stderr.write(`Cannot read ${file}: ${err.code || err.message}\n`);
    return 2;
  }
  const findings = checkBrief(raw);
  const fmt = args[args.indexOf('--format') + 1] === 'json' ? 'json' : 'text';
  if (fmt === 'json') process.stdout.write(`${JSON.stringify({ file, findings }, null, 2)}\n`);
  else if (!findings.length)
    process.stdout.write('Brief is ready: every section is filled and the criteria look checkable.\n');
  else for (const f of findings) process.stdout.write(`${f.level.toUpperCase()}  ${f.message}\n`);
  const failOn = args[args.indexOf('--fail-on') + 1] === 'none' ? 'none' : 'error';
  return failOn === 'error' && findings.some((f) => f.level === 'error') ? 1 : 0;
}

import { fileURLToPath } from 'node:url';
import path from 'node:path';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main(process.argv));
