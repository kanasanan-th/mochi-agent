import { state } from '../store/state';
import { els } from '../store/elements';
import { api } from '../libs/api';
import { soundEngine } from '../libs/sound';
import { showNotice } from '../components/notice';
import { setChatFxMode } from '../components/chat-fx';
import { acceleratorFromEvent, showAccelerator } from '../logic/hotkey-capture';
import {
  ACCENTS,
  CHAT_EFFECTS,
  DEFAULT_PREFS,
  FONT_SCALES,
  PANEL_OPACITY,
  PERSONALITIES,
  THEMES,
  resolveTheme,
  type Accent,
  type ChatEffect,
  type Personality,
  type Prefs,
  type Theme
} from '../../shared/prefs';
import type { Memory } from '../../shared/types/slime-api';
import { DEFAULT_PREFS as COMPANION_DEFAULTS } from '../logic/companion';

/* Settings: appearance, startup, sound and shortcuts. The page only asks; the main process checks every value and
   applies what it can, then answers with the preferences as they now are. Everything on screen is built from text
   nodes and attributes, never from markup strings. */

let prefs: Prefs = { ...DEFAULT_PREFS };
let recording: 'hotkeyChat' | 'hotkeyShot' | null = null;
let busy = false;
let memLoaded = false;
let memLoading = false;
let memError: string | null = null;
let memEnabled = true;
let memItems: Memory[] = [];
let memSearch = '';
let confirmClearMem = false;

const THEME_LABEL: Record<Theme, string> = { dark: 'Dark', light: 'Light', midnight: 'Midnight', auto: 'Auto' };
const PERSONALITY_LABEL: Record<Personality, string> = {
  calm: 'Calm',
  playful: 'Playful',
  coach: 'Coach',
  minimal: 'Minimal'
};
const PERSONALITY_DESC: Record<Personality, string> = {
  calm: "Steady, capable, and concise field assistant (Mochi's classic tone).",
  playful: 'Warm, upbeat slime companion with light playful energy while staying accurate.',
  coach: 'Structured engineering mentor that nudges toward clean steps and verification.',
  minimal: 'Ultra-brief, direct technical answers with zero filler.'
};
const CHAT_EFFECT_LABEL: Record<ChatEffect, string> = {
  none: 'Off',
  arcane: 'Arcane',
  ember: 'Ember',
  slime: 'Slime'
};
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
  root.dataset.chatEffect = p.chatEffect;
  root.style.setProperty('--fs', String(p.fontScale / 100));
  root.style.setProperty('--panel-opacity', String(p.panelOpacity / 100));
  root.classList.toggle('reduce-motion', p.reduceMotion);
  setChatFxMode(p.chatEffect, p.reduceMotion);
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

export function syncPrivacyIndicator(): void {
  const clipOn = Boolean(state.companion?.prefs.clipboard ?? state.settings.companion?.clipboard);
  const meetOn = Boolean(state.companion?.prefs.meetingWatch ?? state.settings.companion?.meetingWatch);
  const active: string[] = [];
  if (clipOn) active.push('Clipboard');
  if (meetOn) active.push('Meeting');
  els.privacyIndicator.classList.toggle('hidden', active.length === 0);
  if (active.length === 1) {
    els.privacyIndicator.textContent = `${active[0]} watch: ON`;
  } else if (active.length > 1) {
    els.privacyIndicator.textContent = `Watch: ${active.join(' · ')}`;
  }
}

async function refreshMemories(): Promise<void> {
  if (memLoading) return;
  memLoading = true;
  memError = null;
  if (state.activeTab === 'settings') render();
  try {
    const res = await api.listMemories();
    memEnabled = res.enabled;
    memItems = res.items || [];
    memLoaded = true;
  } catch {
    memError = 'Could not load saved memories from local storage.';
  } finally {
    memLoading = false;
    if (state.activeTab === 'settings') render();
  }
}

function setCompanionPrivacyFlag(key: 'clipboard' | 'meetingWatch', on: boolean): void {
  const base = state.companion?.prefs || state.settings.companion || COMPANION_DEFAULTS;
  const next = { ...base, [key]: on };
  if (state.companion) state.companion.setPrefs({ [key]: on });
  state.settings.companion = next;
  void api.saveSettings({ companion: next });
  syncPrivacyIndicator();
  render();
}

function buildPersonalityGroup(): HTMLElement {
  const persona = group('Personality', 'Changes Mochi’s reply tone while keeping safety and workspace rules intact.');
  persona.append(
    row(
      'Slime persona',
      '',
      segmented(
        'Slime persona',
        PERSONALITIES.map((p) => ({ value: p, text: PERSONALITY_LABEL[p] })),
        prefs.personality,
        (v) => void save({ personality: v })
      )
    ),
    el('div', 'st-preview', `${PERSONALITY_LABEL[prefs.personality]}: ${PERSONALITY_DESC[prefs.personality]}`),
    row(
      'ACE execution guardrail',
      'Always keep /ace discipline active so Mochi verifies outcomes and never skips steps',
      toggle('ACE execution guardrail', prefs.aceMode, (v) => void save({ aceMode: v }))
    )
  );
  return persona;
}

