import { state } from '../store/state';
import { els } from '../store/elements';
import { api } from '../libs/api';
import { soundEngine } from '../libs/sound';
import { showNotice } from '../components/notice';
import { acceleratorFromEvent, showAccelerator } from '../logic/hotkey-capture';
import {
  ACCENTS,
  DEFAULT_PREFS,
  FONT_SCALES,
  PANEL_OPACITY,
  THEMES,
  resolveTheme,
  type Accent,
  type Prefs,
  type Theme
} from '../../shared/prefs';

/* Settings: appearance, startup, sound and shortcuts. The page only asks; the main process checks every value and
   applies what it can, then answers with the preferences as they now are. Everything on screen is built from text
   nodes and attributes, never from markup strings. */

let prefs: Prefs = { ...DEFAULT_PREFS };
let recording: 'hotkeyChat' | 'hotkeyShot' | null = null;
let busy = false;

const THEME_LABEL: Record<Theme, string> = { dark: 'Dark', light: 'Light', midnight: 'Midnight', auto: 'Auto' };
const ACCENT_LABEL: Record<Accent, string> = {
  blue: 'Blue',
  violet: 'Violet',
  green: 'Green',
  orange: 'Orange',
  pink: 'Pink'
};
const ACCENT_SWATCH: Record<Accent, string> = {
  blue: '#7cc4f2',
  violet: '#b69cf5',
  green: '#6fd39a',
  orange: '#f0b36a',
  pink: '#f29bc4'
};

const lightQuery = (): MediaQueryList | null =>
  typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

/* Puts the preferences on the page: theme, accent, text size, chat opacity, motion and volume. */
export function applyPrefsToDom(p: Prefs): void {
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(p.theme, lightQuery()?.matches ?? false);
  root.dataset.accent = p.accent;
  root.style.setProperty('--fs', String(p.fontScale / 100));
  root.style.setProperty('--panel-opacity', String(p.panelOpacity / 100));
  root.classList.toggle('reduce-motion', p.reduceMotion);
  soundEngine.setVolume(p.soundVolume);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

async function save(patch: Partial<Prefs>): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const res = await api.setPrefs(patch);
    prefs = res.prefs;
    applyPrefsToDom(prefs);
    if (res.error) showNotice(res.error);
  } catch {
    showNotice('Could not save that setting');
  } finally {
    busy = false;
    render();
  }
}

function group(title: string, note?: string): HTMLElement {
  const g = el('section', 'st-group');
  g.append(el('h3', 'st-title', title));
  if (note) g.append(el('p', 'st-note', note));
  return g;
}

function row(label: string, hint: string, control: HTMLElement): HTMLElement {
  const r = el('div', 'st-row');
  const text = el('div', 'st-text');
  text.append(el('div', 'st-label', label));
  if (hint) text.append(el('div', 'st-hint', hint));
  r.append(text, control);
  return r;
}

function segmented<T extends string | number>(
  label: string,
  options: readonly { value: T; text: string }[],
  value: T,
  onPick: (v: T) => void
): HTMLElement {
  const box = el('div', 'st-seg');
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  for (const o of options) {
    const b = el('button', 'st-seg-btn', o.text);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(o.value === value));
    b.addEventListener('click', () => onPick(o.value));
    box.append(b);
  }
  return box;
}

function toggle(label: string, on: boolean, onToggle: (v: boolean) => void): HTMLElement {
  const sw = el('button', 'sw');
  sw.type = 'button';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-label', label);
  sw.setAttribute('aria-checked', String(on));
  sw.addEventListener('click', () => onToggle(!on));
  return sw;
}

function slider(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  onCommit: (v: number) => void,
  show: (v: number) => string
): HTMLElement {
  const box = el('div', 'st-range');
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.setAttribute('aria-label', label);
  const out = el('span', 'st-range-v', show(value));
  /* while dragging: show the effect at once on the page; save when let go */
  input.addEventListener('input', () => {
    out.textContent = show(Number(input.value));
    applyPrefsToDom({
      ...prefs,
      ...(label === 'Chat opacity' ? { panelOpacity: Number(input.value) } : { soundVolume: Number(input.value) })
    });
  });
  input.addEventListener('change', () => onCommit(Number(input.value)));
  box.append(input, out);
  return box;
}

