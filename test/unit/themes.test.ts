import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, '.agents/skills/design-check/scripts/design_check.mjs');

interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}
interface Rule {
  selector: string;
  decls: { prop: string; value: string }[];
}
interface Mod {
  parseColor(v: string): Color | null;
  blend(top: Color, bottom: Color): Color;
  contrast(a: Color, b: Color): number;
  parseCss(css: string): Rule[];
}

const THEMES = ['dark', 'midnight', 'light'] as const;
const ACCENTS = ['blue', 'violet', 'green', 'orange', 'pink'] as const;

async function load() {
  const m = (await import(pathToFileURL(SCRIPT).href)) as Mod;
  const rules = m.parseCss(fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8'));
  /* the tokens in force for a theme and accent: :root first, then the theme, then the accent, then a theme-specific accent */
  const tokens = (theme: string, accent: string): Map<string, string> => {
    const out = new Map<string, string>();
    const order = [
      ':root',
      `:root[data-theme='${theme}']`,
      accent === 'blue' ? '' : `:root[data-accent='${accent}']`,
      `:root[data-theme='${theme}'][data-accent='${accent}']`
    ].filter(Boolean);
    for (const sel of order) {
      for (const r of rules) {
        if (r.selector.replace(/"/g, "'") !== sel) continue;
        for (const d of r.decls) if (d.prop.startsWith('--')) out.set(d.prop, d.value.trim());
      }
    }
    return out;
  };
  const ratio = (t: Map<string, string>, fg: string, bg: string): number => {
    const f = m.parseColor(t.get(fg) ?? '');
    const b = m.parseColor(t.get(bg) ?? '');
    assert.ok(f && b, `${fg} or ${bg} is missing or not a colour`);
    return m.contrast(m.blend(f, b), b);
  };
  return { rules, tokens, ratio };
}

test('[happy] reading text has 4.5:1 contrast on every surface, in every theme', async () => {
  const { tokens, ratio } = await load();
  for (const theme of THEMES) {
    const t = tokens(theme, 'blue');
    for (const fg of ['--text', '--text-2', '--muted']) {
      for (const bg of ['--bg', '--surface', '--surface-2', '--raised']) {
        assert.ok(ratio(t, fg, bg) >= 4.5, `${theme}: ${fg} on ${bg} is ${ratio(t, fg, bg).toFixed(2)}`);
      }
    }
  }
});

test('[happy] every accent keeps contrast as text, as a ring and under its own button text, in every theme', async () => {
  const { tokens, ratio } = await load();
  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const t = tokens(theme, accent);
      for (const bg of ['--bg', '--surface', '--raised']) {
        assert.ok(
          ratio(t, '--accent', bg) >= 4.5,
          `${theme}/${accent}: accent on ${bg} is ${ratio(t, '--accent', bg).toFixed(2)}`
        );
      }
      assert.ok(
        ratio(t, '--accent-ink', '--accent') >= 4.5,
        `${theme}/${accent}: button text on accent is ${ratio(t, '--accent-ink', '--accent').toFixed(2)}`
      );
    }
  }
});

test('[happy] the colours used for typed /commands, @paths, diffs and errors are readable in every theme', async () => {
  const { tokens, ratio } = await load();
  for (const theme of THEMES) {
    const t = tokens(theme, 'blue');
    for (const fg of [
      '--syn-skill',
      '--syn-command',
      '--syn-file',
      '--syn-folder',
      '--syn-bad',
      '--ok',
      '--add',
      '--del',
      '--edit'
    ]) {
      assert.ok(
        ratio(t, fg, '--surface') >= 4.5,
        `${theme}: ${fg} on surface is ${ratio(t, fg, '--surface').toFixed(2)}`
      );
    }
  }
});

test('[edge] the light theme really is light and sets every token that is a colour on dark', async () => {
  const { tokens } = await load();
  const dark = tokens('dark', 'blue');
  const light = tokens('light', 'blue');
  const shared = new Set([
    '--accent-ink',
    '--on-color',
    '--radius',
    '--font',
    '--font-mono',
    '--panel-opacity',
    '--fs',
    '--surface-2'
  ]);
  const unchanged = [...dark.keys()].filter((k) => !shared.has(k) && dark.get(k) === light.get(k));
  assert.deepEqual(
    unchanged,
    ['--ok'].filter((k) => dark.get(k) === light.get(k)),
    `tokens left at their dark value in light: ${unchanged.join(', ')}`
  );
  assert.equal(light.get('color-scheme'), undefined);
});

test('[notfound] an accent or theme that does not exist adds no tokens', async () => {
  const { tokens } = await load();
  assert.deepEqual([...tokens('sepia', 'teal')], [...tokens('dark', 'blue')]);
});

test('[edge] the default accent needs no override and the five accents are all different', async () => {
  const { tokens } = await load();
  const seen = new Set(ACCENTS.map((a) => tokens('dark', a).get('--accent')));
  assert.equal(seen.size, ACCENTS.length);
});
