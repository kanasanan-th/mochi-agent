const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('slimeAPI', {
  getInitialState: () => ipcRenderer.invoke('app:get-initial-state'),
  saveSettings: (partial) => ipcRenderer.invoke('app:save-settings', partial),
  detectProviders: () => ipcRenderer.invoke('ai:detect-providers'),
  sendMessage: (payload) => ipcRenderer.invoke('ai:send-message', payload),

  // Project workspace scoping
  pickProjectFolder: () => ipcRenderer.invoke('project:pick-folder'),
  setProjectFolder: (folderPath) => ipcRenderer.invoke('project:set-folder', folderPath),
  setProjectScope: (payload) => ipcRenderer.invoke('project:set-scope', payload),

  // Chat sessions & history
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  createSession: (opts) => ipcRenderer.invoke('sessions:create', opts),
  selectSession: (sessionId) => ipcRenderer.invoke('sessions:select', sessionId),
  deleteSession: (sessionId) => ipcRenderer.invoke('sessions:delete', sessionId),
  clearHistory: (sessionId) => ipcRenderer.invoke('chat:clear-history', sessionId),
  captureScreen: () => ipcRenderer.invoke('capture:screen'),
  captureClipboard: () => ipcRenderer.invoke('capture:clipboard'),
  saveImage: (bytes) => ipcRenderer.invoke('capture:save-image', bytes),
  onCaptureAttached: (callback) => {
    const handler = (_e, res) => callback(res);
    ipcRenderer.on('capture:attached', handler);
    return () => ipcRenderer.removeListener('capture:attached', handler);
  },
  playbookDocsStatus: (projectPath) => ipcRenderer.invoke('playbook:docs-status', projectPath),
  playbookScaffoldDocs: (projectPath) => ipcRenderer.invoke('playbook:scaffold-docs', projectPath),
  companionSnapshot: () => ipcRenderer.invoke('companion:snapshot'),
  listMemories: () => ipcRenderer.invoke('memory:list'),
  deleteMemory: (id) => ipcRenderer.invoke('memory:delete', id),
  clearMemories: () => ipcRenderer.invoke('memory:clear'),
  setMemoryEnabled: (on) => ipcRenderer.invoke('memory:set-enabled', on),

  // MCP servers, skills and custom commands
  listTools: (provider, projectPath) => ipcRenderer.invoke('tools:list', { provider, projectPath }),

  // Files given to the agent as context
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  describeFiles: (paths) => ipcRenderer.invoke('files:describe', paths),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  // Files changed by an agent: diff and undo
  diffFile: (messageId, file) => ipcRenderer.invoke('changes:diff', { messageId, file }),
  revertChanges: (messageId, files, force = false) => ipcRenderer.invoke('changes:revert', { messageId, files, force }),

  // Background jobs & live logs
  listJobs: () => ipcRenderer.invoke('jobs:list'),
  cancelJob: (jobId) => ipcRenderer.invoke('jobs:cancel', jobId),
  onAgentLog: (callback) => {
    const handler = (_event, entry) => callback(entry);
    ipcRenderer.on('agent:log', handler);
    return () => ipcRenderer.removeListener('agent:log', handler);
  },
  onAgentJobs: (callback) => {
    const handler = (_event, jobs) => callback(jobs);
    ipcRenderer.on('agent:jobs', handler);
    return () => ipcRenderer.removeListener('agent:jobs', handler);
  },

  // Window control & global cursor
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('window:set-ignore-mouse', ignore),
  getWindowPosition: () => ipcRenderer.invoke('window:get-position'),
  setWindowPosition: (x, y) => ipcRenderer.send('window:set-position', { x, y }),
  saveWindowPosition: (x, y) => ipcRenderer.invoke('window:save-position', { x, y }),
  resetPosition: () => ipcRenderer.invoke('window:reset-position'),
  setChatSize: (size, commit = false) => ipcRenderer.invoke('window:set-chat-size', { ...size, commit }),
  getChatLimits: () => ipcRenderer.invoke('window:get-chat-limits'),
  updateProgressionPrefs: (patch) => ipcRenderer.invoke('progression:update-prefs', patch),
  claimHerb: () => ipcRenderer.invoke('progression:herb'),
  progressionEvents: (events) => ipcRenderer.invoke('progression:events', events),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),

  onCursorUpdate: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('cursor:update', handler);
    return () => ipcRenderer.removeListener('cursor:update', handler);
  },
  onLayoutFlip: (callback) => {
    const handler = (_event, flipped) => callback(flipped);
    ipcRenderer.on('layout:flip', handler);
    return () => ipcRenderer.removeListener('layout:flip', handler);
  },
  onPetVisibility: (callback) => {
    const handler = (_event, visible) => callback(Boolean(visible));
    ipcRenderer.on('pet:visibility', handler);
    return () => ipcRenderer.removeListener('pet:visibility', handler);
  },
  onTrayOpenChat: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('tray:open-chat', handler);
    return () => ipcRenderer.removeListener('tray:open-chat', handler);
  },
  onTrayToggleChat: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('tray:toggle-chat', handler);
    return () => ipcRenderer.removeListener('tray:toggle-chat', handler);
  },
  onTrayClearHistory: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('tray:clear-history', handler);
    return () => ipcRenderer.removeListener('tray:clear-history', handler);
  }
});
