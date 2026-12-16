import type {
  AgentLogEntry,
  AppSettings,
  AttachedFile,
  Job,
  McpEntry,
  PlaybookState,
  ProgressionSnapshot,
  Provider,
  Session,
  ToolEntry
} from '../../shared/types/slime-api';
import type { Companion } from '../types/companion.types';
import type { PendingEvents, SlashItem, Timer, UiTab } from '../types/ui';

export interface ToolsData {
  mcp: McpEntry[];
  skills: ToolEntry[];
  commands: ToolEntry[];
}

/* Shared mutable UI state. One instance; modules import it and read/write its fields. */
export interface UiState {
  providers: Provider[];
  recentProjects: string[];
  scopes: string[];
  sessions: Session[];
  jobs: Job[];
  liveLogs: AgentLogEntry[];
  activeTab: UiTab;
  settings: AppSettings;
  isBusy: boolean;
  toastTimer: Timer | null;
  openDropdown: HTMLElement | null;
  cancelTypewriter: (() => void) | null;
  progression: ProgressionSnapshot | null;
  /* Replies that arrived while the Chat tab was not on screen. */
  unreadCount: number;
  chatQuery: string;
  toolsData: ToolsData;
  slashItems: SlashItem[];
  slashIndex: number;
  /* Files given to Mochi as context for the next message. */
  attached: AttachedFile[];
  toastTarget: HTMLElement | null;
  playbooks: Record<string, PlaybookState>;
  companion: Companion | null;
  isDragging: boolean;
  resizing: boolean;
}

export const state: UiState = {
  providers: [],
  recentProjects: [],
  scopes: [''],
  sessions: [],
  jobs: [],
  liveLogs: [],
  activeTab: 'chat',
  settings: {
    mcp_on: {},
    mode: 'edit',
    provider: 'demo',
    model: 'slime-mini',
    effort: 'medium',
    sound_enabled: true,
    chat_open: false,
    project_path: '',
    scope_path: '',
    active_session_id: null
  },
  isBusy: false,
  toastTimer: null,
  openDropdown: null,
  cancelTypewriter: null,
  progression: null,
  unreadCount: 0,
  chatQuery: '',
  toolsData: { mcp: [], skills: [], commands: [] },
  slashItems: [],
  slashIndex: 0,
  attached: [],
  toastTarget: null,
  playbooks: {},
  companion: null,
  isDragging: false,
  resizing: false
};

/*
 * Progress events waiting to be sent. Declared here, at module top level, so it exists before
 * anything (the slime may report before the rest of the page has run) can queue an event.
 */
export const pending: PendingEvents = { events: [], timer: null };
