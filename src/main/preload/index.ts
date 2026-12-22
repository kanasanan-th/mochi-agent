import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { SlimeAPI, Unsubscribe } from '../../shared/types/slime-api';

/* The renderer only gets this object; every call maps to one IPC channel handled in main. */
const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args);

/* Subscribes to a channel pushed from main and returns the function that unsubscribes. */
const subscribe = <T>(channel: string, callback: (data: T) => void): Unsubscribe => {
  const handler = (_event: IpcRendererEvent, data: T): void => callback(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

/* Same, for channels that carry no data. */
const subscribeSignal = (channel: string, callback: () => void): Unsubscribe => {
  const handler = (): void => callback();
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

const slimeAPI = {
  getInitialState: () => invoke('app:get-initial-state'),
  saveSettings: (partial) => invoke('app:save-settings', partial),
  detectProviders: () => invoke('ai:detect-providers'),
  onProvidersUpdated: (callback) => subscribe('ai:providers-updated', callback),
  sendMessage: (payload) => invoke('ai:send-message', payload),

  // Project workspace scoping
  pickProjectFolder: () => invoke('project:pick-folder'),
  setProjectFolder: (folderPath) => invoke('project:set-folder', folderPath),
  setProjectScope: (payload) => invoke('project:set-scope', payload),
  commitJobFiles: (payload) => invoke('worktree:commit', payload),
  getJobFolderInfo: (payload) => invoke('worktree:info', payload),
  installJobDependencies: (payload) => invoke('worktree:install', payload),
  runJobChecks: (payload) => invoke('worktree:run-checks', payload),
  cancelJobOperation: (payload) => invoke('worktree:cancel', payload),
  pushJobBranch: (payload) => invoke('worktree:push', payload),
  getJobRemote: (payload) => invoke('worktree:remote', payload),
  discardJobBranch: (payload) => invoke('worktree:discard', payload),
  getPolicyStatus: (payload) => invoke('policy:status', payload),
  createPolicyExample: (payload) => invoke('policy:create-example', payload),
  listBranches: (payload) => invoke('git:branches', payload),
  switchBranch: (payload) => invoke('git:switch-branch', payload),
  usageToday: () => invoke('usage:today'),
  searchPaths: (payload) => invoke('project:search-paths', payload),
  resolvePaths: (payload) => invoke('project:resolve-paths', payload),

  // Chat sessions & history
  listSessions: () => invoke('sessions:list'),
  createSession: (opts) => invoke('sessions:create', opts),
  selectSession: (sessionId) => invoke('sessions:select', sessionId),
  deleteSession: (sessionId) => invoke('sessions:delete', sessionId),
  getSteps: (sessionId, projectPath) => invoke('steps:get', sessionId, projectPath),
  changeSteps: (change) => invoke('steps:change', change),
  getChatNotes: (sessionId) => invoke('chat:notes', sessionId),
  changeChatNotes: (change) => invoke('chat:notes-change', change),
  clearHistory: (sessionId) => invoke('chat:clear-history', sessionId),
  captureScreen: () => invoke('capture:screen'),
  captureClipboard: () => invoke('capture:clipboard'),
  saveImage: (bytes) => invoke('capture:save-image', bytes),
  saveTextFile: (text) => invoke('capture:save-text', text),
  onCaptureAttached: (callback) => subscribe('capture:attached', callback),
  playbookDocsStatus: (projectPath) => invoke('playbook:docs-status', projectPath),
  playbookScaffoldDocs: (projectPath) => invoke('playbook:scaffold-docs', projectPath),
  companionSnapshot: () => invoke('companion:snapshot'),
  listMemories: () => invoke('memory:list'),
  deleteMemory: (id) => invoke('memory:delete', id),
  clearMemories: () => invoke('memory:clear'),
  setMemoryEnabled: (on) => invoke('memory:set-enabled', on),

  // MCP servers, skills and custom commands
  listTools: (provider, projectPath) => invoke('tools:list', { provider, projectPath }),

  // Files given to the agent as context
  pickFiles: () => invoke('files:pick'),
  describeFiles: (paths) => invoke('files:describe', paths),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  // Files changed by an agent: diff and undo
  diffFile: (messageId, file) => invoke('changes:diff', { messageId, file }),
  revertChanges: (messageId, files, force = false) => invoke('changes:revert', { messageId, files, force }),

  // Background jobs & live logs
  listJobs: () => invoke('jobs:list'),
  cancelJob: (jobId) => invoke('jobs:cancel', jobId),
  onAgentLog: (callback) => subscribe('agent:log', callback),
  onAgentJobs: (callback) => subscribe('agent:jobs', callback),

  // Read-only helpers (sub-agents)
  answerHelpers: (answer) => invoke('helpers:answer', answer),
  onHelpersEvent: (callback) => subscribe('helpers:event', callback),

  // Window control & global cursor
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('window:set-ignore-mouse', ignore),
  getWindowPosition: () => invoke('window:get-position'),
  setWindowPosition: (x, y) => ipcRenderer.send('window:set-position', { x, y }),
  saveWindowPosition: (x, y) => invoke('window:save-position', { x, y }),
  resetPosition: () => invoke('window:reset-position'),
  setChatSize: (size, commit = false) => invoke('window:set-chat-size', { ...size, commit }),
  setChatFullscreen: (enabled) => invoke('window:set-chat-fullscreen', Boolean(enabled)),
  getChatLimits: () => invoke('window:get-chat-limits'),
  updateProgressionPrefs: (patch) => invoke('progression:update-prefs', patch),
  claimHerb: () => invoke('progression:herb'),
  progressionEvents: (events) => invoke('progression:events', events),

  // Productivity Companion
  getProductivity: () => invoke('productivity:get'),
  addProductivityTask: (input) => invoke('productivity:add-task', input),
  toggleProductivityTask: (id) => invoke('productivity:toggle-task', id),
  toggleProductivityGoal: (id) => invoke('productivity:toggle-goal', id),
  deleteProductivityTask: (id) => invoke('productivity:delete-task', id),
  addProductivityNote: (input) => invoke('productivity:add-note', input),
  deleteProductivityNote: (id) => invoke('productivity:delete-note', id),
  completeFocusSession: (minutes) => invoke('productivity:complete-focus', minutes),
  setFocusMode: (enabled) => invoke('productivity:set-focus-mode', enabled),
  addProductivityHabit: (input) => invoke('productivity:add-habit', input),
  toggleProductivityHabit: (id) => invoke('productivity:toggle-habit', id),
  deleteProductivityHabit: (id) => invoke('productivity:delete-habit', id),
  addProductivityReminder: (input) => invoke('productivity:add-reminder', input),
  fireProductivityReminder: (id) => invoke('productivity:fire-reminder', id),
  deleteProductivityReminder: (id) => invoke('productivity:delete-reminder', id),

  openExternal: (url) => invoke('shell:open-external', url),
  openProjectFile: (href, projectPath) => invoke('shell:open-project-file', { href, projectPath }),
  readProjectFilePreview: (href, projectPath) => invoke('project:read-file-preview', { href, projectPath }),

  // Plugin Studio
  getPluginStudioState: (projectPath) => invoke('plugins:get-state', { projectPath }),
  savePluginSkill: (draft, projectPath) => invoke('plugins:save-skill', { draft, projectPath }),
  auditPluginSkill: (draft, projectPath) => invoke('plugins:audit-skill', { draft, projectPath }),
  deletePluginSkill: (name, scope, projectPath) => invoke('plugins:delete-skill', { name, scope, projectPath }),
  savePluginMcp: (draft, projectPath) => invoke('plugins:save-mcp', { draft, projectPath }),
  deletePluginMcp: (name, projectPath) => invoke('plugins:delete-mcp', { name, projectPath }),
  previewMcpAdd: (draft, projectPath) => invoke('plugins:mcp-preview', { draft, projectPath }),
  addMcpToAgent: (draft, projectPath, command) => invoke('plugins:mcp-add', { draft, projectPath, command }),
  removeMcpFromAgent: (agent, scope, name, projectPath) =>
    invoke('plugins:mcp-remove', { agent, scope, name, projectPath }),
  toggleMcpInAgent: (agent, name, enabled) => invoke('plugins:mcp-toggle', { agent, name, enabled }),
  getMochiWebPreset: () => invoke('plugins:mochi-web-preset'),
  savePluginInstruction: (draft, projectPath) => invoke('plugins:save-instruction', { draft, projectPath }),
  togglePluginInstruction: (id, enabled) => invoke('plugins:toggle-instruction', { id, enabled }),
  deletePluginInstruction: (id) => invoke('plugins:delete-instruction', { id }),
  savePluginAgentsMd: (content, projectPath) => invoke('plugins:save-agents-md', { content, projectPath }),
  syncPluginCliPointers: (projectPath) => invoke('plugins:sync-cli-pointers', { projectPath }),
  savePluginBundle: (draft, projectPath) => invoke('plugins:save-bundle', { draft, projectPath }),
  togglePluginBundle: (id, enabled, projectPath) => invoke('plugins:toggle-bundle', { id, enabled, projectPath }),
  deletePluginBundle: (id, projectPath) => invoke('plugins:delete-bundle', { id, projectPath }),

  // Playwright Testing
  pwDetectRuntime: (projectPath) => invoke('pw:detect-runtime', projectPath),
  pwSyncProject: (projectPath) => invoke('pw:sync-project', projectPath),
  pwListProfiles: (projectPath) => invoke('pw:list-profiles', projectPath),
  pwSaveProfile: (projectPath, profile) => invoke('pw:save-profile', { projectPath, profile }),
  pwDeleteProfile: (projectPath, profileId) => invoke('pw:delete-profile', { projectPath, profileId }),
  pwGetLoginState: () => invoke('pw:get-login-state'),
  pwStartLogin: (projectPath, profileId) => invoke('pw:start-login', { projectPath, profileId }),
  pwFinishLogin: () => invoke('pw:finish-login'),
  pwCancelLogin: () => invoke('pw:cancel-login'),
  pwClearSession: (projectPath, profileId) => invoke('pw:clear-session', { projectPath, profileId }),
  pwRun: (req) => invoke('pw:run', req),
  pwStop: () => invoke('pw:stop'),
  pwAnswerPermission: (id, allow) => invoke('pw:answer-permission', { id, allow }),
  pwReadVideo: (runId, videoId) => invoke('pw:read-video', { runId, videoId }),
  pwReadShot: (runId, shotId) => invoke('pw:read-shot', { runId, shotId }),
  pwOpenVideoExternal: (runId, videoId) => invoke('pw:open-video-external', { runId, videoId }),
  onPwEvent: (callback) => subscribe('pw:event', callback),

  onCursorUpdate: (callback) => subscribe('cursor:update', callback),
  onLayoutFlip: (callback) => subscribe('layout:flip', callback),
  onPetVisibility: (callback) => subscribe<unknown>('pet:visibility', (visible) => callback(Boolean(visible))),
  getPrefs: () => invoke('prefs:get'),
  setPrefs: (patch) => invoke('prefs:set', patch),
  onPrefsChanged: (callback) => subscribe('prefs:changed', callback),
  onTrayOpenChat: (callback) => subscribeSignal('tray:open-chat', callback),
  onTrayToggleChat: (callback) => subscribeSignal('tray:toggle-chat', callback),
  onTrayClearHistory: (callback) => subscribeSignal('tray:clear-history', callback)
} satisfies SlimeAPI;

contextBridge.exposeInMainWorld('slimeAPI', slimeAPI);
