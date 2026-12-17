import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PREFS,
  isValidAccelerator,
  resolveTheme,
  sameAccelerator,
  sanitizePrefs,
  type Prefs
} from '../../src/shared/prefs';

test('[happy] good values are kept, the rest stays as it was', () => {
  const p = sanitizePrefs({
    theme: 'light',
    accent: 'violet',
    fontScale: 115,
    reduceMotion: true,
    panelOpacity: 85,
    soundVolume: 40
  });
  assert.equal(p.theme, 'light');
  assert.equal(p.accent, 'violet');
  assert.equal(p.fontScale, 115);
  assert.equal(p.reduceMotion, true);
  assert.equal(p.panelOpacity, 85);
  assert.equal(p.soundVolume, 40);
  assert.equal(p.alwaysOnTop, DEFAULT_PREFS.alwaysOnTop);
});

test('[error] a bad value only loses itself: others in the same patch still apply', () => {
  const p = sanitizePrefs({
    theme: 'neon',
    accent: 'pink',
    fontScale: 77,
    soundVolume: 'loud',
    startHidden: 'yes',
    alwaysOnTop: false
  });
  assert.equal(p.theme, DEFAULT_PREFS.theme);
  assert.equal(p.accent, 'pink');
  assert.equal(p.fontScale, DEFAULT_PREFS.fontScale);
  assert.equal(p.soundVolume, DEFAULT_PREFS.soundVolume);
  assert.equal(p.startHidden, DEFAULT_PREFS.startHidden);
  assert.equal(p.alwaysOnTop, false);
});

test('[edge] numbers are clamped and stepped; non-objects change nothing', () => {
  assert.equal(sanitizePrefs({ panelOpacity: 10 }).panelOpacity, 60);
  assert.equal(sanitizePrefs({ panelOpacity: 999 }).panelOpacity, 100);
  assert.equal(sanitizePrefs({ panelOpacity: 87 }).panelOpacity, 85);
  assert.equal(sanitizePrefs({ soundVolume: -5 }).soundVolume, 0);
  assert.equal(sanitizePrefs({ soundVolume: 140.6 }).soundVolume, 100);
  for (const junk of [null, undefined, 5, 'x', [1, 2], () => 1]) assert.deepEqual(sanitizePrefs(junk), DEFAULT_PREFS);
  assert.equal(sanitizePrefs({ soundVolume: Number.NaN }).soundVolume, DEFAULT_PREFS.soundVolume);
});

test('[edge] a patch merges over the current prefs, not over the defaults', () => {
  const current: Prefs = { ...DEFAULT_PREFS, theme: 'midnight', accent: 'green' };
  const next = sanitizePrefs({ accent: 'orange' }, current);
  assert.equal(next.theme, 'midnight');
  assert.equal(next.accent, 'orange');
});

test('[sec:A05] unknown and prototype keys are dropped, never copied', () => {
  const p = sanitizePrefs(JSON.parse('{"__proto__":{"admin":true},"constructor":"x","evil":1,"theme":"light"}'));
  assert.deepEqual(Object.keys(p).sort(), Object.keys(DEFAULT_PREFS).sort());
  assert.equal(({} as Record<string, unknown>).admin, undefined);
  assert.equal(p.theme, 'light');
});

test('[happy] shortcuts: modifiers plus one key', () => {
  for (const ok of ['CommandOrControl+Alt+M', 'Ctrl+Shift+F12', 'Alt+Space', 'Super+1', 'Control+Alt+Up', 'ctrl+alt+k'])
    assert.equal(isValidAccelerator(ok), true, ok);
});

test('[error] shortcuts that would break typing, or that Electron would reject, are refused', () => {
  const bad = [
    '',
    'M',
    'Shift+M',
    'Alt',
    'Ctrl+',
    'Ctrl+Alt+Mm',
    'Ctrl+Ctrl+M',
    'Ctrl+Alt+Shift+Super+Meta+M',
    'Ctrl+Alt+F25',
    'Ctrl + M',
    'Ctrl+Alt+M; calc',
    'x'.repeat(60),
    5,
    null
  ];
  for (const b of bad) assert.equal(isValidAccelerator(b), false, String(b));
  assert.equal(sanitizePrefs({ hotkeyChat: 'M' }).hotkeyChat, DEFAULT_PREFS.hotkeyChat);
});

test('[edge] the same keys written differently are the same shortcut', () => {
  assert.equal(sameAccelerator('CommandOrControl+Alt+M', 'ctrl+alt+m'), true);
  assert.equal(sameAccelerator('Alt+Ctrl+M', 'Control+Alt+M'), true);
  assert.equal(sameAccelerator('Ctrl+Alt+M', 'Ctrl+Alt+S'), false);
  assert.equal(sameAccelerator('Ctrl+Shift+M', 'Ctrl+Alt+M'), false);
});

test('[happy] auto follows Windows, the others do not', () => {
  assert.equal(resolveTheme('auto', true), 'light');
  assert.equal(resolveTheme('auto', false), 'dark');
  assert.equal(resolveTheme('midnight', true), 'midnight');
  assert.equal(resolveTheme('dark', true), 'dark');
});

test('[perf] checking a patch is cheap', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) sanitizePrefs({ theme: 'light', hotkeyChat: 'Ctrl+Alt+M', fontScale: 115 });
  assert.ok(performance.now() - t0 < 1500);
});

test('[notfound] the stored prefs may be missing entirely', () => {
  assert.deepEqual(sanitizePrefs(undefined), DEFAULT_PREFS);
});
