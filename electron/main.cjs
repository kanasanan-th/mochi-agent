const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, dialog, shell, globalShortcut, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { SlimeDatabase } = require('./database.cjs');
const {
  detectProviders,
  askAI,
  cancelJob,
  getJobsSnapshot,
  resolveWorkspace,
  listScopes,
  snapshots
} = require('./cliRunner.cjs');
const tools = require('./tools.cjs');
const layout = require('./layout.cjs');

const WINDOW_WIDTH = 460;
const PREFERRED_HEIGHT = 740;

let mainWindow = null;
let tray = null;
let cursorTimer = null;
let lastProviders = [];
const db = new SlimeDatabase();

function windowHeight() {
  const { height } = screen.getPrimaryDisplay().workArea;
  return Math.min(PREFERRED_HEIGHT, height - 16);
}

function createTrayIcon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">
    <path d="M6 24h20v-4h2v-6h-2V10h-4V6h-4V4H14v2h-4v4H6v4H4v6h2z" fill="#8fd0f4"/>
    <path d="M10 10h4v2h-4z" fill="#ffffff"/>
    <path d="M10 18h4v2h-4zM18 18h4v2h-4z" fill="#27527f"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 16, height: 16 });
}

function getDefaultPosition() {
  const display = screen.getPrimaryDisplay();
  const { width, height, x, y } = display.workArea;
  const h = windowHeight();
  return {
    x: Math.round(x + width - WINDOW_WIDTH - 20),
    y: Math.round(y + height - h - 4)
  };
}

function clampToDisplays(x, y) {
  const h = windowHeight();
  const visible = screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return (
      x + WINDOW_WIDTH > b.x + 60 &&
      x < b.x + b.width - 60 &&
      y + h > b.y + 60 &&
      y < b.y + b.height - 60
    );
  });
  return visible ? { x: Math.round(x), y: Math.round(y) } : null;
}

// ---------------------------------------------------------------------------
// Layout orientation. Normally the slime sits at the bottom of the window with
// the chat and speech bubble above it. When the slime is placed too close to
// the top of the screen there is no room above, so the layout flips: slime at
// the top of the window, chat and bubble below. The slime itself never moves.
// ---------------------------------------------------------------------------
const SLIME_ZONE = 200; // slime canvas height
const MIN_CHAT_HEIGHT = 260; // the chat never gets shorter than this
const CHAT_EXTRA = 224; // window height minus chat height: slime area and margins
const CHAT_SIDE = 32; // window width minus chat width: the margins either side
const MAX_WINDOW_WIDTH = 1100;
let layoutFlipped = false;

// The size the window is supposed to have. Windows can change a window's size
// by a few pixels when it crosses between displays with different scaling, so
// the real size is never trusted and is always set back to this.
let curHeight = null;
let curWidth = WINDOW_WIDTH;
const exactBounds = (x, y, height = curHeight, width = curWidth) => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.round(width),
  height: Math.round(height)
});

// What the user chose for the chat panel (null = the default size). The height
// may be more than fits above the slime: the chat then covers the slime area.
let userChatHeight = null;
let userChatWidth = null;
const maxChatHeight = () => Math.max(MIN_CHAT_HEIGHT, screen.getPrimaryDisplay().workArea.height - 2 * 16);
const maxChatWidth = () => Math.max(WINDOW_WIDTH - CHAT_SIDE, Math.min(MAX_WINDOW_WIDTH, screen.getPrimaryDisplay().workArea.width) - CHAT_SIDE);
const clampNum = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const preferredHeight = () =>
  typeof userChatHeight === 'number'
    ? CHAT_EXTRA + clampNum(userChatHeight, MIN_CHAT_HEIGHT, maxChatHeight())
    : windowHeight();
const preferredWidth = () =>
  typeof userChatWidth === 'number'
    ? CHAT_SIDE + clampNum(userChatWidth, WINDOW_WIDTH - CHAT_SIDE, maxChatWidth())
    : WINDOW_WIDTH;

// Picks the display the slime is on and lets layout.cjs decide where the
// window goes, how big it is and which way round it is.
function resolveLayout(x, y, flipped, height = windowHeight(), lockFlip = false, width = curWidth) {
  const slimeTop = layout.slimeTopFor(y, flipped, height, SLIME_ZONE);
  const area = screen.getDisplayNearestPoint({
    x: Math.round(x + width / 2),
    y: Math.round(slimeTop + SLIME_ZONE / 2)
  }).workArea;
  return layout.resolveLayout({
    x,
    y,
    flipped,
    height,
    preferred: preferredHeight(),
    lockFlip,
    minHeight: SLIME_ZONE + MIN_CHAT_HEIGHT,
    width,
    preferredWidth: preferredWidth(),
    minWidth: WINDOW_WIDTH,
    maxWidth: MAX_WINDOW_WIDTH,
    zone: SLIME_ZONE,
    area
  });
}

