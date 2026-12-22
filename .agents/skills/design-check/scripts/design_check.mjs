#!/usr/bin/env node
// Design check: compares a project's CSS with its design document (design tokens, contrast, focus, motion,
// native controls, small targets). Read-only: it never edits files.
// Usage: node design_check.mjs [--css FILE ...] [--design FILE] [--root DIR] [--format md|json]
//                              [--fail-on error|warn|none]
// Exit codes: 0 ok (nothing at or above --fail-on), 1 findings at or above --fail-on, 2 usage error, 3 file not found.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `Design check: CSS vs the design document.

Usage: node design_check.mjs [options]

Options:
  --root DIR          Project root (default: current directory)
  --css FILE          CSS file to read (repeatable; default: src/renderer/styles.css)
  --design FILE       Design document with a token table (default: DESIGN.md; "none" skips the document checks)
  --format md|json    Report format (default: md)
  --fail-on LEVEL     Exit 1 when a finding of this level or worse exists: error (default), warn, none
  --help              Show this help

Checks: colours that bypass tokens, tokens vs the design document, text and border contrast (WCAG),
:focus-visible, prefers-reduced-motion, dark color-scheme, themed scrollbars, small click targets.
Severity: error = objectively wrong, warn = probably wrong, info = worth a look.
`;

/* ------------------------------------------------------------------ colours */

/* Parses #rgb #rgba #rrggbb #rrggbbaa, rgb()/rgba() and hsl()/hsla() into { r, g, b, a } (0-255, alpha 0-1). */
export function parseColor(input) {
  const s = String(input || '')
    .trim()
    .toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? Math.round((parseInt(h.slice(6, 8), 16) / 255) * 1000) / 1000 : 1
    };
  }
  m = /^(rgba?|hsla?)\(\s*([^)]*)\)$/.exec(s);
  if (!m) return null;
  const parts = m[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  if (!Number.isFinite(alpha)) return null;
  if (m[1].startsWith('rgb')) {
    const ch = parts.slice(0, 3).map((p) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p)));
    if (ch.some((v) => !Number.isFinite(v))) return null;
    return { r: clamp255(ch[0]), g: clamp255(ch[1]), b: clamp255(ch[2]), a: clamp01(alpha) };
  }
  const hue = parseFloat(parts[0]);
  const sat = parseFloat(parts[1]) / 100;
  const lig = parseFloat(parts[2]) / 100;
  if (![hue, sat, lig].every(Number.isFinite)) return null;
  const k = (n) => (n + hue / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: clamp255(f(0) * 255), g: clamp255(f(8) * 255), b: clamp255(f(4) * 255), a: clamp01(alpha) };
}
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/* Draws colour `top` (may be translucent) over an opaque colour `bottom`. */
export function blend(top, bottom) {
  const a = top.a;
  return {
    r: Math.round(top.r * a + bottom.r * (1 - a)),
    g: Math.round(top.g * a + bottom.g * (1 - a)),
    b: Math.round(top.b * a + bottom.b * (1 - a)),
    a: 1
  };
}

/* WCAG 2.x relative luminance and contrast ratio. */
export function luminance({ r, g, b }) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
const key = (c) => `${c.r},${c.g},${c.b},${Math.round(c.a * 1000) / 1000}`;
const hex = (c) =>
  `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}${
    c.a < 1
      ? Math.round(c.a * 255)
          .toString(16)
          .padStart(2, '0')
      : ''
  }`;

/* ---------------------------------------------------------------------- css */

/* A small tolerant CSS reader: returns flat rules { selector, decls: [{ prop, value, line }], at: [at-rule preludes], line }.
   Comments are blanked (keeping offsets so line numbers stay right); @keyframes bodies are skipped. */
export function parseCss(text) {
  const src = String(text).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  /* Offsets of the line breaks once, then a binary search per lookup. */
  const breaks = [];
  for (let i = src.indexOf('\n'); i !== -1; i = src.indexOf('\n', i + 1)) breaks.push(i);
  const lineAt = (i) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (breaks[mid] < i) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
  const rules = [];
  const stack = [];
  let boundary = 0;
  let inString = null;
  let paren = 0;
  const hasKeyframes = () => stack.some((s) => /^@(-\w+-)?keyframes/i.test(s.prelude));
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") inString = ch;
    else if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '{' && paren === 0) {
      stack.push({
        prelude: src.slice(boundary, i).trim(),
        start: i + 1,
        line: lineAt(boundary + (src.slice(boundary, i).length - src.slice(boundary, i).trimStart().length))
      });
      boundary = i + 1;
    } else if (ch === '}' && paren === 0) {
      const top = stack.pop();
      if (top) {
        const body = src.slice(boundary, i);
        const isAt = top.prelude.startsWith('@');
        if (!isAt && !hasKeyframes() && top.prelude) {
          rules.push({
            selector: top.prelude.replace(/\s+/g, ' '),
            decls: readDecls(src, boundary, i, lineAt),
            at: stack.filter((s) => s.prelude.startsWith('@')).map((s) => s.prelude),
            line: top.line
          });
        } else if (isAt && /^@(-\w+-)?keyframes/i.test(top.prelude)) {
          rules.push({ selector: top.prelude, decls: [], at: ['@keyframes'], line: top.line, keyframes: true });
        } else if (isAt && !/\{/.test(body) && top.prelude.startsWith('@font-face')) {
          /* font-face has no colours or tokens we care about */
        }
      }
      boundary = i + 1;
    } else if (ch === ';' && paren === 0 && stack.length === 0) {
      boundary = i + 1; /* @import / @charset */
    }
  }
  return rules;
}

/* Declarations between the start of a rule body and its closing brace (nested blocks were already consumed). */
function readDecls(src, from, to, lineAt) {
  const out = [];
  let i = from;
  let start = from;
  let inString = null;
  let paren = 0;
  const flush = (end) => {
    const raw = src.slice(start, end);
    const m = /^\s*([-\w]+)\s*:\s*([\s\S]*?)\s*$/.exec(raw);
    if (m)
      out.push({
        prop: m[1].toLowerCase(),
        value: m[2].replace(/\s+/g, ' ').replace(/\s*!important$/i, ''),
        line: lineAt(start + raw.search(/\S|$/))
      });
  };
  for (; i < to; i++) {
    const ch = src[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === inString) inString = null;
    } else if (ch === '"' || ch === "'") inString = ch;
    else if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === ';' && paren === 0) {
      flush(i);
      start = i + 1;
    }
  }
  flush(to);
  return out;
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^)]*\)/g;

export function colorsIn(value) {
  const found = [];
  for (const m of String(value).matchAll(COLOR_RE)) {
    const c = parseColor(m[0]);
    if (c) found.push({ text: m[0], color: c });
  }
  return found;
}

/* --------------------------------------------------------------- the checks */

const SURFACES = ['--bg', '--surface', '--surface-2', '--surface-3', '--raised', '--code-bg'];
const TEXT_TOKENS = (name) => /^--(text(-\d)?|muted|faint|accent)$/.test(name);
const BORDER_TOKENS = ['--line', '--line-soft'];
const SHADOW_PROPS = new Set(['box-shadow', 'text-shadow', 'filter', 'drop-shadow', '-webkit-box-shadow']);
const TARGET_SELECTOR = /(^|[\s,>+~.])(button|\.btn|\.icon-btn|\.chip|\.pill|\[role=["']?button["']?\])/;

export function analyse({ css, designText = null, cssName = 'styles.css' }) {
  const findings = [];
  const add = (level, check, message, extra = {}) => findings.push({ level, check, message, file: cssName, ...extra });
  const rules = parseCss(css);

  /* tokens: custom properties on :root / html */
  const tokens = new Map();
  for (const r of rules) {
    if (!/^(:root|html)$/.test(r.selector)) continue;
    for (const d of r.decls)
      if (d.prop.startsWith('--'))
        tokens.set(d.prop, { value: d.value, line: d.line, color: parseWholeColor(d.value) });
  }
  const colorTokens = [...tokens].filter(([, t]) => t.color);
  const byKey = new Map();
  for (const [name, t] of colorTokens) if (!byKey.has(key(t.color))) byKey.set(key(t.color), name);

  /* 1. hard-coded colours outside :root */
  const loose = new Map();
  for (const r of rules) {
    if (/^(:root|html)$/.test(r.selector) || r.keyframes) continue;
    for (const d of r.decls) {
      if (d.prop.startsWith('--')) continue;
      for (const { text, color } of colorsIn(d.value)) {
        const translucentNeutral =
          (color.r === 0 && color.g === 0 && color.b === 0) || (color.r === 255 && color.g === 255 && color.b === 255);
        if (SHADOW_PROPS.has(d.prop) && translucentNeutral && color.a < 1) continue;
        const k = key(color);
        const token = byKey.get(k);
        if (token)
          add('warn', 'hardcoded-token-color', `${text} in "${r.selector}" equals ${token}: use var(${token})`, {
            line: d.line
          });
        else {
          const entry = loose.get(k) || { text, count: 0, examples: [] };
          entry.count++;
          if (entry.examples.length < 3) entry.examples.push(`${r.selector} (line ${d.line})`);
          loose.set(k, entry);
        }
      }
    }
  }
  for (const [, e] of loose)
    add('info', 'hardcoded-color', `${e.text} is used ${e.count}x and matches no token, e.g. ${e.examples.join('; ')}`);

  /* 2. tokens vs the design document */
  if (designText !== null) {
    const documented = new Set([...designText.matchAll(/`(--[a-z][\w-]*)`/g)].map((m) => m[1]));
    for (const name of documented) {
      if (!tokens.has(name))
        add('error', 'token-not-in-css', `${name} is in the design document but not defined in :root`, {
          file: 'DESIGN.md'
        });
    }
    for (const [name, t] of tokens) {
      if (!documented.has(name))
        add('info', 'token-not-documented', `${name} (${t.value}) is defined in :root but not in the design document`, {
          line: t.line
        });
    }
  }

  /* 3. contrast of text and border tokens over the surfaces */
  const surfaces = SURFACES.filter((n) => tokens.get(n)?.color).map((n) => [n, tokens.get(n).color]);
  for (const [name, t] of colorTokens) {
    if (!TEXT_TOKENS(name) || !surfaces.length) continue;
    let worst = { ratio: Infinity, on: '' };
    for (const [sn, sc] of surfaces) {
      const ratio = contrast(blend(t.color, sc), sc);
      if (ratio < worst.ratio) worst = { ratio, on: sn };
    }
    const shown = worst.ratio.toFixed(2);
    if (worst.ratio < 3)
      add(
        'error',
        'contrast',
        `${name} ${hex(t.color)} has only ${shown}:1 on ${worst.on} (text needs 4.5:1, large text 3:1)`,
        { line: t.line }
      );
    else if (worst.ratio < 4.5)
      add(
        'warn',
        'contrast',
        `${name} ${hex(t.color)} has ${shown}:1 on ${worst.on} (text needs 4.5:1; fine only for large or decorative text)`,
        { line: t.line }
      );
  }
  for (const name of BORDER_TOKENS) {
    const t = tokens.get(name);
    if (!t?.color || !surfaces.length) continue;
    const worst = Math.min(...surfaces.map(([, sc]) => contrast(blend(t.color, sc), sc)));
    if (worst < 3)
      add(
        'info',
        'border-contrast',
        `${name} reaches ${worst.toFixed(2)}:1 against the surfaces (3:1 is needed for the only edge of a control; fine for decorative dividers)`,
        { line: t.line }
      );
  }

  /* 4. focus */
  const hasFocusVisible = rules.some((r) => /:focus-visible/.test(r.selector));
  const removesOutline = rules.filter((r) =>
    r.decls.some((d) => d.prop === 'outline' && /^(none|0)$/.test(d.value.trim()))
  );
  if (!hasFocusVisible) {
    add(
      'warn',
      'focus-visible',
      removesOutline.length
        ? 'no :focus-visible rule exists, but outlines are removed: keyboard focus may be invisible'
        : 'no :focus-visible rule found: check that keyboard focus is visible'
    );
  }

  /* 5. motion */
  const animates = rules.some(
    (r) =>
      r.keyframes ||
      r.decls.some((d) => d.prop === 'animation' || d.prop === 'animation-name' || d.prop === 'transition')
  );
  const reduced = rules.some((r) => r.at.some((a) => /prefers-reduced-motion/.test(a)));
  if (animates && !reduced)
    add(
      'warn',
      'reduced-motion',
      'animations or transitions exist but there is no @media (prefers-reduced-motion: reduce) block'
    );

  /* 6. native controls */
  const bg = tokens.get('--bg')?.color;
  const dark = bg ? luminance(bg) < 0.2 : false;
  const colorScheme = rules
    .filter((r) => /^(:root|html)$/.test(r.selector))
    .flatMap((r) => r.decls)
    .find((d) => d.prop === 'color-scheme');
  if (dark && !colorScheme)
    add(
      'error',
      'color-scheme',
      'the theme is dark but :root has no color-scheme: dark; native scrollbars and form controls will be light'
    );
  else if (dark && colorScheme && !/dark/.test(colorScheme.value))
    add('error', 'color-scheme', `color-scheme is "${colorScheme.value}" on a dark theme`, { line: colorScheme.line });
  const globalScrollbar = rules.some(
    (r) => /^(\*|html|:root|body)$/.test(r.selector) && r.decls.some((d) => d.prop === 'scrollbar-color')
  );
  if (dark && !globalScrollbar)
    add(
      'warn',
      'scrollbar',
      'no global scrollbar-color (on *, html, :root or body): some scrollbars will use the default light colours'
    );

  /* 7. small click targets */
  for (const r of rules) {
    if (!TARGET_SELECTOR.test(r.selector) || /::?(before|after)\b/.test(r.selector))
      continue; /* a dot drawn with a pseudo-element is not a click target */
    for (const d of r.decls) {
      if (!/^(width|height|min-width|min-height)$/.test(d.prop)) continue;
      const m = /^(\d+(?:\.\d+)?)px$/.exec(d.value.trim());
      if (m && parseFloat(m[1]) > 0 && parseFloat(m[1]) < 24) {
        add(
          'warn',
          'target-size',
          `${r.selector} sets ${d.prop}: ${d.value}; pointer targets should be at least 24x24 CSS px (WCAG 2.5.8) unless spaced apart`,
          { line: d.line }
        );
      }
    }
  }
  return { findings, tokens: tokens.size, colorTokens: colorTokens.length, rules: rules.length };
}

/* ------------------------------------------------------------------- icon sizes */

export const ICON_SCALE = [12, 14, 16];

/* Icons come in three sizes only. Finds data-size="N" in markup and iconSvg('name', N) in code that use another. */
export function iconSizeFindings(sources, scale = ICON_SCALE) {
  const out = [];
  const patterns = [/data-size=["'](\d+)["']/g, /iconSvg\(\s*['"][\w-]+['"]\s*,\s*(\d+)\s*\)/g];
  for (const { name, text } of sources) {
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        const size = Number(m[1]);
        if (scale.includes(size)) continue;
        const line = text.slice(0, m.index).split('\n').length;
        out.push({
          level: 'warn',
          check: 'icon-size',
          message: `icon size ${size} is not in the scale (${scale.join(', ')}): sizes that differ by a pixel look uneven side by side`,
          file: name,
          line
        });
      }
    }
  }
  return out;
}

function listSources(dir, root) {
  const found = [];
  const walk = (rel) => {
    const abs = path.resolve(root, rel);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const next = path.join(rel, entry.name);
      if (entry.isDirectory()) {
        if (!/^(node_modules|models|sandbox)$/.test(entry.name)) walk(next);
      } else if (/\.(ts|html)$/.test(entry.name) && !/^sandbox\./.test(entry.name)) {
        found.push({ name: next.split(path.sep).join('/'), text: fs.readFileSync(path.resolve(root, next), 'utf8') });
      }
    }
  };
  walk(dir);
  return found;
}

function parseWholeColor(value) {
  const colors = colorsIn(value);
  return colors.length === 1 && colors[0].text.length === value.trim().length ? colors[0].color : null;
}

/* ------------------------------------------------------------------- report */

const ORDER = { error: 0, warn: 1, info: 2 };

export function renderMarkdown(result, files) {
  const by = (lvl) => result.findings.filter((f) => f.level === lvl);
  const lines = [
    `# Design check`,
    '',
    `Read ${files.css.join(', ')}${files.design ? ` and ${files.design}` : ''}: ${result.tokens} tokens (${result.colorTokens} colours), ${result.rules} rules.`,
    ''
  ];
  lines.push(`Findings: ${by('error').length} error, ${by('warn').length} warn, ${by('info').length} info.`, '');
  for (const lvl of ['error', 'warn', 'info']) {
    const list = by(lvl);
    if (!list.length) continue;
    lines.push(`## ${lvl} (${list.length})`, '');
    for (const f of list) lines.push(`- [${f.check}] ${f.message}${f.line ? ` (${f.file}:${f.line})` : ''}`);
    lines.push('');
  }
  if (!result.findings.length)
    lines.push('Nothing to report. Now look at the running UI: this check cannot see layout or spacing.', '');
  return lines.join('\n');
}