function hotkeyButton(key: 'hotkeyChat' | 'hotkeyShot'): HTMLElement {
  const box = el('div', 'st-keys');
  const isRecording = recording === key;
  const b = el(
    'button',
    `st-key${isRecording ? ' recording' : ''}`,
    isRecording ? 'Press the keys…  (Esc to cancel)' : showAccelerator(prefs[key])
  );
  b.type = 'button';
  b.setAttribute(
    'aria-label',
    `${key === 'hotkeyChat' ? 'Show or hide Mochi' : 'Screenshot'} shortcut: ${showAccelerator(prefs[key])}. Press to change.`
  );
  b.addEventListener('click', () => {
    recording = isRecording ? null : key;
    render();
    if (recording) b.focus();
  });
  b.addEventListener('keydown', (e) => {
    if (recording !== key) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      recording = null;
      render();
      return;
    }
    const accelerator = acceleratorFromEvent(e);
    if (!accelerator) return; /* a modifier on its own, or keys that cannot be a shortcut: keep listening */
    recording = null;
    void save({ [key]: accelerator });
  });
  b.addEventListener('blur', () => {
    if (recording === key) {
      recording = null;
      render();
    }
  });
  box.append(b);
  if (prefs[key] !== DEFAULT_PREFS[key]) {
    const reset = el('button', 'st-reset', 'Reset');
    reset.type = 'button';
    reset.addEventListener('click', () => void save({ [key]: DEFAULT_PREFS[key] }));
    box.append(reset);
  }
  return box;
}

export function render(): void {
  const root = els.settingsRoot;
  const scrollTop = root.scrollTop;
  root.replaceChildren();

  const look = group('Appearance');
  look.append(
    row(
      'Theme',
      'Auto follows Windows',
      segmented(
        'Theme',
        THEMES.map((t) => ({ value: t, text: THEME_LABEL[t] })),
        prefs.theme,
        (v) => void save({ theme: v })
      )
    ),
    row('Accent colour', '', accentPicker()),
    row(
      'Chat text size',
      'Messages and the box you type in',
      segmented(
        'Chat text size',
        FONT_SCALES.map((n) => ({ value: n, text: `${n}%` })),
        prefs.fontScale,
        (v) => void save({ fontScale: v })
      )
    ),
    row(
      'Chat opacity',
      'How solid the chat window is',
      slider(
        'Chat opacity',
        prefs.panelOpacity,
        PANEL_OPACITY.min,
        PANEL_OPACITY.max,
        PANEL_OPACITY.step,
        (v) => void save({ panelOpacity: v }),
        (v) => `${v}%`
      )
    ),
    row(
      'Reduce motion',
      'Fewer animations in the chat',
      toggle('Reduce motion', prefs.reduceMotion, (v) => void save({ reduceMotion: v }))
    )
  );

  const start = group(
    'Startup and window',
    'With the taskbar icon off, bring Mochi back from the tray icon or the shortcut below.'
  );
  start.append(
    row(
      'Show in taskbar',
      'Off keeps Mochi in the background, in the tray',
      toggle('Show in taskbar', prefs.showInTaskbar, (v) => void save({ showInTaskbar: v }))
    ),
    row(
      'Start with Windows',
      '',
      toggle('Start with Windows', prefs.openAtLogin, (v) => void save({ openAtLogin: v }))
    ),
    row(
      'Start hidden',
      'Open in the tray without showing the slime',
      toggle('Start hidden', prefs.startHidden, (v) => void save({ startHidden: v }))
    ),
    row(
      'Always on top',
      'Keep the slime above other windows',
      toggle('Always on top', prefs.alwaysOnTop, (v) => void save({ alwaysOnTop: v }))
    )
  );

  const sound = group('Sound');
  sound.append(
    row(
      'Sound effects',
      '',
      toggle('Sound effects', state.settings.sound_enabled, () => {
        els.btnSound.click();
        render();
      })
    ),
    row(
      'Volume',
      '',
      slider(
        'Volume',
        prefs.soundVolume,
        0,
        100,
        5,
        (v) => void save({ soundVolume: v }),
        (v) => `${v}%`
      )
    )
  );

  const keys = group('Shortcuts', 'Click a shortcut, then press the new keys. It needs Ctrl, Alt or Win.');
  keys.append(
    row('Show or hide Mochi', '', hotkeyButton('hotkeyChat')),
    row('Screenshot for the next message', '', hotkeyButton('hotkeyShot'))
  );

  root.append(look, start, sound, keys);
  root.scrollTop = scrollTop;
}

function accentPicker(): HTMLElement {
  const box = el('div', 'st-accents');
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', 'Accent colour');
  for (const a of ACCENTS) {
    const b = el('button', 'st-accent');
    b.type = 'button';
    b.title = ACCENT_LABEL[a];
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', ACCENT_LABEL[a]);
    b.setAttribute('aria-checked', String(a === prefs.accent));
    b.style.setProperty('--sw', ACCENT_SWATCH[a]);
    b.addEventListener('click', () => void save({ accent: a }));
    box.append(b);
  }
  return box;
}

/* Reads the saved preferences and applies them; call before the first screen is drawn. */
export async function initSettings(): Promise<void> {
  try {
    prefs = await api.getPrefs();
  } catch {
    prefs = { ...DEFAULT_PREFS };
  }
  applyPrefsToDom(prefs);
  /* "Auto" follows Windows while the app is open */
  lightQuery()?.addEventListener('change', () => applyPrefsToDom(prefs));
  api.onPrefsChanged((next) => {
    prefs = next;
    applyPrefsToDom(prefs);
    if (state.activeTab === 'settings') render();
  });
}