function setLayoutFlipped(flipped) {
  if (layoutFlipped === flipped) return;
  layoutFlipped = flipped;
  db.setSetting('layout_flipped', flipped);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('layout:flip', flipped);
}

// Re-checks the current window position, flips the layout if needed and saves it.
function settleWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const b = mainWindow.getBounds();
  const next = resolveLayout(b.x, b.y, layoutFlipped, curHeight || b.height, false, curWidth);
  setLayoutFlipped(next.flipped);
  curHeight = next.height;
  curWidth = next.width;
  mainWindow.setBounds(exactBounds(next.x, next.y, next.height, next.width), false);
  // Repaint: a window that changed display can keep a stale, unpainted strip.
  mainWindow.webContents.invalidate();
  db.setSetting('window_x', next.x);
  db.setSetting('window_y', next.y);
  db.setSetting('window_h', next.height);
  db.setSetting('window_w', next.width);
  return next;
}

function resetWindowPosition() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const pos = getDefaultPosition();
  setLayoutFlipped(false);
  curHeight = windowHeight();
  curWidth = WINDOW_WIDTH;
  userChatHeight = null;
  userChatWidth = null;
  db.setSetting('chat_height', null);
  db.setSetting('chat_width', null);
  mainWindow.setBounds(exactBounds(pos.x, pos.y, curHeight, curWidth));
  db.setSetting('window_x', pos.x);
  db.setSetting('window_y', pos.y);
  db.setSetting('window_h', windowHeight());
  return pos;
}

function createWindow() {
  const savedX = db.getSetting('window_x', null);
  const savedY = db.getSetting('window_y', null);
  const saved =
    typeof savedX === 'number' && typeof savedY === 'number' ? clampToDisplays(savedX, savedY) : null;
  let pos;
  let height = windowHeight();
  let width = WINDOW_WIDTH;
  if (saved) {
    const savedH = db.getSetting('window_h', null);
    const savedW = db.getSetting('window_w', null);
    const next = resolveLayout(
      saved.x,
      saved.y,
      db.getSetting('layout_flipped', false) === true,
      typeof savedH === 'number' ? savedH : height,
      false,
      typeof savedW === 'number' ? savedW : width
    );
    pos = { x: next.x, y: next.y };
    height = next.height;
    width = next.width;
    layoutFlipped = next.flipped;
  } else {
    pos = getDefaultPosition();
    layoutFlipped = false;
  }
  db.setSetting('layout_flipped', layoutFlipped);
  curHeight = height;
  curWidth = width;

  mainWindow = new BrowserWindow({
    width,
    height,
    x: pos.x,
    y: pos.y,
    title: '',
    transparent: true,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: true,
    alwaysOnTop: true,
    skipTaskbar: db.getSetting('skip_taskbar', true) !== false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  // Rendered Markdown can contain links: they must never replace the pet UI
  // or open new Electron windows.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL();
    if (url !== current) event.preventDefault();
  });

  // Only show once the first frame is painted, so no empty frame flashes up.
  // Start hidden when it was left hidden: Mochi keeps working in the background.
  mainWindow.once('ready-to-show', () => {
    if (petVisible) mainWindow.showInactive();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (cursorTimer) {
      clearInterval(cursorTimer);
      cursorTimer = null;
    }
  });

  cursorTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = mainWindow.getBounds();
    try {
      mainWindow.webContents.send('cursor:update', {
        cursorX: cursor.x,
        cursorY: cursor.y,
        winX: bounds.x,
        winY: bounds.y,
        winW: bounds.width,
        winH: bounds.height
      });
    } catch {
      // The page is reloading or closing; the next tick will try again.
    }
  }, 33);
}

// ---------------------------------------------------------------------------
// Background mode: Mochi can be hidden completely (jobs keep running) and
// brought back from the tray, a hotkey, or a notification.
// ---------------------------------------------------------------------------
let petVisible = true;
const HOTKEY = 'CommandOrControl+Alt+M';

