import type { Insight, InsightAction } from './companion.types';

export type UiTab = 'chat' | 'jobs' | 'history' | 'achievements' | 'productivity' | 'plugins' | 'settings';

export type Timer = ReturnType<typeof setTimeout>;

export interface DropdownRef {
  root: HTMLElement;
  btn: HTMLButtonElement;
  val: HTMLElement;
  menu: HTMLElement;
}

/* A row in the slash-command list: a built-in command or one of the CLI's commands/skills. */
export interface SlashItem {
  name: string;
  description?: string;
  kind: 'built-in' | 'command' | 'skill';
  run?: () => void;
}

export interface BuiltinCommand {
  name: string;
  description: string;
  run: () => void;
}

export interface ProgressEvent {
  type: string;
  id?: string;
  kind?: string;
}

export interface PendingEvents {
  events: ProgressEvent[];
  timer: Timer | null;
}

export interface MenuItemOptions {
  icon?: string;
  label: string;
  right?: string;
  onPick?: () => void;
  disabled?: boolean;
  desc?: string | null;
  selected?: boolean;
}

export interface DropdownItemOptions {
  html: string;
  selected?: boolean;
  /* A switch: drawn with a box that is ticked or empty, and read as a checkbox, not as the chosen item of a list. */
  checked?: boolean;
  disabled?: boolean;
  title?: string;
  onPick?: () => void | Promise<void>;
}

export interface ShowInsightOptions {
  quick?: boolean;
}

/* What the interactive blocks inside a reply may ask the page to do. */
export interface WidgetContext {
  send: (text: string) => boolean;
  sendApproved: (kind: string, text: string) => boolean;
  openFile: (href: string) => void;
}

export type { Insight, InsightAction };
