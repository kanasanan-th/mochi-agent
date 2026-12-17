import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, '.agents/skills/design-check/scripts/design_check.mjs');

interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}
interface Finding {
  level: 'error' | 'warn' | 'info';
  check: string;
  message: string;
  line?: number;
}
interface Mod {
  parseColor(v: string): Color | null;
  blend(top: Color, bottom: Color): Color;
  contrast(a: Color, b: Color): number;
  parseCss(
    css: string
  ): { selector: string; decls: { prop: string; value: string; line: number }[]; at: string[]; keyframes?: boolean }[];
  analyse(o: { css: string; designText?: string | null }): { findings: Finding[]; tokens: number };
}
const load = (): Promise<Mod> => import(pathToFileURL(SCRIPT).href) as unknown as Promise<Mod>;

const DARK = `
:root { color-scheme: dark; --bg: #15171c; --surface: #1f232b; --text: #e6e9ef; --muted: #9aa3b2; --accent: #7cc4f2; --line: rgba(255,255,255,0.08); }
* { scrollbar-color: #3a404c transparent; }
:focus-visible { outline: 2px solid var(--accent); }
@media (prefers-reduced-motion: reduce) { .x { animation: none; } }
`;

test('[happy] colours of every form are read, and contrast follows the WCAG formula', async () => {
  const m = await load();
  assert.deepEqual(m.parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(m.parseColor('#0f1115'), { r: 15, g: 17, b: 21, a: 1 });
  assert.deepEqual(m.parseColor('rgba(0, 0, 0, 0.5)'), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(m.parseColor('rgb(255 128 0 / 25%)'), { r: 255, g: 128, b: 0, a: 0.25 });
  assert.deepEqual(m.parseColor('hsl(0, 100%, 50%)'), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(m.parseColor('#11223380'), { r: 17, g: 34, b: 51, a: 0.502 });
  const white = m.parseColor('#fff')!;
  const black = m.parseColor('#000')!;
  assert.equal(Math.round(m.contrast(white, black) * 100) / 100, 21);
  assert.equal(Math.round(m.contrast(m.parseColor('#767676')!, white) * 100) / 100, 4.54);
  assert.deepEqual(m.blend({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0, a: 1 }), {
    r: 128,
    g: 128,
    b: 128,
    a: 1
  });
});

test('[edge] the CSS reader handles comments, nesting, strings and keyframes', async () => {
  const m = await load();
  const rules = m.parseCss(`
    /* a { color: red } */
    .a, .b { color: #fff; content: "}{;"; background: url(data:image/svg+xml;utf8,<svg/>) }
    @media (max-width: 100px) { .c { width: 10px } }
    @keyframes k { from { color: #000 } to { color: #111 } }
    .d { margin: 0 }`);
  const names = rules.map((r) => r.selector);
  assert.deepEqual(names, ['.a, .b', '.c', '@keyframes k', '.d']);
  assert.equal(rules[0].decls.find((d) => d.prop === 'content')?.value, '"}{;"');
  assert.deepEqual(rules[1].at, ['@media (max-width: 100px)']);
  assert.equal(rules[2].keyframes, true);
  assert.equal(rules[0].decls[0].line, 3, 'line numbers survive comment removal');
});

test('[happy] a clean dark stylesheet that matches its design document has no errors or warnings', async () => {
  const m = await load();
  const out = m.analyse({
    css: DARK,
    designText: 'Tokens: `--bg`, `--surface`, `--text`, `--muted`, `--accent`, `--line`.'
  });
  assert.deepEqual(
    out.findings.filter((f) => f.level !== 'info'),
    []
  );
  assert.equal(out.tokens, 6);
});

test('[happy] a hard-coded colour equal to a token is a warning that names the token; other colours are info', async () => {
  const m = await load();
  const css = `${DARK}\n.btn { color: #e6e9ef; border-color: #123456; box-shadow: 0 0 4px rgba(0,0,0,0.4); }`;
  const out = m.analyse({ css });
  const tokenHit = out.findings.find((f) => f.check === 'hardcoded-token-color');
  assert.equal(tokenHit?.level, 'warn');
  assert.match(tokenHit?.message ?? '', /var\(--text\)/);
  const loose = out.findings.filter((f) => f.check === 'hardcoded-color' && /#123456/.test(f.message));
  assert.equal(loose.length, 1, '#123456 is reported once; a translucent black shadow is not a theme colour');
  assert.equal(loose[0].level, 'info');
});

test('[happy] tokens are compared with the design document in both directions', async () => {
  const m = await load();
  const out = m.analyse({ css: DARK, designText: 'We use `--bg` and `--ghost`.' });
  assert.equal(out.findings.find((f) => f.check === 'token-not-in-css')?.level, 'error');
  assert.match(out.findings.find((f) => f.check === 'token-not-in-css')?.message ?? '', /--ghost/);
  assert.ok(out.findings.some((f) => f.check === 'token-not-documented' && /--accent/.test(f.message)));
});

test('[error] low-contrast text tokens are reported: below 3:1 an error, below 4.5:1 a warning', async () => {
  const m = await load();
  const css = DARK.replace('--muted: #9aa3b2', '--muted: #5a606c').replace('--accent: #7cc4f2', '--accent: #6e7787');
  const out = m.analyse({ css });
  const muted = out.findings.find((f) => f.check === 'contrast' && /--muted/.test(f.message));
  const accent = out.findings.find((f) => f.check === 'contrast' && /--accent/.test(f.message));
  assert.equal(muted?.level, 'error');
  assert.equal(accent?.level, 'warn');
  assert.ok(!out.findings.some((f) => f.check === 'contrast' && /--text /.test(f.message)));
});

test('[error] a dark theme without color-scheme or scrollbar colours, focus styles and reduced motion is flagged', async () => {
  const m = await load();
  const css = `:root { --bg: #15171c; --surface: #1f232b; --text: #e6e9ef; }\nbutton { outline: none; animation: spin 1s infinite; }\n@keyframes spin { to { opacity: 0 } }`;
  const checks = Object.fromEntries(m.analyse({ css }).findings.map((f) => [f.check, f.level]));
  assert.equal(checks['color-scheme'], 'error');
  assert.equal(checks['scrollbar'], 'warn');
  assert.equal(checks['focus-visible'], 'warn');
  assert.equal(checks['reduced-motion'], 'warn');
  const wrong = m
    .analyse({ css: `:root { color-scheme: light; --bg: #15171c; }` })
    .findings.find((f) => f.check === 'color-scheme');
  assert.equal(wrong?.level, 'error');
});

test('[edge] small click targets are found, but pseudo-element dots and other units are not', async () => {
  const m = await load();
  const css = `${DARK}\n.icon-btn { width: 18px; height: 32px; }\n.chip::before { width: 6px; }\n.pill { width: 2rem; }`;
  const hits = m.analyse({ css }).findings.filter((f) => f.check === 'target-size');
  assert.equal(hits.length, 1);
  assert.match(hits[0].message, /\.icon-btn sets width: 18px/);
});

test('[notfound] [error] the CLI: help, bad options, missing files, exit codes and JSON', () => {
  const run = (args: string[], cwd = ROOT) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
  assert.equal(run(['--help']).status, 0);
  assert.equal(run(['--bogus']).status, 2);
  assert.equal(run(['--format', 'xml']).status, 2);
  assert.equal(run(['--css', 'nope.css']).status, 3);
  assert.equal(run(['--design', 'nope.md']).status, 3);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-dc-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.css'), `:root { --bg: #15171c; --text: #3a3f4a; }`);
    const failing = run(['--css', 'a.css', '--design', 'none', '--root', dir]);
    assert.equal(failing.status, 1, 'an error (low contrast, no color-scheme) fails by default');
    assert.equal(run(['--css', 'a.css', '--design', 'none', '--root', dir, '--fail-on', 'none']).status, 0);
    const json = JSON.parse(
      run(['--css', 'a.css', '--design', 'none', '--root', dir, '--format', 'json', '--fail-on', 'none']).stdout
    ) as { findings: Finding[] };
    assert.ok(json.findings.some((f) => f.check === 'color-scheme'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[happy] this project passes its own design check with no errors', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--fail-on', 'error'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout.slice(0, 800));
});

test('[perf] reading the whole stylesheet takes well under two seconds', () => {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [SCRIPT, '--fail-on', 'none'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.ok(performance.now() - t0 < 2000);
});

test('[happy] icon sizes outside 12/14/16 are reported with their line, sizes in the scale are not', async () => {
  const m = (await import(pathToFileURL(SCRIPT).href)) as {
    iconSizeFindings(s: { name: string; text: string }[]): Finding[];
  };
  const found = m.iconSizeFindings([
    { name: 'a.html', text: '<span data-icon="x" data-size="12"></span>\n<span data-icon="y" data-size="13"></span>' },
    { name: 'b.ts', text: "x = iconSvg('check', 14) + iconSvg('lock', 11) + iconSvg('back')" }
  ]);
  assert.deepEqual(
    found.map((f) => [f.check, (f as Finding & { file: string }).file, f.line]),
    [
      ['icon-size', 'a.html', 2],
      ['icon-size', 'b.ts', 1]
    ]
  );
  assert.deepEqual(m.iconSizeFindings([]), []);
});