const loginOptions = () => (app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] });
const startsWithWindows = () => {
  try {
    return app.getLoginItemSettings(loginOptions()).openAtLogin;
  } catch {
    return false;
  }
};

function setPetVisible(visible, { openChat = false } = {}) {
  petVisible = visible;
  db.setSetting('pet_visible', visible);
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (visible) {
      mainWindow.showInactive();
      if (openChat) mainWindow.webContents.send('tray:open-chat');
    } else {
      mainWindow.hide();
    }
  }
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Show Mochi',
      type: 'checkbox',
      checked: petVisible,
      accelerator: HOTKEY,
      registerAccelerator: false,
      click: () => setPetVisible(!petVisible, { openChat: !petVisible })
    },
    {
      label: 'Open chat',
      click: () => {
        if (!petVisible) setPetVisible(true, { openChat: true });
        else mainWindow?.webContents.send('tray:open-chat');
      }
    },
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: startsWithWindows(),
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, ...loginOptions() });
        rebuildTrayMenu();
      }
    },
    {
      label: 'Show in taskbar',
      type: 'checkbox',
      checked: db.getSetting('skip_taskbar', true) === false,
      click: (item) => {
        db.setSetting('skip_taskbar', !item.checked);
        mainWindow?.setSkipTaskbar(!item.checked);
      }
    },
    { label: 'Reset position', click: () => resetWindowPosition() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip(`Mochi (${HOTKEY.replace('CommandOrControl', 'Ctrl')} to show or hide)`);
  rebuildTrayMenu();
  // A click brings Mochi back, or opens / closes the chat when it is showing.
  tray.on('click', () => {
    if (!petVisible) setPetVisible(true, { openChat: true });
    else mainWindow?.webContents.send('tray:toggle-chat');
  });
}

// A finished job while Mochi is hidden: say so, and show Mochi on click.
function notifyIfHidden(title, body) {
  if (petVisible || !Notification.isSupported()) return;
  const n = new Notification({ title, body: String(body || '').slice(0, 160), silent: false });
  n.on('click', () => setPetVisible(true, { openChat: true }));
  n.show();
}

function emitLogToRenderer(entry) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('agent:log', entry);
}

function emitJobsToRenderer(jobs) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('agent:jobs', jobs);
}

