import { isValidAccelerator } from '../../shared/prefs';

/* Turns a key press into an Electron accelerator ("CommandOrControl+Alt+M") while the user records a shortcut. Pure:
   it reads only the fields of the event it is given. Returns null for a press that is only a modifier, has no
   Ctrl/Alt/Super, or has a key Electron cannot register. */

export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const NAMED: Record<string, string> = {
  ' ': 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right'
};

/* The physical key: the same letter whatever the keyboard layout or Shift/Alt state (so Thai text never ends up in
   a shortcut). */
function keyName(e: KeyPress): string | null {
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(e.code);
  if (digit) return digit[1];
  if (/^F([1-9]|1\d|2[0-4])$/.test(e.code)) return e.code;
  return NAMED[e.key] ?? null;
}

export function acceleratorFromEvent(e: KeyPress): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return null;
  const key = keyName(e);
  if (!key) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  const accelerator = [...mods, key].join('+');
  return isValidAccelerator(accelerator) ? accelerator : null;
}

/* A readable form for the screen: "Ctrl + Alt + M". */
export const showAccelerator = (accelerator: string): string =>
  accelerator
    .replace(/CommandOrControl/g, 'Ctrl')
    .replace(/Super/g, 'Win')
    .split('+')
    .join(' + ');