/* --------------------------------------------------------------------- cli */

function parseArgs(argv) {
  const o = { root: process.cwd(), css: [], design: 'DESIGN.md', format: 'md', failOn: 'error', help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--root') o.root = path.resolve(val());
    else if (a === '--css') o.css.push(val());
    else if (a === '--design') o.design = val();
    else if (a === '--format') o.format = val();
    else if (a === '--fail-on') o.failOn = val();
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!['md', 'json'].includes(o.format)) throw new Error('--format must be md or json');
  if (!['error', 'warn', 'none'].includes(o.failOn)) throw new Error('--fail-on must be error, warn or none');
  if (!o.css.length) o.css.push('src/renderer/styles.css');
  return o;
}

function main() {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n\n${HELP}`);
    return 2;
  }
  if (o.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const read = (rel) => {
    const file = path.resolve(o.root, rel);
    return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null;
  };
  const cssTexts = [];
  for (const rel of o.css) {
    const text = read(rel);
    if (text === null) {
      process.stderr.write(`CSS file not found: ${rel}\n`);
      return 3;
    }
    cssTexts.push(text);
  }
  let designText = null;
  if (o.design !== 'none') {
    designText = read(o.design);
    if (designText === null) {
      process.stderr.write(`Design document not found: ${o.design} (use --design none to skip)\n`);
      return 3;
    }
  }
  /* several CSS files are read as one stylesheet, in order */
  const result = analyse({ css: cssTexts.join('\n'), designText, cssName: o.css.length === 1 ? o.css[0] : 'css' });
  result.findings.push(...iconSizeFindings(listSources('src/renderer', o.root)));
  result.findings.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const files = { css: o.css, design: designText === null ? null : o.design };
  process.stdout.write(
    o.format === 'json' ? JSON.stringify({ ...result, files }, null, 2) + '\n' : renderMarkdown(result, files) + '\n'
  );
  const worst = result.findings.length ? ORDER[result.findings[0].level] : 9;
  const limit = o.failOn === 'error' ? 0 : o.failOn === 'warn' ? 1 : -1;
  return worst <= limit ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exitCode = main();