function isUsableDir(p) {
  try {
    return Boolean(p) && fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function registerIpc() {
  ipcMain.handle('app:get-initial-state', async () => {
    const providers = await detectProviders();
    lastProviders = providers;
    const settings = db.getAllSettings();

    let provider = settings.provider;
    if (!provider || !providers.some((p) => p.id === provider && p.available)) {
      const firstReal = providers.find((p) => p.available && p.id !== 'demo');
      provider = firstReal ? firstReal.id : 'demo';
    }

    const activeProvider = providers.find((p) => p.id === provider);
    let model = settings.model;
    if (!model || !activeProvider?.models.some((m) => m.id === model)) {
      model = activeProvider?.models?.[0]?.id || 'default';
    }

    const effort = ['low', 'medium', 'high'].includes(settings.effort) ? settings.effort : 'medium';
    const mode = settings.mode === 'ask' ? 'ask' : 'edit';

    // No implicit project: the user has to choose where the agent may work.
    const projectPath = isUsableDir(settings.project_path) ? path.resolve(settings.project_path) : '';
    const recentProjects = db.getRecentProjects().filter(isUsableDir);
    const scopes = listScopes(projectPath);
    const scopePath = scopes.includes(settings.scope_path) ? settings.scope_path : '';

    let sessions = db.listSessions(40);
    let activeSessionId = settings.active_session_id;
    if (sessions.length === 0) {
      const created = db.createSession({ title: 'New chat', project_path: projectPath, provider, model });
      sessions = [created];
      activeSessionId = created.id;
      db.setSetting('active_session_id', activeSessionId);
    } else if (!activeSessionId || !sessions.some((s) => s.id === activeSessionId)) {
      activeSessionId = sessions[0].id;
      db.setSetting('active_session_id', activeSessionId);
    }

    return {
      providers,
      settings: {
        provider,
        model,
        effort,
        mode,
        sound_enabled: settings.sound_enabled !== false,
        chat_open: Boolean(settings.chat_open),
        settings_open: Boolean(settings.settings_open),
        mcp_on: settings.mcp_on && typeof settings.mcp_on === 'object' ? settings.mcp_on : {},
        project_path: projectPath,
        scope_path: scopePath,
        active_session_id: activeSessionId,
        layout_flipped: layoutFlipped
      },
      recentProjects,
      scopes,
      sessions,
      messages: db.getMessages(activeSessionId, 80),
      jobs: getJobsSnapshot()
    };
  });

  ipcMain.handle('app:save-settings', (_event, partial) => {
    if (partial && typeof partial === 'object') {
      for (const [k, v] of Object.entries(partial)) db.setSetting(k, v);
    }
    return true;
  });

  ipcMain.handle('ai:detect-providers', async () => {
    lastProviders = await detectProviders();
    return lastProviders;
  });

  // Project + scope -------------------------------------------------------
  const applyProject = (chosen) => {
    const recentProjects = db.addRecentProject(chosen);
    db.setSetting('scope_path', '');
    const scopes = listScopes(chosen);
    emitLogToRenderer({ jobId: 0, level: 'scope', text: `project ${chosen}`, time: Date.now() });
    return { projectPath: chosen, recentProjects, scopes };
  };

  ipcMain.handle('project:pick-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose project folder',
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
    return { canceled: false, ...applyProject(path.resolve(res.filePaths[0])) };
  });

  ipcMain.handle('project:set-folder', (_event, folderPath) => {
    if (!isUsableDir(folderPath)) return { error: 'Folder not found' };
    return applyProject(path.resolve(folderPath));
  });

  ipcMain.handle('project:set-scope', (_event, { projectPath, scopePath }) => {
    const ws = resolveWorkspace(projectPath, scopePath);
    db.setSetting('scope_path', ws.scope);
    emitLogToRenderer({
      jobId: 0,
      level: 'scope',
      text: `scope ${ws.scope || '(whole project)'}`,
      time: Date.now()
    });
    return { scopePath: ws.scope };
  });

  // Sessions & history ----------------------------------------------------
  ipcMain.handle('sessions:list', () => db.listSessions(40));

  ipcMain.handle('sessions:create', (_event, opts = {}) => {
    const session = db.createSession(opts);
    db.setSetting('active_session_id', session.id);
    return { session, sessions: db.listSessions(40) };
  });

  ipcMain.handle('sessions:select', (_event, sessionId) => {
    db.setSetting('active_session_id', sessionId);
    return { sessionId, messages: db.getMessages(sessionId, 80) };
  });

  ipcMain.handle('sessions:delete', (_event, sessionId) => {
    db.deleteSession(sessionId);
    let sessions = db.listSessions(40);
    if (sessions.length === 0) {
      sessions = [db.createSession({ title: 'New chat', project_path: db.getSetting('project_path', '') })];
    }
    const activeSessionId = sessions[0].id;
    db.setSetting('active_session_id', activeSessionId);
    return { sessions, activeSessionId, messages: db.getMessages(activeSessionId, 80) };
  });

  ipcMain.handle('chat:clear-history', (_event, sessionId) => {
    db.clearMessages(sessionId);
    return true;
  });

  // Jobs ------------------------------------------------------------------
  ipcMain.handle('jobs:list', () => getJobsSnapshot());
  ipcMain.handle('jobs:cancel', (_event, jobId) => cancelJob(jobId, emitLogToRenderer, emitJobsToRenderer));

  // Chat ------------------------------------------------------------------
  const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string').slice(0, 100) : []);

  ipcMain.handle(
    'ai:send-message',
    async (_event, { text, provider, model, effort, mode, attachments, mcpOn, mcpAll, projectPath, scopePath, sessionId }) => {
      const cleanText = String(text || '').trim();
      if (!cleanText) return { error: 'Empty message' };

      const historyBefore = db.getMessages(sessionId, 12);
      const isFirstMessage = historyBefore.length === 0;

      const files = describeFiles(attachments);
      const userMsg = db.addMessage({
        session_id: sessionId,
        role: 'user',
        content: files.length ? `${cleanText}\n\nAttached: ${files.map((f) => f.name).join(', ')}` : cleanText,
        provider,
        model,
        effort
      });

      if (isFirstMessage && sessionId) {
        db.updateSession(sessionId, {
          title: cleanText.length > 30 ? `${cleanText.slice(0, 30)}…` : cleanText,
          project_path: projectPath,
          provider,
          model
        });
      }

      const providerInfo = lastProviders.find((p) => p.id === provider) || null;

      try {
        // "/name args" becomes the command's or skill's text; the chat keeps
        // what the user typed.
        const expanded = tools.expandSlash(cleanText, projectPath);
        if (expanded.used) emitLogToRenderer({ jobId: 0, level: 'info', text: `${expanded.used.kind} /${expanded.used.name}`, time: Date.now() });
        const aiRes = await askAI({
          provider,
          model,
          effort,
          projectPath,
          scopePath,
          text: expanded.text,
          sessionId,
          title: cleanText,
          mcpOn: names(mcpOn),
          mcpAll: names(mcpAll),
          history: historyBefore,
          providerInfo,
          mode: mode === 'ask' ? 'ask' : 'edit',
          attachments: files.map((f) => f.path),
          onLog: emitLogToRenderer,
          onJobsChange: emitJobsToRenderer
        });

        const assistantMsg = db.addMessage({
          session_id: sessionId,
          role: 'assistant',
          content: aiRes.reply,
          emotion: aiRes.emotion,
          effect: aiRes.effect,
          provider,
          model,
          effort,
          changes: aiRes.changes
        });
        notifyIfHidden('Mochi finished', aiRes.reply);
        return { userMsg, assistantMsg, sessions: db.listSessions(40) };
      } catch (err) {
        const assistantMsg = db.addMessage({
          session_id: sessionId,
          role: 'assistant',
          content: `${provider} failed: ${err.message || err}`,
          emotion: 'confused',
          effect: 'question',
          provider,
          model,
          effort,
          changes: err.changes || null
        });
        notifyIfHidden('Mochi could not finish', err.message || String(err));
        return { userMsg, assistantMsg, sessions: db.listSessions(40), error: err.message };
      }
    }
  );

  ipcMain.handle('shell:open-external', async (_event, url) => {
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch {
      return false;
    }
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return false;
    await shell.openExternal(parsed.toString());
    return true;
  });

  // MCP servers, skills and custom commands -------------------------------------
  ipcMain.handle('tools:list', (_event, { provider, projectPath } = {}) => {
    try {
      return tools.listTools(provider, isUsableDir(projectPath) ? projectPath : null);
    } catch (err) {
      return { mcp: [], skills: [], commands: [], error: err.message };
    }
  });

  // Files given to the agent as context --------------------------------------
  const describeFiles = (paths) =>
    (Array.isArray(paths) ? paths : [])
      .slice(0, 20)
      .map((p) => {
        try {
          const st = fs.statSync(p);
          return st.isFile() ? { path: path.resolve(p), name: path.basename(p), size: st.size } : null;
        } catch {
          return null;
        }
      })
      .filter(Boolean);

  ipcMain.handle('files:pick', async () => {
    const res = await dialog.showOpenDialog(mainWindow, { title: 'Add files', properties: ['openFile', 'multiSelections'] });
    return res.canceled ? [] : describeFiles(res.filePaths);
  });
  ipcMain.handle('files:describe', (_event, paths) => describeFiles(paths));

  // Changed files: diff and undo -------------------------------------------
  const changesOf = (messageId) => {
    const msg = db.getMessage(messageId);
    if (!msg?.changes?.files?.length) throw new Error('No recorded changes for this reply');
    return msg;
  };

  ipcMain.handle('changes:diff', async (_event, { messageId, file }) => {
    try {
      const { changes } = changesOf(messageId);
      if (!changes.files.some((f) => f.path === file)) return { error: 'Unknown file' };
      const diff = await snapshots.fileDiff(changes.root, changes.before, changes.after, file);
      return { diff };
    } catch (err) {
      return { error: err.message };
    }
  });

  // Reverts one file or all of them. A file edited again since the job is
  // reported as a conflict and left alone unless `force` is set.
  ipcMain.handle('changes:revert', async (_event, { messageId, files, force = false }) => {
    try {
      const msg = changesOf(messageId);
      const { changes } = msg;
      const wanted = files === 'all' ? changes.files.filter((f) => !f.reverted && f.revertible !== false) : changes.files.filter((f) => files.includes(f.path));
      const result = { reverted: [], conflicts: [], errors: [] };
      for (const f of wanted) {
        try {
          const r = await snapshots.revertFile(changes.root, changes.before, changes.after, f.path, { force });
          if (r.conflict) result.conflicts.push(f.path);
          else {
            f.reverted = true;
            result.reverted.push(f.path);
          }
        } catch (err) {
          result.errors.push({ path: f.path, message: err.message });
        }
      }
      db.updateMessageChanges(msg.id, changes);
      emitLogToRenderer({ jobId: 0, level: 'warn', text: `reverted ${result.reverted.length} file(s)`, time: Date.now() });
      return { ...result, changes };
    } catch (err) {
      return { error: err.message };
    }
  });

  // Window ----------------------------------------------------------------
  ipcMain.on('window:set-ignore-mouse', (_event, ignore) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (ignore) mainWindow.setIgnoreMouseEvents(true, { forward: true });
    else mainWindow.setIgnoreMouseEvents(false);
  });

  ipcMain.handle('window:get-position', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { x: 0, y: 0 };
    const [x, y] = mainWindow.getPosition();
    return { x, y };
  });

  // Moving with setBounds and the intended size, not setPosition: on Windows
  // setPosition lets the size drift when the window crosses displays with
  // different scaling.
  ipcMain.on('window:set-position', (_event, { x, y }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBounds(exactBounds(x, y, curHeight || mainWindow.getBounds().height), false);
  });

  // Called when a drag ends: keep the window on screen and flip the layout if
  // the slime was dropped too close to the top edge.
  ipcMain.handle('window:save-position', (_event, { x, y }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBounds(exactBounds(x, y, curHeight || mainWindow.getBounds().height), false);
    }
    return settleWindow();
  });

  ipcMain.handle('window:reset-position', () => resetWindowPosition());

  // Resizing the chat: the window grows or shrinks around the slime, which
  // stays where it is. A value left out is unchanged, null goes back to the
  // default size.
  const sizeInfo = (next) => ({
    chatHeight: userChatHeight,
    chatWidth: userChatWidth,
    windowHeight: next ? next.height : curHeight,
    windowWidth: next ? next.width : curWidth,
    flipped: next ? next.flipped : layoutFlipped,
    minHeight: MIN_CHAT_HEIGHT,
    maxHeight: maxChatHeight(),
    minWidth: WINDOW_WIDTH - CHAT_SIDE,
    maxWidth: maxChatWidth(),
    defaultHeight: windowHeight() - CHAT_EXTRA,
    defaultWidth: WINDOW_WIDTH - CHAT_SIDE
  });

  ipcMain.handle('window:set-chat-size', (_event, { chatHeight, chatWidth, commit = false } = {}) => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
    if (chatHeight !== undefined) userChatHeight = num(chatHeight);
    if (chatWidth !== undefined) userChatWidth = num(chatWidth);
    const b = mainWindow.getBounds();
    const next = resolveLayout(b.x, b.y, layoutFlipped, curHeight || b.height, !commit, curWidth);
    curHeight = next.height;
    curWidth = next.width;
    mainWindow.setBounds(exactBounds(next.x, next.y, next.height, next.width), false);
    if (commit) {
      setLayoutFlipped(next.flipped);
      db.setSetting('chat_height', userChatHeight);
      db.setSetting('chat_width', userChatWidth);
      db.setSetting('window_x', next.x);
      db.setSetting('window_y', next.y);
      db.setSetting('window_h', next.height);
      db.setSetting('window_w', next.width);
    }
    return sizeInfo(next);
  });

  ipcMain.handle('window:get-chat-limits', () => sizeInfo(null));
}

