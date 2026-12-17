import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { DEFAULT_PREFS } from '../../src/shared/prefs';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('[happy] every preference has a control on the Settings page', () => {
  const page = read('src/renderer/pages/settings.ts');
  for (const key of Object.keys(DEFAULT_PREFS)) {
    assert.match(page, new RegExp(`\\b${key}\\b`), `${key} has no control`);
  }
});

test('[happy] the preferences channels exist on both sides of the bridge', () => {
  const preload = read('src/main/preload/index.ts');
  const ipc = read('src/main/ipc/prefs.ipc.ts');
  for (const channel of ['prefs:get', 'prefs:set']) {
    assert.ok(preload.includes(`'${channel}'`), `${channel} is not called by the preload`);
    assert.ok(ipc.includes(`'${channel}'`), `${channel} has no handler`);
  }
  assert.ok(preload.includes("'prefs:changed'") && read('src/main/services/window/prefs-runtime.ts').length > 0);
  assert.match(read('src/main/ipc/index.ts'), /registerPrefsIpc\(\)/);
});

test('[sec:A05] the page builds Settings from text, never from HTML strings', () => {
  const page = read('src/renderer/pages/settings.ts');
  assert.doesNotMatch(page, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('[sec:A01] nothing but the checked preferences reaches the settings store from the Settings channels', () => {
  const ipc = read('src/main/ipc/prefs.ipc.ts');
  assert.doesNotMatch(ipc, /setSetting|db\./, 'the handlers go through the prefs service only');
  const service = read('src/main/services/prefs.service.ts');
  assert.match(service, /sanitizePrefs\(patch, current\)/);
});

test('[happy] every theme and accent the page offers is styled', () => {
  const css = read('src/renderer/styles.css');
  for (const theme of ['midnight', 'light']) assert.ok(css.includes(`:root[data-theme='${theme}']`), theme);
  for (const accent of ['violet', 'green', 'orange', 'pink'])
    assert.ok(css.includes(`:root[data-accent='${accent}']`), accent);
});
