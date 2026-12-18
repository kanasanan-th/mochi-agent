/* The user's preferences (Settings): appearance, startup behaviour, sound and hotkeys. One place defines what is
   allowed, so the page that edits them and the main process that stores and applies them agree. Everything coming from
   outside goes through sanitizePrefs: unknown keys are dropped and bad values fall back to the current one. */

export const THEMES = ['dark', 'light', 'midnight', 'auto'] as const;
export type Theme = (typeof THEMES)[number];

export const ACCENTS = ['blue', 'violet', 'green', 'orange', 'pink'] as const;
export type Accent = (typeof ACCENTS)[number];

export const CHAT_EFFECTS = ['none', 'arcane', 'ember', 'slime'] as const;
export type ChatEffect = (typeof CHAT_EFFECTS)[number];

export const PERSONALITIES = ['calm', 'playful', 'coach', 'minimal'] as const;
export type Personality = (typeof PERSONALITIES)[number];

export const FONT_SCALES = [90, 100, 115, 130] as const;

export const PANEL_OPACITY = { min: 60, max: 100, step: 5 } as const;

export interface Prefs {
  theme: Theme;
  accent: Accent;
  chatEffect: ChatEffect;
  personality: Personality;
  /* Keeps ACE execution & verification discipline active in the system prompt. */
  aceMode: boolean;
  /* Chat text size in percent. */
  fontScale: number;
  reduceMotion: boolean;
  /* How solid the chat panel is, in percent. */
  panelOpacity: number;
  showInTaskbar: boolean;
  openAtLogin: boolean;
  startHidden: boolean;
  alwaysOnTop: boolean;
  /* 0-100 */
  soundVolume: number;
  hotkeyChat: string;
  hotkeyShot: string;
}

export const DEFAULT_PREFS: Readonly<Prefs> = {
  theme: 'dark',
  accent: 'blue',
  chatEffect: 'slime',
  personality: 'calm',
  aceMode: true,
  fontScale: 100,
  reduceMotion: false,
  panelOpacity: 100,
  showInTaskbar: false,
  openAtLogin: false,
  startHidden: false,
  alwaysOnTop: true,
  soundVolume: 100,
  hotkeyChat: 'CommandOrControl+Alt+M',
  hotkeyShot: 'CommandOrControl+Alt+S'
};

const MODIFIERS = new Set([
  'commandorcontrol',
  'cmdorctrl',
  'ctrl',
  'control',
  'alt',
  'option',
  'altgr',
  'shift',
  'super',
  'meta',
  'cmd',
  'command'
]);
/* A key: a letter, a digit, F1-F24, or one of a few named keys. */
const KEY =
  /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Tab|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|Plus|Minus|Equal|Comma|Period|Slash|Backslash|Semicolon|Quote|Backquote|BracketLeft|BracketRight)$/i;
/* Without one of these a shortcut would swallow ordinary typing in every other app. */
const GUARDS = new Set([
  'commandorcontrol',
  'cmdorctrl',
  'ctrl',
  'control',
  'alt',
  'option',
  'altgr',
  'super',
  'meta',
  'cmd',
  'command'
]);

/* Electron accelerator text such as "CommandOrControl+Alt+M": modifiers, then exactly one key, at least one of
   Ctrl/Alt/Super among the modifiers. */
export function isValidAccelerator(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 40) return false;
  const parts = value.split('+');
  if (parts.length < 2 || parts.length > 5) return false;
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1).map((p) => p.toLowerCase());
  if (!KEY.test(key)) return false;
  if (!mods.every((m) => MODIFIERS.has(m))) return false;
  if (new Set(mods).size !== mods.length) return false;
  return mods.some((m) => GUARDS.has(m));
}

const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback;
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/* Merges `input` (anything) over `base`: each known key is checked on its own, so one bad value never loses the rest. */
export function sanitizePrefs(input: unknown, base: Readonly<Prefs> = DEFAULT_PREFS): Prefs {
  const raw: Record<string, unknown> =
    typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const fontScale =
    typeof raw.fontScale === 'number' && (FONT_SCALES as readonly number[]).includes(raw.fontScale)
      ? raw.fontScale
      : base.fontScale;
  const opacity = int(raw.panelOpacity, PANEL_OPACITY.min, PANEL_OPACITY.max, base.panelOpacity);
  return {
    theme: oneOf(THEMES, raw.theme, base.theme),
    accent: oneOf(ACCENTS, raw.accent, base.accent),
    chatEffect: oneOf(CHAT_EFFECTS, raw.chatEffect, base.chatEffect),
    personality: oneOf(PERSONALITIES, raw.personality, base.personality),
    aceMode: bool(raw.aceMode, base.aceMode),
    fontScale,
    reduceMotion: bool(raw.reduceMotion, base.reduceMotion),
    panelOpacity: Math.round(opacity / PANEL_OPACITY.step) * PANEL_OPACITY.step,
    showInTaskbar: bool(raw.showInTaskbar, base.showInTaskbar),
    openAtLogin: bool(raw.openAtLogin, base.openAtLogin),
    startHidden: bool(raw.startHidden, base.startHidden),
    alwaysOnTop: bool(raw.alwaysOnTop, base.alwaysOnTop),
    soundVolume: int(raw.soundVolume, 0, 100, base.soundVolume),
    hotkeyChat: isValidAccelerator(raw.hotkeyChat) ? raw.hotkeyChat : base.hotkeyChat,
    hotkeyShot: isValidAccelerator(raw.hotkeyShot) ? raw.hotkeyShot : base.hotkeyShot
  };
}

/* Two shortcuts on the same keys cannot both work. Compared the way Electron reads them (case and order of
   modifiers do not matter). */
export function sameAccelerator(a: string, b: string): boolean {
  const norm = (s: string): string => {
    const parts = s.toLowerCase().split('+');
    const key = parts.pop() ?? '';
    const mods = parts.map((m) =>
      m === 'cmdorctrl' || m === 'commandorcontrol' || m === 'ctrl' || m === 'control' || m === 'cmd' || m === 'command'
        ? 'ctrl'
        : m === 'option'
          ? 'alt'
          : m === 'meta'
            ? 'super'
            : m
    );
    return [...new Set(mods)].sort().join('+') + '+' + key;
  };
  return norm(a) === norm(b);
}

/* The theme to draw, given the user's choice and whether Windows is in light mode. */
export function resolveTheme(theme: Theme, systemLight: boolean): 'dark' | 'light' | 'midnight' {
  if (theme === 'auto') return systemLight ? 'light' : 'dark';
  return theme;
}