// Only one Mochi at a time: two copies would overwrite each other's database.
// Starting it again shows the running one instead.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    setPetVisible(true, { openChat: true });
  });
  app.whenReady().then(startApp);
}

async function startApp() {
  await db.init(path.join(app.getPath('userData'), 'slime-pet.sqlite'));
  const savedChatH = db.getSetting('chat_height', null);
  const savedChatW = db.getSetting('chat_width', null);
  if (typeof savedChatH === 'number') userChatHeight = savedChatH;
  if (typeof savedChatW === 'number') userChatWidth = savedChatW;
  snapshots.init(app.getPath('userData'));
  petVisible = db.getSetting('pet_visible', true) !== false;
  registerIpc();
  createWindow();
  createTray();
  // Show or hide Mochi from anywhere. If another app already owns the
  // shortcut, the tray still works.
  try {
    globalShortcut.register(HOTKEY, () => setPetVisible(!petVisible, { openChat: !petVisible }));
  } catch {}

  // Monitors added, removed or rescaled: pull the pet back on screen.
  let resettleTimer = null;
  const resettle = () => {
    clearTimeout(resettleTimer);
    resettleTimer = setTimeout(settleWindow, 300);
  };
  screen.on('display-added', resettle);
  screen.on('display-removed', resettle);
  screen.on('display-metrics-changed', resettle);
}

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
