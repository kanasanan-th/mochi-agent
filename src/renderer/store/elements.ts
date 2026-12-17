import { byId, $ } from '../utils/dom';
import type { DropdownRef } from '../types/ui';

/* Every element of index.html the shared page code touches, looked up once. */
export const els = {
  chatPanel: byId('chat-panel', HTMLElement),
  chatMessages: $('chat-messages'),
  chatForm: byId('chat-form', HTMLFormElement),
  composerForm: byId('chat-form', HTMLFormElement),
  chatInput: byId('chat-input', HTMLTextAreaElement),
  chatSearch: byId('chat-search', HTMLInputElement),
  btnSend: byId('btn-send', HTMLButtonElement),
  btnClose: byId('btn-close', HTMLButtonElement),
  btnSound: byId('btn-sound', HTMLButtonElement),
  btnSettings: byId('btn-settings', HTMLButtonElement),
  soundIcon: $('sound-icon'),
  btnRefreshCli: byId('btn-refresh-cli', HTMLButtonElement),
  btnNewSession: byId('btn-new-session', HTMLButtonElement),
  btnHistoryNew: byId('btn-history-new', HTMLButtonElement),

  btnBack: byId('btn-back', HTMLButtonElement),
  btnTabHistory: byId('btn-tab-history', HTMLButtonElement),
  viewTitle: $('view-title'),
  btnLevel: byId('btn-level', HTMLButtonElement),
  lvLabel: $('lv-label'),
  lvBarFill: $('lv-bar-fill'),
  profilePop: $('profile-pop'),
  avatar: $('avatar'),
  jobsChip: byId('jobs-chip', HTMLButtonElement),
  chatUnread: $('chat-unread'),
  btnPlus: byId('btn-plus', HTMLButtonElement),
  plusMenu: $('plus-menu'),
  btnMode: byId('btn-mode', HTMLButtonElement),
  modeMenu: $('mode-menu'),
  attachments: $('attachments'),
  btnTools: byId('btn-tools', HTMLButtonElement),
  btnPlaybook: byId('btn-playbook', HTMLButtonElement),
  playbookMenu: $('playbook-menu'),
  playbookBar: $('playbook-bar'),
  slimeBadge: $('slime-badge'),
  workPill: $('work-pill'),
  minis: $('minis'),
  toolsMenu: $('tools-menu'),
  slashMenu: $('slash-menu'),
  mentionMenu: $('mention-menu'),
  inputHighlight: $('chat-input-hl'),

  viewChat: $('view-chat'),
  viewJobs: $('view-jobs'),
  viewHistory: $('view-history'),
  viewAch: $('view-achievements'),
  viewSettings: $('view-settings'),
  settingsRoot: $('settings-root'),
  achRoot: $('ach-root'),

  liveTicker: $('live-ticker'),
  liveTickerText: $('live-ticker-text'),
  btnTickerLogs: byId('btn-ticker-logs', HTMLButtonElement),
  btnTickerStop: byId('btn-ticker-stop', HTMLButtonElement),

  jobsList: $('jobs-list'),
  jobsSummary: $('jobs-summary'),
  liveLogList: $('live-log-list'),
  btnClearLogs: byId('btn-clear-logs', HTMLButtonElement),
  sessionsList: $('sessions-list'),

  statusDot: $('status-dot'),
  statusLabel: $('status-label'),
  slimeZone: $('slime-zone'),
  slimeCanvas: byId('slime-canvas', HTMLCanvasElement),
  speechToast: $('speech-toast'),
  spotlight: byId('spotlight', HTMLFormElement),
  spotlightInput: byId('spotlight-input', HTMLTextAreaElement),
  spMode: byId('sp-mode', HTMLButtonElement),
  spMeta: byId('sp-meta', HTMLButtonElement),
  spOpenChat: byId('sp-open-chat', HTMLButtonElement),
  spSend: byId('sp-send', HTMLButtonElement),
  effortMeter: $('effort-meter')
};

function dropdown(name: string): DropdownRef {
  return {
    root: $(`dd-${name}`),
    btn: byId(`dd-${name}-btn`, HTMLButtonElement),
    val: $(`dd-${name}-val`),
    menu: $(`dd-${name}-menu`)
  };
}

export const dd = {
  project: dropdown('project'),
  scope: dropdown('scope'),
  branch: dropdown('branch'),
  usage: dropdown('usage'),
  provider: dropdown('provider'),
  model: dropdown('model'),
  effort: dropdown('effort')
};
