import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, type Prefs } from '../../src/shared/prefs';
import {
  applyAll,
  loadPrefs,
  updatePrefs,
  PREFS_KEY,
  type HotkeyResult,
  type PrefsEffects,
  type PrefsStore
} from '../../src/main/services/prefs.service';

function memoryStore(initial: Record<string, unknown> = {}): PrefsStore & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    get: <T>(key: string, fallback: T): T => (key in data ? (data[key] as T) : fallback),
    set: (key: string, value: unknown) => {
      data[key] = value;
    }
  };
}

function fakeEffects(accept: (accelerator: string) => boolean = () => true) {
  const calls: string[] = [];
  const fx: PrefsEffects = {
    setAlwaysOnTop: (on) => void calls.push(`top:${on}`),
    setSkipTaskbar: (skip) => void calls.push(`skip:${skip}`),
    setOpenAtLogin: (on) => void calls.push(`login:${on}`),
    registerHotkeys: (chat, shot): HotkeyResult => {
      calls.push(`keys:${chat},${shot}`);
      return { chat: accept(chat), shot: accept(shot) };
    },
    refreshTray: () => void calls.push('tray')
  };
  return { fx, calls };
}

test('[happy] a change is applied, stored and the tray is refreshed', () => {
  const store = memoryStore();
  const { fx, calls } = fakeEffects();
  const res = updatePrefs(store, DEFAULT_PREFS, { alwaysOnTop: false, showInTaskbar: true, theme: 'light' }, fx);
  assert.equal(res.error, null);
  assert.equal(res.prefs.theme, 'light');
  assert.deepEqual(calls, ['top:false', 'skip:false', 'tray']);
  assert.equal((store.data[PREFS_KEY] as Prefs).theme, 'light');
  assert.equal(store.data['skip_taskbar'], false, 'the older key stays in step');
});

test('[happy] nothing changed means no effects at all', () => {
  const { fx, calls } = fakeEffects();
  updatePrefs(memoryStore(), DEFAULT_PREFS, { theme: 'dark', accent: 'blue' }, fx);
  assert.deepEqual(calls, []);
});

test('[happy] new shortcuts are registered once', () => {
  const { fx, calls } = fakeEffects();
  const res = updatePrefs(memoryStore(), DEFAULT_PREFS, { hotkeyChat: 'Ctrl+Alt+J' }, fx);
  assert.equal(res.error, null);
  assert.equal(res.prefs.hotkeyChat, 'Ctrl+Alt+J');
  assert.deepEqual(
    calls.filter((c) => c.startsWith('keys')),
    [`keys:Ctrl+Alt+J,${DEFAULT_PREFS.hotkeyShot}`]
  );
});

test('[error] a shortcut another app owns is refused, the old ones come back, the rest of the change still applies', () => {
  const store = memoryStore();
  const { fx, calls } = fakeEffects((a) => a !== 'Ctrl+Alt+J');
  const res = updatePrefs(store, DEFAULT_PREFS, { hotkeyChat: 'Ctrl+Alt+J', theme: 'midnight' }, fx);
  assert.match(res.error ?? '', /Ctrl\+Alt\+J is already used/);
  assert.equal(res.prefs.hotkeyChat, DEFAULT_PREFS.hotkeyChat);
  assert.equal(res.prefs.theme, 'midnight');
  const keyCalls = calls.filter((c) => c.startsWith('keys'));
  assert.equal(keyCalls.length, 2);
  assert.equal(
    keyCalls[1],
    `keys:${DEFAULT_PREFS.hotkeyChat},${DEFAULT_PREFS.hotkeyShot}`,
    'the previous shortcuts are registered again'
  );
});

test('[error] two actions on the same keys are refused without touching the system', () => {
  const { fx, calls } = fakeEffects();
  const res = updatePrefs(memoryStore(), DEFAULT_PREFS, { hotkeyChat: 'Ctrl+Alt+S' }, fx);
  assert.match(res.error ?? '', /same keys/);
  assert.equal(res.prefs.hotkeyChat, DEFAULT_PREFS.hotkeyChat);
  assert.deepEqual(
    calls.filter((c) => c.startsWith('keys')),
    []
  );
});

test('[sec:A05] a shortcut that would swallow plain typing never reaches the system', () => {
  const { fx, calls } = fakeEffects();
  const res = updatePrefs(memoryStore(), DEFAULT_PREFS, { hotkeyChat: 'M', hotkeyShot: 'Shift+A' }, fx);
  assert.equal(res.prefs.hotkeyChat, DEFAULT_PREFS.hotkeyChat);
  assert.equal(res.prefs.hotkeyShot, DEFAULT_PREFS.hotkeyShot);
  assert.deepEqual(calls, []);
});

test('[notfound] with nothing stored the defaults are used; the system decides "start with Windows"', () => {
  const p = loadPrefs(memoryStore(), true);
  assert.deepEqual({ ...p, openAtLogin: false }, DEFAULT_PREFS);
  assert.equal(p.openAtLogin, true);
});

test('[edge] the older taskbar key is honoured until prefs are saved; stored prefs win after', () => {
  assert.equal(loadPrefs(memoryStore({ skip_taskbar: false }), false).showInTaskbar, true);
  assert.equal(loadPrefs(memoryStore({ skip_taskbar: true }), false).showInTaskbar, false);
  assert.equal(
    loadPrefs(memoryStore({ skip_taskbar: true, [PREFS_KEY]: { showInTaskbar: true } }), false).showInTaskbar,
    true
  );
});

test('[error] damaged stored prefs fall back value by value', () => {
  const p = loadPrefs(memoryStore({ [PREFS_KEY]: { theme: 5, accent: 'pink', fontScale: 'big' } }), false);
  assert.equal(p.theme, DEFAULT_PREFS.theme);
  assert.equal(p.accent, 'pink');
  assert.equal(p.fontScale, DEFAULT_PREFS.fontScale);
  assert.deepEqual(loadPrefs(memoryStore({ [PREFS_KEY]: 'garbage' }), false).theme, DEFAULT_PREFS.theme);
});

test('[happy] startup applies top, taskbar and shortcuts', () => {
  const { fx, calls } = fakeEffects();
  applyAll({ ...DEFAULT_PREFS, alwaysOnTop: false, showInTaskbar: true }, fx);
  assert.deepEqual(calls, ['top:false', 'skip:false', `keys:${DEFAULT_PREFS.hotkeyChat},${DEFAULT_PREFS.hotkeyShot}`]);
});

test('[perf] many changes in a row stay fast', () => {
  const store = memoryStore();
  const { fx } = fakeEffects();
  let cur: Prefs = { ...DEFAULT_PREFS };
  const t0 = performance.now();
  for (let i = 0; i < 5000; i++)
    cur = updatePrefs(store, cur, { panelOpacity: 60 + (i % 9) * 5, theme: i % 2 ? 'light' : 'dark' }, fx).prefs;
  assert.ok(performance.now() - t0 < 2000);
});