function buildMemoryPrivacyGroup(): HTMLElement {
  const clipOn = Boolean(state.companion?.prefs.clipboard ?? state.settings.companion?.clipboard);
  const meetOn = Boolean(state.companion?.prefs.meetingWatch ?? state.settings.companion?.meetingWatch);
  const priv = group(
    'Memory & Privacy',
    'Inspect or delete everything Mochi remembers. Opt-in monitors always show an active indicator.'
  );
  priv.append(
    row(
      'Long-term memory',
      'Remember lasting preferences you state explicitly across chats',
      toggle('Long-term memory', memEnabled, async (v) => {
        try {
          memEnabled = await api.setMemoryEnabled(v);
        } catch {
          showNotice('Could not update memory setting');
        }
        render();
      })
    ),
    row(
      'Clipboard error watcher (opt-in)',
      'Checks copied text locally for stack traces; never stored or sent',
      toggle('Clipboard error watcher', clipOn, (v) => setCompanionPrivacyFlag('clipboard', v))
    ),
    row(
      'Meeting auto-quiet (opt-in, Windows)',
      'Detects Zoom/Teams/Meet/Webex calls locally to keep Mochi quiet; titles are never stored',
      toggle('Meeting auto-quiet', meetOn, (v) => setCompanionPrivacyFlag('meetingWatch', v))
    )
  );

  const bar = el('div', 'st-mem-bar');
  const search = el('input', 'st-mem-search');
  search.type = 'search';
  search.value = memSearch;
  search.placeholder = 'Search saved memories...';
  search.setAttribute('aria-label', 'Search saved memories');
  search.addEventListener('input', () => {
    memSearch = search.value;
    renderMemoryList(listWrap);
  });

  const clearBtn = el(
    'button',
    `btn mini${confirmClearMem ? ' danger' : ''}`,
    confirmClearMem ? 'Confirm clear' : 'Clear all'
  );
  clearBtn.type = 'button';
  clearBtn.disabled = memItems.length === 0;
  clearBtn.addEventListener('click', async () => {
    if (!confirmClearMem) {
      confirmClearMem = true;
      render();
      return;
    }
    confirmClearMem = false;
    try {
      memItems = await api.clearMemories();
      showNotice('All saved memories cleared');
    } catch {
      showNotice('Could not clear memories');
    }
    render();
  });

  bar.append(search, clearBtn);
  priv.append(bar);

  const listWrap = el('div', 'st-mem-wrap');
  priv.append(listWrap);
  renderMemoryList(listWrap);
  return priv;
}

function renderMemoryList(wrap: HTMLElement): void {
  wrap.replaceChildren();
  if (memLoading && !memLoaded) {
    wrap.append(el('div', 'prod-skel'), el('div', 'prod-skel short'));
    return;
  }
  if (memError) {
    const err = el('div', 'prod-empty error');
    err.append(el('strong', '', 'Could not load saved memories'), el('p', '', memError));
    const retry = el('button', 'btn mini', 'Retry');
    retry.type = 'button';
    retry.addEventListener('click', () => void refreshMemories());
    err.append(retry);
    wrap.append(err);
    return;
  }
  if (memItems.length === 0) {
    const empty = el('div', 'prod-empty');
    empty.append(
      el('strong', '', 'No saved memories yet'),
      el('p', 'muted', 'Tell Mochi a lasting preference in chat and it will appear here.')
    );
    wrap.append(empty);
    return;
  }
  const q = memSearch.trim().toLowerCase();
  const filtered = q ? memItems.filter((m) => m.text.toLowerCase().includes(q)) : memItems;
  if (filtered.length === 0) {
    const nf = el('div', 'prod-empty');
    nf.append(el('strong', '', 'No matching memories'), el('p', 'muted', 'Try another keyword or clear search.'));
    const clr = el('button', 'btn mini', 'Clear search');
    clr.type = 'button';
    clr.addEventListener('click', () => {
      memSearch = '';
      render();
    });
    nf.append(clr);
    wrap.append(nf);
    return;
  }
  const list = el('div', 'st-mem-list');
  for (const m of filtered) {
    const item = el('div', 'st-mem-item');
    const left = el('div', 'st-mem-text');
    left.append(el('span', 'st-mem-tag', m.project_path ? 'Project' : 'Global'), document.createTextNode(m.text));
    const del = el('button', 'prod-icon-btn', '×');
    del.type = 'button';
    del.title = 'Delete memory';
    del.setAttribute('aria-label', `Delete memory: ${m.text}`);
    del.addEventListener('click', async () => {
      try {
        memItems = await api.deleteMemory(m.id);
        render();
      } catch {
        showNotice('Could not delete memory');
      }
    });
    item.append(left, del);
    list.append(item);
  }
  wrap.append(list);
}

export function render(): void {
  if (!memLoaded && !memLoading) void refreshMemories();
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
      'Chat effect',
      'RPG aura and particles around the chat box',
      segmented(
        'Chat effect',
        CHAT_EFFECTS.map((fx) => ({ value: fx, text: CHAT_EFFECT_LABEL[fx] })),
        prefs.chatEffect,
        (v) => void save({ chatEffect: v })
      )
    ),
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

  root.append(look, buildPersonalityGroup(), buildMemoryPrivacyGroup(), start, sound, keys);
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
