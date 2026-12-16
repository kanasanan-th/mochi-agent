import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import './styles.css';

import { SlimeScene } from './slime3d.js';
import { soundEngine } from './sound.js';
import { hydrateIcons, iconSvg } from './icons.js';
import { renderMarkdown, decorateCodeBlocks } from './markdown.js';
import { createChangesUI } from './changes.js';

const api = window.slimeAPI;
const $ = (id) => document.getElementById(id);

const els = {
  chatPanel: $('chat-panel'),
  chatMessages: $('chat-messages'),
  chatForm: $('chat-form'),
  composerForm: $('chat-form'),
  chatInput: $('chat-input'),
  btnSend: $('btn-send'),
  btnClose: $('btn-close'),
  btnSound: $('btn-sound'),
  soundIcon: $('sound-icon'),
  btnRefreshCli: $('btn-refresh-cli'),
  btnNewSession: $('btn-new-session'),
  btnHistoryNew: $('btn-history-new'),

  btnBack: $('btn-back'),
  btnTabHistory: $('btn-tab-history'),
  viewTitle: $('view-title'),
  avatar: $('avatar'),
  jobsChip: $('jobs-chip'),
  chatUnread: $('chat-unread'),
  btnPlus: $('btn-plus'),
  plusMenu: $('plus-menu'),
  btnMode: $('btn-mode'),
  modeMenu: $('mode-menu'),
  attachments: $('attachments'),
  btnTools: $('btn-tools'),
  slimeBadge: $('slime-badge'),
  workPill: $('work-pill'),
  minis: $('minis'),
  toolsMenu: $('tools-menu'),
  slashMenu: $('slash-menu'),

  viewChat: $('view-chat'),
  viewJobs: $('view-jobs'),
  viewHistory: $('view-history'),

  btnPickFolder: $('btn-pick-folder'),

  liveTicker: $('live-ticker'),
  liveTickerText: $('live-ticker-text'),
  btnTickerLogs: $('btn-ticker-logs'),
  btnTickerStop: $('btn-ticker-stop'),

  jobsList: $('jobs-list'),
  jobsSummary: $('jobs-summary'),
  liveLogList: $('live-log-list'),
  btnClearLogs: $('btn-clear-logs'),
  sessionsList: $('sessions-list'),

  statusDot: $('status-dot'),
  statusLabel: $('status-label'),
  slimeZone: $('slime-zone'),
  slimeCanvas: $('slime-canvas'),
  speechToast: $('speech-toast'),
  effortMeter: $('effort-meter')
};

const dd = {
  project: { root: $('dd-project'), btn: $('dd-project-btn'), val: $('dd-project-val'), menu: $('dd-project-menu') },
  scope: { root: $('dd-scope'), btn: $('dd-scope-btn'), val: $('dd-scope-val'), menu: $('dd-scope-menu') },
  provider: { root: $('dd-provider'), btn: $('dd-provider-btn'), val: $('dd-provider-val'), menu: $('dd-provider-menu') },
  model: { root: $('dd-model'), btn: $('dd-model-btn'), val: $('dd-model-val'), menu: $('dd-model-menu') },
  effort: { root: $('dd-effort'), btn: $('dd-effort-btn'), val: $('dd-effort-val'), menu: $('dd-effort-menu') }
};

const STATUS_COLORS = {
  idle: '#8fd0f4',
  dragging: '#9fdcf8',
  thinking: '#a3b9f1',
  thinking_high: '#ffcf6a',
  happy: '#8fe0d6',
  excited: '#ffe09a',
  confused: '#c0b2f2',
  error: '#f0857a'
};

const EFFORT_OPTIONS = [
  { id: 'low', label: 'Low', level: 1, hint: 'fast' },
  { id: 'medium', label: 'Medium', level: 2, hint: 'balanced' },
  { id: 'high', label: 'High', level: 3, hint: 'thorough' }
];

const LOG_TAGS = {
  start: 'job',
  run: 'run',
  scope: 'scope',
  info: 'info',
  diag: 'cli',
  out: 'out',
  ok: 'ok',
  err: 'error',
  warn: 'warn'
};

let providers = [];
let recentProjects = [];
let scopes = [''];
let sessions = [];
let jobs = [];
let liveLogs = [];
let activeTab = 'chat';
let settings = {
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
};
let isBusy = false;
let toastTimer = null;
let openDropdown = null;
let cancelTypewriter = null;

const slime = new SlimeScene(els.slimeCanvas);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function folderName(p) {
  if (!p) return '';
  const parts = String(p).replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function fmtTime(ts) {
  return new Date(ts || Date.now()).toLocaleTimeString('en-GB', { hour12: false });
}

function fmtDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function currentProvider() {
  return providers.find((p) => p.id === settings.provider) || providers[0];
}

function modelLabel(provider, id) {
  const m = provider?.models?.find((x) => x.id === id);
  return m ? m.label : id;
}

function setVisualStatus(state, effort = settings.effort) {
  const key = state === 'thinking' && effort === 'high' ? 'thinking_high' : state;
  els.statusDot.style.background = STATUS_COLORS[key] || STATUS_COLORS.idle;
  const labels = { idle: 'Ready', dragging: 'Moving', happy: 'Done', excited: 'Done', confused: 'Needs a look', error: 'Failed' };
  els.statusLabel.textContent = state === 'thinking' ? `Working · ${effort}` : labels[state] || state;
}

function switchTab(tab) {
  activeTab = tab;
  els.chatPanel.dataset.tab = tab;
  els.viewChat.classList.toggle('hidden', tab !== 'chat');
  els.viewJobs.classList.toggle('hidden', tab !== 'jobs');
  els.viewHistory.classList.toggle('hidden', tab !== 'history');
  // Chat is the home view; Jobs and Chats open on top of it with a back arrow.
  els.btnBack.classList.toggle('hidden', tab === 'chat');
  els.avatar.classList.toggle('hidden', tab !== 'chat');
  els.btnTabHistory.classList.toggle('hidden', tab !== 'chat');
  els.viewTitle.textContent = tab === 'jobs' ? 'Jobs' : tab === 'history' ? 'Chats' : 'Mochi';
  els.composerForm.classList.toggle('hidden', tab !== 'chat');
  closePopups();
  if (tab === 'chat') setUnread(0);
  if (tab === 'jobs') {
    renderJobs();
    renderLiveLogs();
  }
  if (tab === 'history') renderSessions();
}

// ---------------------------------------------------------------------------
// Settings summary: the project / CLI / model / effort rows fold into one line
// so the chat gets the room. They stay open while no project is chosen.
// ---------------------------------------------------------------------------
const settingsRows = $('settings-rows');
const settingsSummary = $('settings-summary');
let settingsOpen = false;
let summaryQueued = false;

function queueSettingsSummary() {
  if (summaryQueued) return;
  summaryQueued = true;
  queueMicrotask(() => {
    summaryQueued = false;
    renderSettingsSummary();
  });
}

function renderSettingsSummary() {
  const p = currentProvider();
  const where = settings.project_path
    ? `${esc(folderName(settings.project_path))}${settings.scope_path ? ' / ' + esc(settings.scope_path) : ''}`
    : '<span class="muted">No project</span>';
  const effort = EFFORT_OPTIONS.find((e) => e.id === settings.effort)?.label || settings.effort;
  $('settings-summary-text').innerHTML =
    `${where} <span class="muted">·</span> ${settings.mode === 'ask' ? 'Ask' : 'Edit'} <span class="muted">·</span> ` +
    `${esc(p?.name || '-')} <span class="muted">·</span> ` +
    `${esc(modelLabel(p, settings.model))} <span class="muted">·</span> ${esc(effort)}`;
  const open = settingsOpen || !settings.project_path;
  settingsRows.classList.toggle('hidden', !open);
  settingsSummary.classList.toggle('open', open);
}

function setSettingsOpen(open) {
  settingsOpen = open;
  if (!open) closeAllDropdowns();
  renderSettingsSummary();
  api.saveSettings({ settings_open: open });
}

settingsSummary.addEventListener('click', () => {
  soundEngine.playTypePop();
  setSettingsOpen(!(settingsOpen || !settings.project_path));
});

// Replies that arrived while the Chat tab was not on screen.
let unreadCount = 0;
function setUnread(n) {
  unreadCount = n;
  els.chatUnread.textContent = String(n);
  els.chatUnread.classList.toggle('hidden', n === 0);
  updateSlimeBadge();
}

// The same count on the slime itself, while the chat is minimised.
function updateSlimeBadge() {
  const show = unreadCount > 0 && !settings.chat_open;
  els.slimeBadge.classList.toggle('hidden', !show);
  if (show) els.slimeBadge.textContent = String(unreadCount);
}

// ---------------------------------------------------------------------------
// Dropdowns
// ---------------------------------------------------------------------------
function closeAllDropdowns() {
  for (const d of Object.values(dd)) {
    d.root.classList.remove('open');
    d.menu.classList.add('hidden');
  }
  openDropdown = null;
}

function toggleDropdown(d) {
  const wasOpen = d.root.classList.contains('open');
  closeAllDropdowns();
  if (!wasOpen) {
    d.root.classList.add('open');
    d.menu.classList.remove('hidden');
    openDropdown = d.root;
  }
}

for (const d of Object.values(dd)) {
  d.btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleDropdown(d);
  });
}

document.addEventListener('click', (e) => {
  if (openDropdown && !openDropdown.contains(e.target)) closeAllDropdowns();
});

function addItem(menu, { html, selected = false, disabled = false, title = '', onPick }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `dd-item${selected ? ' selected' : ''}`;
  btn.disabled = disabled;
  if (title) btn.title = title;
  btn.innerHTML = html;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onPick?.();
    closeAllDropdowns();
  });
  menu.appendChild(btn);
}

function renderProjectDropdown() {
  queueSettingsSummary();
  const { val, menu, btn } = dd.project;
  val.textContent = settings.project_path ? folderName(settings.project_path) : 'No project';
  btn.title = settings.project_path || 'Choose a project folder first';
  menu.innerHTML = '';

  if (recentProjects.length === 0) {
    addItem(menu, { html: '<span class="dd-left">Use "Open" to pick a folder</span>', disabled: true });
  }
  for (const p of recentProjects) {
    addItem(menu, {
      html: `<span class="dd-left">${esc(folderName(p))}</span><small>${esc(p)}</small>`,
      selected: p === settings.project_path,
      title: p,
      onPick: async () => {
        const res = await api.setProjectFolder(p);
        if (res && !res.error) applyProject(res);
      }
    });
  }
}

function applyProject(res) {
  settings.project_path = res.projectPath;
  settings.scope_path = '';
  recentProjects = res.recentProjects || recentProjects;
  scopes = res.scopes || [''];
  renderProjectDropdown();
  renderScopeDropdown();
  refreshTools();
  soundEngine.playTypePop();
}

function renderScopeDropdown() {
  queueSettingsSummary();
  const { val, menu, btn } = dd.scope;
  const hasProject = Boolean(settings.project_path);
  btn.disabled = !hasProject;
  btn.style.opacity = hasProject ? '1' : '0.5';
  val.textContent = settings.scope_path ? settings.scope_path : '/ (all)';
  btn.title = hasProject
    ? `Agent works only in: ${settings.project_path}${settings.scope_path ? '/' + settings.scope_path : ''}`
    : 'Choose a project first';
  menu.innerHTML = '';

  for (const s of scopes) {
    addItem(menu, {
      html: `<span class="dd-left">${s ? esc(s) : '/ (whole project)'}</span>`,
      selected: s === settings.scope_path,
      onPick: async () => {
        const res = await api.setProjectScope({ projectPath: settings.project_path, scopePath: s });
        settings.scope_path = res.scopePath;
        renderScopeDropdown();
        soundEngine.playTypePop();
      }
    });
  }
}

els.btnPickFolder.addEventListener('click', async () => {
  closeAllDropdowns();
  soundEngine.playClick();
  const res = await api.pickProjectFolder();
  if (res && !res.canceled) applyProject(res);
});

function renderProviderDropdown() {
  queueSettingsSummary();
  const { val, menu } = dd.provider;
  const active = currentProvider();
  val.textContent = active ? active.name : '-';
  menu.innerHTML = '';

  for (const p of providers) {
    addItem(menu, {
      html: `<span class="dd-left"><span class="dd-dot ${p.available ? 'on' : 'off'}"></span>${esc(p.name)}</span>${
        p.available ? '' : '<small>not found</small>'
      }`,
      selected: p.id === settings.provider,
      disabled: !p.available,
      onPick: () => {
        settings.provider = p.id;
        const first = p.models?.[0]?.id || 'default';
        settings.model = p.models?.some((m) => m.id === settings.model) ? settings.model : first;
        renderProviderDropdown();
        renderModelDropdown();
        api.saveSettings({ provider: settings.provider, model: settings.model });
        refreshTools();
        soundEngine.playTypePop();
      }
    });
  }
}

function renderModelDropdown() {
  queueSettingsSummary();
  const { val, menu } = dd.model;
  const active = currentProvider();
  const list = active?.models?.length ? active.models : [{ id: 'default', label: 'Default' }];
  if (!list.some((m) => m.id === settings.model)) settings.model = list[0].id;

  val.textContent = modelLabel(active, settings.model);
  menu.innerHTML = '';

  for (const m of list) {
    const sub = m.label !== m.id ? `<small>${esc(m.id)}</small>` : '';
    addItem(menu, {
      html: `<span class="dd-left">${esc(m.label)}</span>${sub}`,
      selected: m.id === settings.model,
      onPick: () => {
        settings.model = m.id;
        renderModelDropdown();
        api.saveSettings({ model: settings.model });
        soundEngine.playTypePop();
      }
    });
  }
}

function renderEffortDropdown() {
  queueSettingsSummary();
  const { val, menu } = dd.effort;
  const current = EFFORT_OPTIONS.find((e) => e.id === settings.effort) || EFFORT_OPTIONS[1];
  val.textContent = current.label;
  [...els.effortMeter.children].forEach((bar, i) => bar.classList.toggle('on', i < current.level));
  menu.innerHTML = '';

  for (const opt of EFFORT_OPTIONS) {
    addItem(menu, {
      html: `<span class="dd-left">${opt.label}</span><small>${opt.hint}</small>`,
      selected: opt.id === settings.effort,
      onPick: () => {
        settings.effort = opt.id;
        renderEffortDropdown();
        api.saveSettings({ effort: settings.effort });
        soundEngine.playTypePop();
        if (opt.id === 'high') {
          slime.emitParticles('runes', 1);
          slime.triggerBounce(0.2, 1.2);
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Jobs + activity log
// ---------------------------------------------------------------------------
function renderJobs() {
  const running = jobs.filter((j) => j.status === 'running');
  syncMinis();
  updateWorkPill();
  els.jobsSummary.textContent = `${running.length} running · ${jobs.length} total`;

  if (running.length > 0) {
    els.jobsChip.textContent = `${running.length} job${running.length === 1 ? '' : 's'} running`;
    els.jobsChip.classList.toggle('hidden', activeTab === 'jobs');
    els.liveTicker.classList.remove('hidden');
    els.liveTickerText.textContent = running[0].lastLog || `Running ${running[0].provider}`;
  } else {
    els.jobsChip.classList.add('hidden');
    els.liveTicker.classList.add('hidden');
  }

  els.jobsList.innerHTML = '';
  if (jobs.length === 0) {
    els.jobsList.innerHTML = '<div class="muted" style="padding:6px 4px">No jobs yet. They appear here while an agent is working.</div>';
    return;
  }

  const mmss = (ms) => {
    const t = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  const modeTag = (j) => (j.mode ? `<span class="mode-tag ${j.mode === 'ask' ? 'ask' : 'edit'}">${j.mode === 'ask' ? 'Ask' : 'Edit'}</span>` : '');

  const finished = jobs.filter((j) => j.status !== 'running');

  for (const j of running) {
    const where = j.projectPath ? `${folderName(j.projectPath)}${j.scope ? ' / ' + j.scope : ''}` : 'no project';
    const card = document.createElement('div');
    card.className = 'job-card running';
    card.innerHTML = `
      <div class="job-top">
        <div class="job-info">
          <div class="job-title">${esc(j.title)}</div>
          <div class="job-sub">${esc(j.provider)} · ${esc(j.model)} · ${esc(j.effort)} ${modeTag(j)} · ${esc(where)}</div>
        </div>
      </div>
      <div class="bar"><div class="bar-fill"></div></div>
      <div class="job-step"><span class="mono">${esc(j.lastLog || '')}</span><span>${mmss(Date.now() - j.startedAt)}</span></div>
    `;
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'btn mini danger';
    stop.title = 'Stop this job';
    stop.innerHTML = `${iconSvg('stop', 12)}Stop`;
    stop.addEventListener('click', () => api.cancelJob(j.id));
    card.querySelector('.job-top').appendChild(stop);
    els.jobsList.appendChild(card);
  }

  if (finished.length && running.length) {
    const h = document.createElement('div');
    h.className = 'list-label';
    h.textContent = 'Earlier';
    els.jobsList.appendChild(h);
  }

  for (const j of finished) {
    const row = document.createElement('div');
    row.className = `job-row ${j.status}`;
    const secs = j.endedAt ? Math.round((j.endedAt - j.startedAt) / 1000) : 0;
    const dur = secs >= 60 ? mmss(secs * 1000) : `${secs}s`;
    const meta =
      j.status === 'error'
        ? `failed · ${dur}`
        : j.status === 'cancelled'
        ? `stopped · ${dur}`
        : `${dur}${j.filesChanged ? ` · ${j.filesChanged} file${j.filesChanged === 1 ? '' : 's'}` : ''}`;
    row.innerHTML = `<span class="job-dot ${j.status}"></span><span class="job-title">${esc(j.title)}</span><span class="job-meta">${esc(meta)}</span>`;
    const target = j.sessionId && sessions.find((s) => s.id === j.sessionId);
    if (target) {
      row.classList.add('link');
      row.title = 'Open this chat';
      row.addEventListener('click', async () => {
        soundEngine.playTypePop();
        await openSession(j.sessionId);
      });
    }
    els.jobsList.appendChild(row);
  }
  if (activeTab === 'history') renderSessions();
}

function logRow(entry) {
  const row = document.createElement('div');
  row.className = `log-line ${entry.level || 'info'}`;
  row.innerHTML = `<span class="log-time">${fmtTime(entry.time)}</span><span class="log-tag">${
    LOG_TAGS[entry.level] || 'info'
  }</span><span class="log-text">${esc(entry.text)}</span>`;
  return row;
}

function renderLiveLogs() {
  els.liveLogList.innerHTML = '';
  if (liveLogs.length === 0) {
    els.liveLogList.innerHTML = '<div class="log-line diag"><span class="log-text">Waiting for a task. Agent activity streams here.</span></div>';
    return;
  }
  for (const entry of liveLogs) els.liveLogList.appendChild(logRow(entry));
  els.liveLogList.scrollTop = els.liveLogList.scrollHeight;
}

els.btnClearLogs.addEventListener('click', () => {
  liveLogs = [];
  renderLiveLogs();
});

els.btnTickerLogs.addEventListener('click', () => switchTab('jobs'));
els.btnTickerStop.addEventListener('click', () => {
  const running = jobs.find((j) => j.status === 'running');
  if (running) api.cancelJob(running.id);
});

api.onAgentLog((entry) => {
  liveLogs.push(entry);
  if (liveLogs.length > 200) liveLogs.shift();
  els.liveTickerText.textContent = entry.text;
  if (activeTab === 'jobs') {
    if (liveLogs.length === 1) els.liveLogList.innerHTML = '';
    els.liveLogList.appendChild(logRow(entry));
    els.liveLogList.scrollTop = els.liveLogList.scrollHeight;
  }
});

api.onAgentJobs((updated) => {
  jobs = updated || [];
  renderJobs();
});

setInterval(() => {
  if (activeTab === 'jobs' && jobs.some((j) => j.status === 'running')) renderJobs();
  updateWorkPill();
}, 1000);

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
let chatQuery = '';

function renderSessions() {
  els.sessionsList.innerHTML = '';
  if (!sessions.length) {
    els.sessionsList.innerHTML = '<div class="empty-state">No saved chats yet.</div>';
    return;
  }

  const q = chatQuery.trim().toLowerCase();
  const shown = sessions.filter(
    (s) => !q || `${s.title || ''} ${s.project_path ? folderName(s.project_path) : 'no project'}`.toLowerCase().includes(q)
  );
  if (!shown.length) {
    els.sessionsList.innerHTML = '<div class="empty-state">No chats match your search.</div>';
    return;
  }

  // Chats are listed newest first; a project's group sits where its newest chat is.
  const groups = new Map();
  for (const s of shown) {
    const key = s.project_path || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }

  for (const [project, list] of groups) {
    const head = document.createElement('div');
    head.className = 'group-head';
    head.innerHTML = project ? `${iconSvg('folder', 13)}<span>${esc(folderName(project))}</span>` : '<span>No project</span>';
    head.title = project || '';
    els.sessionsList.appendChild(head);

    for (const s of list) {
      const card = document.createElement('div');
      card.className = `session-card${s.id === settings.active_session_id ? ' active' : ''}`;
      const isRunning = jobs.some((j) => j.sessionId === s.id && j.status === 'running');
      const bits = [`${s.message_count || 0} message${s.message_count === 1 ? '' : 's'}`];
      if (s.files_changed) bits.push(`${s.files_changed} file${s.files_changed === 1 ? '' : 's'} changed`);
      bits.push(fmtDate(s.updated_at));
      card.innerHTML = `
        <div class="session-info">
          <div class="session-title">${esc(s.title || 'Chat')}</div>
          <div class="session-meta">${esc(bits.join(' · '))}</div>
        </div>
        ${isRunning ? '<span class="run-tag"><i></i>running</span>' : ''}
      `;

      card.addEventListener('click', async () => {
        soundEngine.playTypePop();
        await openSession(s.id);
      });

      // Two-step delete: the first click arms the button, the second deletes.
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'session-del';
      del.title = 'Delete this chat';
      del.setAttribute('aria-label', `Delete chat ${s.title || ''}`);
      del.innerHTML = iconSvg('trash', 14);
      let armTimer = null;
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        soundEngine.playClick();
        if (!del.classList.contains('armed')) {
          del.classList.add('armed');
          del.textContent = 'Delete?';
          del.title = 'Click again to delete this chat for good';
          armTimer = setTimeout(() => {
            del.classList.remove('armed');
            del.innerHTML = iconSvg('trash', 14);
            del.title = 'Delete this chat';
          }, 3000);
          return;
        }
        clearTimeout(armTimer);
        const res = await api.deleteSession(s.id);
        sessions = res.sessions || [];
        settings.active_session_id = res.activeSessionId;
        renderMessages(res.messages || []);
        renderSessions();
      });

      card.appendChild(del);
      els.sessionsList.appendChild(card);
    }
  }
}

$('chat-search').addEventListener('input', (e) => {
  chatQuery = e.target.value;
  renderSessions();
});

// Opens a saved chat and brings back the project, CLI and model it used, so
// the agent keeps working in the same folder the chat is about.
async function openSession(sessionId) {
  const res = await api.selectSession(sessionId);
  settings.active_session_id = res.sessionId;
  renderMessages(res.messages || []);
  switchTab('chat');

  const s = sessions.find((x) => x.id === sessionId);
  if (!s) return;
  if (s.project_path && s.project_path !== settings.project_path) {
    const proj = await api.setProjectFolder(s.project_path);
    if (proj && !proj.error) applyProject(proj);
    else showNotice(`Project folder of this chat was not found: ${s.project_path}`);
  }
  const provider = providers.find((p) => p.id === s.provider && p.available);
  if (provider && provider.id !== settings.provider) {
    settings.provider = provider.id;
    settings.model = provider.models?.some((m) => m.id === s.model) ? s.model : provider.models?.[0]?.id || 'default';
    renderProviderDropdown();
    renderModelDropdown();
    api.saveSettings({ provider: settings.provider, model: settings.model });
    refreshTools();
  } else if (provider && provider.models?.some((m) => m.id === s.model) && s.model !== settings.model) {
    settings.model = s.model;
    renderModelDropdown();
    api.saveSettings({ model: settings.model });
  }
}

// One-line note in the chat that is not saved to history.
function showNotice(text, onClick = null) {
  els.chatMessages.querySelector('.empty-state')?.remove();
  const n = document.createElement(onClick ? 'button' : 'div');
  if (onClick) n.type = 'button';
  n.className = `chat-notice${onClick ? ' link' : ''}`;
  n.textContent = text;
  if (onClick) n.addEventListener('click', onClick);
  els.chatMessages.appendChild(n);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

async function newChat() {
  soundEngine.playClick();
  const res = await api.createSession({
    title: 'New chat',
    project_path: settings.project_path,
    provider: settings.provider,
    model: settings.model
  });
  sessions = res.sessions || [];
  settings.active_session_id = res.session.id;
  renderMessages([]);
  switchTab('chat');
  els.chatInput.focus();
}

els.btnNewSession.addEventListener('click', newChat);
els.btnHistoryNew.addEventListener('click', newChat);

// ---------------------------------------------------------------------------
// Chat rendering
// ---------------------------------------------------------------------------
function setChatOpen(open) {
  settings.chat_open = Boolean(open);
  closeAllDropdowns();
  closePopups();
  if (settings.chat_open) {
    els.chatPanel.classList.remove('hidden');
    hideToast();
    if (activeTab === 'chat') setUnread(0);
    setTimeout(() => els.chatInput.focus(), 60);
  } else {
    els.chatPanel.classList.add('hidden');
  }
  updateSlimeBadge();
  updateWorkPill();
  api.saveSettings({ chat_open: settings.chat_open });
}

function metaNode(msg) {
  const meta = document.createElement('div');
  meta.className = 'meta';
  // Emotion and effect only drive the slime's animation; they are not shown.
  const parts = [];
  if (msg.provider) {
    const m = msg.model && msg.model !== 'default' ? ` · ${esc(msg.model)}` : '';
    parts.push(`<span>${esc(msg.provider)}${m}</span>`);
  }
  meta.innerHTML = parts.join('');
  return meta;
}

function markTails() {
  const bubbles = [...els.chatMessages.querySelectorAll('.bubble')];
  bubbles.forEach((b, i) => {
    const next = bubbles[i + 1];
    const role = b.classList.contains('user') ? 'user' : 'assistant';
    const nextRole = next ? (next.classList.contains('user') ? 'user' : 'assistant') : null;
    b.classList.toggle('has-tail', nextRole !== role);
  });
}

// Long messages fold to this height; a toggle appears only when they overflow.
const COLLAPSE_PX = 240;

function fillBody(body, role, content) {
  if (role === 'assistant') {
    body.innerHTML = renderMarkdown(content);
    decorateCodeBlocks(body);
  } else {
    body.textContent = content;
  }
}

function makeCollapsible(bubble, body, startCollapsed) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'bubble-toggle hidden';
  body.after(toggle);

  const sync = () => {
    const collapsed = body.classList.contains('collapsed');
    toggle.innerHTML = `${collapsed ? 'Show more' : 'Show less'}<span class="chev${collapsed ? '' : ' up'}"></span>`;
  };
  const measure = () => {
    if (!body.isConnected || body.offsetParent === null) return;
    const long = body.scrollHeight > COLLAPSE_PX + 32;
    toggle.classList.toggle('hidden', !long);
    if (!long) body.classList.remove('collapsed');
    sync();
  };

  if (startCollapsed) body.classList.add('collapsed');
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const collapsing = !body.classList.contains('collapsed');
    body.classList.toggle('collapsed', collapsing);
    sync();
    soundEngine.playTypePop();
    if (collapsing) bubble.scrollIntoView({ block: 'nearest' });
  });

  new ResizeObserver(measure).observe(body);
  sync();
}

function bubbleNode(msg, { collapsed = true } = {}) {
  const div = document.createElement('div');
  div.className = `bubble ${msg.role}`;
  if (msg.id) div.dataset.msgId = String(msg.id);
  const body = document.createElement('div');
  body.className = `bubble-body${msg.role === 'assistant' ? ' md' : ''}`;
  fillBody(body, msg.role, msg.content);
  div.appendChild(body);
  makeCollapsible(div, body, collapsed);
  if (msg.role === 'assistant') {
    if (msg.changes?.files?.length) div.appendChild(changesUI.card(msg));
    div.appendChild(metaNode(msg));
  }
  return div;
}

// Files the agent changed: card under the reply, diff viewer, undo.
const changesUI = createChangesUI({
  api,
  panel: els.chatPanel,
  onSound: () => soundEngine.playTypePop(),
  onNotice: (text) => showNotice(text)
});

// ---------------------------------------------------------------------------
// Composer: + menu, permission mode, files given to Mochi
// ---------------------------------------------------------------------------
// Ask = read-only, Edit = the agent may change files (and every change can be
// reviewed and undone).
const modeBtn = els.btnMode;
function renderModeButton() {
  const ask = settings.mode === 'ask';
  modeBtn.innerHTML = `${iconSvg(ask ? 'eye' : 'edit', 13)}${ask ? 'Ask' : 'Edit'}<span class="chev"></span>`;
  modeBtn.classList.toggle('ask', ask);
  modeBtn.title = ask
    ? 'Ask mode: Mochi only reads and answers, it will not change files.'
    : 'Edit mode: Mochi may change files in the project; every change can be reviewed and undone.';
}

function setMode(mode) {
  settings.mode = mode;
  slime.setMode(mode);
  renderModeButton();
  queueSettingsSummary();
  api.saveSettings({ mode });
  soundEngine.playTypePop();
}

function closePopups() {
  for (const [menu, btn] of [[els.plusMenu, els.btnPlus], [els.modeMenu, els.btnMode], [els.toolsMenu, els.btnTools]]) {
    menu.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }
  closeSlash();
}
const popupOpen = () =>
  [els.plusMenu, els.modeMenu, els.toolsMenu, els.slashMenu].some((m) => !m.classList.contains('hidden'));

function togglePopup(menu, btn, render) {
  const wasHidden = menu.classList.contains('hidden');
  closeAllDropdowns();
  closePopups();
  if (wasHidden) {
    render();
    menu.classList.remove('hidden');
    btn.setAttribute('aria-expanded', 'true');
  }
}

function menuItem(parent, { icon, label, right, onPick, disabled = false, desc = null, selected = false }) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `mi${desc ? ' desc' : ''}${selected ? ' on' : ''}`;
  b.setAttribute('role', 'menuitem');
  b.disabled = disabled;
  const text = desc
    ? `<span class="t"><b>${esc(label)}</b><span>${esc(desc)}</span></span>`
    : `<span>${esc(label)}</span>`;
  b.innerHTML = `${icon ? iconSvg(icon, 15) : ''}${text}${right ? `<span class="r">${esc(right)}</span>` : ''}${
    selected ? `<span class="tick">${iconSvg('check', 14)}</span>` : ''
  }`;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    closePopups();
    onPick?.();
  });
  parent.appendChild(b);
}

function renderPlusMenu() {
  const m = els.plusMenu;
  m.innerHTML = '';
  menuItem(m, { icon: 'clip', label: 'Add files', right: 'Ctrl+U', onPick: addFilesFromDialog });
  menuItem(m, { icon: 'folder', label: 'Add folder', right: 'Project', onPick: () => els.btnPickFolder.click() });
  menuItem(m, { icon: 'slash', label: 'Slash commands', right: '/', onPick: () => setTimeout(startSlash, 0) });
  menuItem(m, {
    icon: 'tools',
    label: 'Tools',
    right: `${enabledMcpCount()} on ›`,
    onPick: () => setTimeout(() => togglePopup(els.toolsMenu, els.btnTools, renderToolsMenu), 0)
  });
  const sep = document.createElement('div');
  sep.className = 'sep';
  m.appendChild(sep);
  menuItem(m, {
    icon: 'shield',
    label: 'Permission mode',
    right: settings.mode === 'ask' ? 'Ask ›' : 'Edit ›',
    onPick: () => setTimeout(() => togglePopup(els.modeMenu, els.btnMode, renderModeMenu), 0)
  });
}

function renderModeMenu() {
  const m = els.modeMenu;
  m.innerHTML = '';
  const scope = settings.project_path
    ? `${folderName(settings.project_path)}${settings.scope_path ? ' / ' + settings.scope_path : ''}`
    : 'the selected project';
  const hd = document.createElement('div');
  hd.className = 'hd';
  hd.textContent = `WHAT MOCHI MAY DO IN ${scope.toUpperCase()}`;
  m.appendChild(hd);
  const pick = (mode) => () => setMode(mode);
  menuItem(m, { icon: 'eye', label: 'Ask', desc: 'Reads and answers. Never changes files.', selected: settings.mode === 'ask', onPick: pick('ask') });
  menuItem(m, {
    icon: 'edit',
    label: 'Edit',
    desc: 'Changes files inside the scope. Every change can be reviewed and undone.',
    selected: settings.mode !== 'ask',
    onPick: pick('edit')
  });
  menuItem(m, { icon: 'lock', label: 'Full access', desc: 'Also runs any command and network. Not offered yet.', disabled: true });
}

els.btnPlus.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePopup(els.plusMenu, els.btnPlus, renderPlusMenu);
});
els.btnMode.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePopup(els.modeMenu, els.btnMode, renderModeMenu);
});
document.addEventListener('click', (e) => {
  if (popupOpen() && !e.target.closest?.('.menu-anchor, .menu')) closePopups();
});

// ---------------------------------------------------------------------------
// Tools (MCP servers, skills) and slash commands
// ---------------------------------------------------------------------------
let toolsData = { mcp: [], skills: [], commands: [] };

// A server is on when the user switched it on here, or by default for CLIs that
// load their servers themselves (Codex). Claude Code runs Mochi's jobs in
// restricted mode, which loads none, so there a server is off until switched on.
const MCP_DEFAULT_ON = { codex: true };
const mcpIsOn = (m) => {
  if (m.configuredOff) return false;
  const chosen = settings.mcp_on?.[settings.provider]?.[m.name];
  return typeof chosen === 'boolean' ? chosen : Boolean(MCP_DEFAULT_ON[settings.provider]);
};
const enabledMcpNames = () => toolsData.mcp.filter(mcpIsOn).map((m) => m.name);
const enabledMcpCount = () => enabledMcpNames().length;

function renderToolsChip() {
  const hasAny = toolsData.mcp.length > 0 || toolsData.skills.length > 0;
  els.btnTools.classList.toggle('hidden', !hasAny);
  if (!hasAny) return;
  const n = enabledMcpCount();
  els.btnTools.innerHTML = `${iconSvg('tools', 13)}${toolsData.mcp.length ? (n ? `${n} tool${n === 1 ? '' : 's'}` : 'Tools') : 'Skills'}`;
  els.btnTools.title = 'MCP servers and skills available to Mochi';
}

async function refreshTools() {
  try {
    const res = await api.listTools(settings.provider, settings.project_path);
    toolsData = { mcp: res?.mcp || [], skills: res?.skills || [], commands: res?.commands || [] };
  } catch {
    toolsData = { mcp: [], skills: [], commands: [] };
  }
  renderToolsChip();
}

function setMcpOn(name, on) {
  const all = { ...(settings.mcp_on || {}) };
  all[settings.provider] = { ...(all[settings.provider] || {}), [name]: on };
  settings.mcp_on = all;
  api.saveSettings({ mcp_on: all });
  renderToolsChip();
  soundEngine.playTypePop();
}

function renderToolsMenu() {
  const m = els.toolsMenu;
  m.innerHTML = '';
  const provider = currentProvider();
  const add = (cls, html) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };

  add('hd', `MCP SERVERS · ${esc((provider?.name || '').toUpperCase())}`);
  if (!toolsData.mcp.length) {
    add('empty', provider && ['claude', 'codex'].includes(provider.id) ? 'No MCP servers are set up for this CLI.' : 'Mochi cannot list MCP servers for this CLI.');
  }
  for (const s of toolsData.mcp) {
    const on = mcpIsOn(s);
    const row = add(`mcp-row${on ? '' : ' off'}`, `<span class="dot"></span><span class="nm mono">${esc(s.name)}</span><span class="ds">${esc(s.detail || s.source || '')}</span>`);
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'sw';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', `${s.name} ${on ? 'on' : 'off'}`);
    sw.disabled = !s.switchable || s.configuredOff;
    sw.title = s.configuredOff ? 'Turned off in the CLI\'s own settings' : !s.switchable ? 'This CLI manages its own servers' : '';
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      setMcpOn(s.name, !on);
      const top = m.scrollTop;
      renderToolsMenu();
      m.scrollTop = top;
    });
    row.appendChild(sw);
  }
  if (toolsData.mcp.some((s) => s.switchable)) {
    add(
      'note',
      (settings.provider === 'claude' ? 'Off by default for Claude Code. ' : '') +
        'Switches apply to your next message. MCP tools run on their own: Ask mode and the project folder do not limit them.'
    );
  }

  const sep = document.createElement('div');
  sep.className = 'sep';
  m.appendChild(sep);
  add('hd', `SKILLS · ${toolsData.skills.length}`);
  if (!toolsData.skills.length) add('empty', 'No skills found in your skill folders.');
  for (const sk of toolsData.skills) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mi';
    b.setAttribute('role', 'menuitem');
    b.title = sk.description || sk.name;
    b.innerHTML = `<span class="nm">/${esc(sk.name)}</span><span class="ds">${esc(sk.description)}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closePopups();
      useSlash(`/${sk.name} `);
    });
    m.appendChild(b);
  }
  if (toolsData.skills.length) add('note', 'Pick a skill to start a message with it.');
}

// Slash commands: typing "/" at the start of the box lists Mochi's own
// commands, the CLI's custom commands and skills.
const BUILTIN_COMMANDS = [
  { name: 'ask', description: 'Switch to Ask mode (read-only)', run: () => setMode('ask') },
  { name: 'edit', description: 'Switch to Edit mode', run: () => setMode('edit') },
  { name: 'new', description: 'Start a new chat', run: () => newChat() },
  { name: 'files', description: 'Add files to this message', run: () => addFilesFromDialog() },
  { name: 'jobs', description: 'Show running and past jobs', run: () => switchTab('jobs') },
  { name: 'chats', description: 'Show your chats', run: () => switchTab('history') },
  { name: 'tools', description: 'Choose MCP servers and skills', run: () => togglePopup(els.toolsMenu, els.btnTools, renderToolsMenu) }
];

let slashItems = [];
let slashIndex = 0;
const slashOpen = () => !els.slashMenu.classList.contains('hidden');

function closeSlash() {
  els.slashMenu.classList.add('hidden');
  slashItems = [];
}

function slashCandidates(query) {
  const q = query.toLowerCase();
  const all = [
    ...BUILTIN_COMMANDS.map((c) => ({ ...c, kind: 'built-in' })),
    ...toolsData.commands.map((c) => ({ ...c, kind: 'command' })),
    ...toolsData.skills.map((c) => ({ ...c, kind: 'skill' }))
  ];
  const seen = new Set();
  return all
    .filter((c) => !seen.has(c.name) && seen.add(c.name))
    .filter((c) => c.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)))
    .slice(0, 12);
}

function renderSlash() {
  const m = els.slashMenu;
  m.innerHTML = '';
  const hd = document.createElement('div');
  hd.className = 'hd';
  hd.textContent = 'COMMANDS';
  m.appendChild(hd);
  slashItems.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mi slash${i === slashIndex ? ' active' : ''}`;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === slashIndex));
    b.innerHTML = `<span class="nm">/${esc(c.name)}</span><span class="ds">${esc(c.description || '')}</span><span class="tg">${esc(c.kind)}</span>`;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      pickSlash(c);
    });
    m.appendChild(b);
  });
  const foot = document.createElement('div');
  foot.className = 'note';
  foot.textContent = '↑↓ choose · Tab or Enter to use · Esc to close';
  m.appendChild(foot);
  m.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}

function updateSlash() {
  const m = els.chatInput.value.match(/^\/([^\s]*)$/);
  if (!m) {
    closeSlash();
    return;
  }
  slashItems = slashCandidates(m[1]);
  if (!slashItems.length) {
    closeSlash();
    return;
  }
  slashIndex = Math.min(slashIndex, slashItems.length - 1);
  closeAllDropdowns();
  for (const [menu, btn] of [[els.plusMenu, els.btnPlus], [els.modeMenu, els.btnMode], [els.toolsMenu, els.btnTools]]) {
    menu.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }
  renderSlash();
  els.slashMenu.classList.remove('hidden');
}

function useSlash(text) {
  els.chatInput.value = text;
  autoGrowInput();
  els.chatInput.focus();
  els.chatInput.setSelectionRange(text.length, text.length);
  closeSlash();
}

function pickSlash(c) {
  closeSlash();
  if (c.kind === 'built-in') {
    els.chatInput.value = '';
    autoGrowInput();
    c.run();
  } else {
    useSlash(`/${c.name} `);
  }
}

function startSlash() {
  slashIndex = 0;
  els.chatInput.focus();
  els.chatInput.value = '/';
  autoGrowInput();
  updateSlash();
}

// Returns true when the key was used by the open command list.
function handleSlashKey(e) {
  if (!slashOpen() || e.isComposing) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    slashIndex = (slashIndex + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length;
    renderSlash();
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    const c = slashItems[slashIndex];
    if (c) pickSlash(c);
    return true;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeSlash();
    return true;
  }
  return false;
}

els.btnTools.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePopup(els.toolsMenu, els.btnTools, renderToolsMenu);
});

// Files given to Mochi as context for the next message ---------------------------
const MAX_ATTACHED = 8;
let attached = [];

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function renderAttachments() {
  els.attachments.innerHTML = '';
  els.attachments.classList.toggle('hidden', attached.length === 0);
  for (const f of attached) {
    const chip = document.createElement('span');
    chip.className = 'file-chip';
    chip.title = f.path;
    chip.innerHTML = `<span class="name">${esc(f.name)}</span><span class="size">${fmtSize(f.size)}</span>`;
    const x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', `Remove ${f.name}`);
    x.innerHTML = iconSvg('close', 10);
    x.addEventListener('click', () => {
      attached = attached.filter((a) => a.path !== f.path);
      renderAttachments();
    });
    chip.appendChild(x);
    els.attachments.appendChild(chip);
  }
}

function addFiles(list) {
  let skipped = 0;
  for (const f of list || []) {
    if (attached.some((a) => a.path === f.path)) continue;
    if (attached.length >= MAX_ATTACHED) {
      skipped++;
      continue;
    }
    attached.push(f);
  }
  if (skipped) showNotice(`At most ${MAX_ATTACHED} files per message; ${skipped} not added.`);
  renderAttachments();
  if (list?.length) soundEngine.playTypePop();
}

async function addFilesFromDialog() {
  addFiles(await api.pickFiles());
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u' && settings.chat_open && activeTab === 'chat') {
    e.preventDefault();
    addFilesFromDialog();
  }
});

// Drop files anywhere on the open chat.
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
els.chatPanel.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  els.chatPanel.classList.add('dropping');
});
els.chatPanel.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
els.chatPanel.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) els.chatPanel.classList.remove('dropping');
});
els.chatPanel.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  els.chatPanel.classList.remove('dropping');
  feedFiles(e.dataTransfer);
});

// Links inside replies open in the system browser, never inside the pet window.
function handleLinkClick(e) {
  const a = e.target.closest?.('a[href]');
  if (!a) return false;
  e.preventDefault();
  e.stopPropagation();
  api.openExternal?.(a.getAttribute('href'));
  return true;
}
els.chatMessages.addEventListener('click', handleLinkClick);

function renderMessages(messages) {
  els.chatMessages.innerHTML = '';
  if (!messages || messages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = settings.project_path
      ? '<b>Ready</b>Mochi will only work inside the project and scope selected above. Give it a task.'
      : '<b>No project selected</b>Press Open to choose a project folder. Until then Mochi answers questions but does not touch any files.';
    els.chatMessages.appendChild(empty);
    return;
  }
  for (const m of messages) els.chatMessages.appendChild(bubbleNode(m));
  markTails();
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function appendUserBubble(text) {
  els.chatMessages.querySelector('.empty-state')?.remove();
  els.chatMessages.appendChild(bubbleNode({ role: 'user', content: text }));
  markTails();
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

// Replies are rendered gradually, both in the chat and in the floating bubble.
function streamAssistantReply(msg) {
  if (cancelTypewriter) cancelTypewriter();
  els.chatMessages.querySelector('.empty-state')?.remove();

  const content = msg.content || '';
  const div = document.createElement('div');
  div.className = 'bubble assistant typing';
  if (msg.id) div.dataset.msgId = String(msg.id);
  const body = document.createElement('div');
  body.className = 'bubble-body md';
  const caret = document.createElement('span');
  caret.className = 'caret';
  const meta = metaNode(msg);
  meta.style.opacity = '0';
  div.append(body, meta);
  makeCollapsible(div, body, false);
  els.chatMessages.appendChild(div);
  markTails();
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;

  const units = Intl.Segmenter
    ? Array.from(new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(content), (s) => s.segment)
    : Array.from(content);
  const step = units.length > 180 ? 10 : units.length > 80 ? 16 : 24;
  // Long replies are paced by the clock so they always finish in ~4.5 s,
  // however slow re-rendering the Markdown gets.
  const LONG_MS = 4500;
  const timed = units.length * step > LONG_MS;
  const startedAt = performance.now();

  // Reply arrived where the user cannot see it: count it on the Chat tab.
  if (!settings.chat_open || activeTab !== 'chat') setUnread(unreadCount + 1);

  const toastOnly = !settings.chat_open;
  if (toastOnly) showToast('', { typing: true, targetBubble: div });

  // The typed part is re-rendered as Markdown so formatting appears live.
  const paint = (partial) => {
    body.innerHTML = renderMarkdown(partial);
    const last = body.lastElementChild;
    (last && /^(P|LI|H[1-6])$/.test(last.tagName) ? last : body).appendChild(caret);
    if (!settings.chat_open) updateToast(partial);
  };

  // Clicking the bubble while it types shows the whole reply at once.
  const skip = () => cancelTypewriter?.();
  div.addEventListener('click', skip, { once: true });

  slime.setSpeaking(true);
  let i = 0;
  let timer = null;
  let cancelled = false;

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      div.removeEventListener('click', skip);
      div.classList.remove('typing');
      fillBody(body, 'assistant', content);
      if (msg.changes?.files?.length) div.insertBefore(changesUI.card(msg), meta);
      meta.style.opacity = '1';
      slime.setSpeaking(false);
      els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
      if (!settings.chat_open) finishToast(content);
      cancelTypewriter = null;
      resolve();
    };

    cancelTypewriter = () => {
      cancelled = true;
      finish();
    };

    let typed = '';
    const tick = () => {
      if (cancelled) return;
      if (i >= units.length) {
        finish();
        return;
      }
      const target = timed
        ? Math.max(i + 1, Math.ceil((units.length * (performance.now() - startedAt)) / LONG_MS))
        : i + 1;
      const before = i;
      let ch = '';
      while (i < target && i < units.length) {
        ch = units[i++];
        typed += ch;
      }
      paint(typed);
      if (Math.floor(i / 5) !== Math.floor(before / 5) && ch.trim()) soundEngine.playTypePop();
      els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
      // Punctuation pauses only for short replies; long ones keep a steady pace.
      const pause = timed ? 16 : /[.!?…\n]/.test(ch) ? step * 4 : /[,;:]/.test(ch) ? step * 2 : step;
      timer = setTimeout(tick, pause);
    };
    tick();
  });
}

// ---------------------------------------------------------------------------
// Floating speech bubble (shown while the chat is minimised)
// ---------------------------------------------------------------------------
const toastBody = document.createElement('div');
toastBody.className = 'toast-body md';
const toastMore = document.createElement('div');
toastMore.className = 'toast-more hidden';
toastMore.textContent = 'Click to read more';
els.speechToast.append(toastBody, toastMore);
let toastTarget = null;

function syncToastOverflow() {
  const over = toastBody.scrollHeight > toastBody.clientHeight + 2;
  toastBody.classList.toggle('overflowing', over);
  toastMore.classList.toggle('hidden', !over);
  return over;
}

function showToast(content, { typing = false, targetBubble = null } = {}) {
  clearTimeout(toastTimer);
  toastTarget = targetBubble;
  toastBody.innerHTML = content ? renderMarkdown(content) : '';
  els.speechToast.classList.remove('hidden');
  updateWorkPill();
  if (!typing) syncToastOverflow();
}

function updateToast(partial) {
  toastBody.innerHTML = renderMarkdown(partial);
  syncToastOverflow();
}

function finishToast(content) {
  toastBody.innerHTML = renderMarkdown(content);
  const over = syncToastOverflow();
  // Long replies stay up longer, short ones get time in proportion to length.
  const ms = over ? 15000 : Math.min(10000, Math.max(4200, 2500 + content.length * 45));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}

function hideToast() {
  clearTimeout(toastTimer);
  els.speechToast.classList.add('hidden');
  toastTarget = null;
  updateWorkPill();
}

els.speechToast.addEventListener('click', (e) => {
  if (handleLinkClick(e)) return;
  const target = toastTarget;
  soundEngine.playClick();
  if (activeTab !== 'chat') switchTab('chat');
  setChatOpen(true);
  if (target?.isConnected) {
    target.querySelector('.bubble-body')?.classList.remove('collapsed');
    requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  }
});

// Hovering the bubble keeps it on screen.
els.speechToast.addEventListener('mouseenter', () => clearTimeout(toastTimer));
els.speechToast.addEventListener('mouseleave', () => {
  if (!els.speechToast.classList.contains('hidden') && !cancelTypewriter) {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 3000);
  }
});

// ---------------------------------------------------------------------------
// Click-through hit testing (only the slime body and the open panel catch the mouse)
// ---------------------------------------------------------------------------
let captureMouse = false;
let isDragging = false;
let resizing = false;

function setCapture(capture) {
  if (captureMouse === capture) return;
  captureMouse = capture;
  api.setIgnoreMouseEvents(!capture);
}

function overSlimeBody(clientX, clientY) {
  const r = els.slimeZone.getBoundingClientRect();
  const x = (clientX - (r.left + r.width / 2)) / (r.width * 0.42);
  const y = (clientY - (r.top + r.height * 0.5)) / (r.height * 0.3);
  return x * x + y * y <= 1;
}

window.addEventListener('mousemove', (e) => {
  if (isDragging || resizing || openDropdown) {
    setCapture(true);
    return;
  }
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const overPanel = !els.chatPanel.classList.contains('hidden') && Boolean(hit?.closest('#chat-panel'));
  const overToast = Boolean(hit?.closest('#speech-toast, #work-pill, .jobcopy'));
  setCapture(overPanel || overToast || overSlimeBody(e.clientX, e.clientY));
});

window.addEventListener('mouseleave', () => {
  if (!isDragging && !openDropdown) setCapture(false);
});

// ---------------------------------------------------------------------------
// Slime: click toggles chat, drag moves the window
// ---------------------------------------------------------------------------
let pointerDown = false;
let dragMoved = false;
let start = { sx: 0, sy: 0, wx: 0, wy: 0 };
let last = { sx: 0, sy: 0 };

els.slimeZone.addEventListener('pointerdown', async (e) => {
  if (e.button !== 0 || !overSlimeBody(e.clientX, e.clientY)) return;
  pointerDown = true;
  dragMoved = false;
  start.sx = last.sx = e.screenX;
  start.sy = last.sy = e.screenY;
  els.slimeZone.setPointerCapture(e.pointerId);
  slime.triggerBounce(0.16, 0);
  const pos = await api.getWindowPosition();
  start.wx = pos.x;
  start.wy = pos.y;
});

els.slimeZone.addEventListener('pointermove', (e) => {
  if (!pointerDown) return;
  const dx = e.screenX - start.sx;
  const dy = e.screenY - start.sy;

  if (!dragMoved && Math.hypot(dx, dy) > 6) {
    dragMoved = true;
    isDragging = true;
    els.slimeZone.classList.add('dragging');
    soundEngine.playDragStart();
    slime.setState('dragging');
    setVisualStatus('dragging');
  }

  if (dragMoved) {
    slime.setDragVelocity(e.screenX - last.sx, e.screenY - last.sy);
    last.sx = e.screenX;
    last.sy = e.screenY;
    api.setWindowPosition(start.wx + dx, start.wy + dy);
  }
});

els.slimeZone.addEventListener('pointerup', async (e) => {
  if (!pointerDown) return;
  pointerDown = false;
  try { els.slimeZone.releasePointerCapture(e.pointerId); } catch {}

  if (dragMoved) {
    isDragging = false;
    els.slimeZone.classList.remove('dragging');
    soundEngine.playDragEnd();
    slime.triggerBounce(0.28, 0);
    slime.setState(isBusy ? 'thinking' : 'idle', { effort: settings.effort });
    setVisualStatus(isBusy ? 'thinking' : 'idle');
    await api.saveWindowPosition(start.wx + (e.screenX - start.sx), start.wy + (e.screenY - start.sy));
  } else {
    soundEngine.playClick();
    slime.triggerBounce(0.3, 2.0);
    slime.emitParticles('bubbles', 3);
    setChatOpen(!settings.chat_open);
  }
});

api.onCursorUpdate(({ cursorX, cursorY, winX, winY }) => {
  // The page gets no mouse events while a file is dragged in from another
  // app, so the global cursor position decides whether it can be dropped here.
  const lx = cursorX - winX;
  const ly = cursorY - winY;
  if (overSlimeBody(lx, ly)) setCapture(true);
  else if (!els.chatPanel.classList.contains('hidden')) {
    const pr = els.chatPanel.getBoundingClientRect();
    if (lx >= pr.left && lx <= pr.right && ly >= pr.top && ly <= pr.bottom) setCapture(true);
  }
  const r = els.slimeZone.getBoundingClientRect();
  const cx = winX + r.left + r.width / 2;
  const cy = winY + r.top + r.height * 0.5;
  slime.updateCursor((cursorX - cx) / 420, -(cursorY - cy) / 320);
});

// ---------------------------------------------------------------------------
// Header controls
// ---------------------------------------------------------------------------
els.btnClose.addEventListener('click', () => {
  soundEngine.playClick();
  setChatOpen(false);
});

function renderSoundIcon() {
  els.soundIcon.innerHTML = iconSvg(settings.sound_enabled ? 'sound' : 'mute', 12);
}

els.btnSound.addEventListener('click', () => {
  settings.sound_enabled = !settings.sound_enabled;
  soundEngine.setEnabled(settings.sound_enabled);
  renderSoundIcon();
  if (settings.sound_enabled) soundEngine.playClick();
  api.saveSettings({ sound_enabled: settings.sound_enabled });
});

els.btnRefreshCli.addEventListener('click', async () => {
  soundEngine.playClick();
  els.btnRefreshCli.disabled = true;
  providers = await api.detectProviders();
  renderProviderDropdown();
  renderModelDropdown();
  refreshTools();
  els.btnRefreshCli.disabled = false;
});

els.btnBack.addEventListener('click', () => switchTab('chat'));
els.btnTabHistory.addEventListener('click', () => switchTab('history'));
els.jobsChip.addEventListener('click', () => switchTab('jobs'));

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
els.chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isBusy) return;
  const text = els.chatInput.value.trim();
  if (!text) return;

  closeAllDropdowns();
  closePopups();
  if (activeTab !== 'chat') switchTab('chat');

  const sentFiles = attached;
  attached = [];
  renderAttachments();

  els.chatInput.value = '';
  isBusy = true;
  // The box stays editable while Mochi works, so the next task can be drafted;
  // only sending waits.
  els.btnSend.disabled = true;
  autoGrowInput();

  appendUserBubble(sentFiles.length ? `${text}\n\nAttached: ${sentFiles.map((f) => f.name).join(', ')}` : text);
  soundEngine.playThinking(settings.effort);
  slime.setState('thinking', { effort: settings.effort });
  setVisualStatus('thinking', settings.effort);

  const sentSessionId = settings.active_session_id;
  const sentTitle = sessions.find((s) => s.id === sentSessionId)?.title || 'previous chat';
  // The user may open another chat while waiting: the reply is saved to the
  // chat it belongs to and must not be drawn into the one on screen.
  const stillHere = () => settings.active_session_id === sentSessionId;
  const showElsewhere = (msg) => {
    showNotice(`Reply for "${sentTitle}" arrived. Click to open it.`, async () => {
      await openSession(sentSessionId);
    });
    if (!settings.chat_open) {
      showToast(msg.content || '');
      finishToast(msg.content || '');
    }
    if (!settings.chat_open || activeTab !== 'chat') setUnread(unreadCount + 1);
  };

  try {
    const res = await api.sendMessage({
      text,
      provider: settings.provider,
      model: settings.model,
      effort: settings.effort,
      mode: settings.mode,
      attachments: sentFiles.map((f) => f.path),
      mcpOn: enabledMcpNames(),
      mcpAll: toolsData.mcp.map((m) => m.name),
      projectPath: settings.project_path,
      scopePath: settings.scope_path,
      sessionId: sentSessionId
    });

    if (res?.sessions) sessions = res.sessions;
    if (activeTab === 'history') renderSessions();

    if (res?.assistantMsg) {
      const { emotion, effect } = res.assistantMsg;
      soundEngine.playReply(emotion);
      slime.setState(emotion || 'happy', { effort: settings.effort, effect: effect || 'sparkles', duration: 5.5 });
      setVisualStatus(emotion || 'happy');
      if (stillHere()) await streamAssistantReply(res.assistantMsg);
      else showElsewhere(res.assistantMsg);
      setTimeout(() => {
        if (!isBusy && !isDragging) setVisualStatus('idle');
      }, 2500);
    }
  } catch (err) {
    soundEngine.playReply('confused');
    slime.setState('error', { duration: 4 });
    setVisualStatus('error');
    const msg = { role: 'assistant', content: `Error: ${err.message || err}`, emotion: 'confused', effect: 'question' };
    if (stillHere()) await streamAssistantReply(msg);
    else showElsewhere(msg);
  } finally {
    isBusy = false;
    els.btnSend.disabled = false;
    if (settings.chat_open) els.chatInput.focus();
  }
});

// Multi-line input: Enter sends, Shift+Enter adds a line, the box grows with
// its text up to about six lines. IME composition (e.g. Thai) is left alone.
function autoGrowInput() {
  const box = els.chatInput;
  box.style.height = 'auto';
  box.style.height = `${Math.min(Math.max(box.scrollHeight, 22), 132)}px`;
}
els.chatInput.addEventListener('input', () => {
  autoGrowInput();
  slashIndex = 0;
  updateSlash();
});
els.chatInput.addEventListener('keydown', (e) => {
  if (handleSlashKey(e)) return;
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    els.chatForm.requestSubmit();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (popupOpen()) closePopups();
    else setChatOpen(false);
  }
});

api.onTrayToggleChat(() => {
  soundEngine.playClick();
  setChatOpen(!settings.chat_open);
});

api.onTrayClearHistory(() => renderMessages([]));
api.onTrayOpenChat?.(() => {
  soundEngine.playClick();
  if (activeTab !== 'chat') switchTab('chat');
  setChatOpen(true);
});

// Near the top of the screen the main process flips the layout so the chat and
// speech bubble open below the slime instead of off-screen above it.
const appRoot = $('app');
function applyLayoutFlip(flipped) {
  appRoot.classList.toggle('flipped', Boolean(flipped));
}
api.onLayoutFlip?.(applyLayoutFlip);

// ---------------------------------------------------------------------------
// Slime behaviours tied to the work: a small copy per running job, a status
// pill while the chat is minimised, and feeding files by dropping them on it.
// ---------------------------------------------------------------------------
const wpText = $('wp-text');
const wpJobs = $('wp-jobs');

function updateWorkPill() {
  const running = jobs.filter((j) => j.status === 'running');
  const show = running.length > 0 && !settings.chat_open && els.speechToast.classList.contains('hidden');
  els.workPill.classList.toggle('hidden', !show);
  if (!show) return;
  const oldest = Math.min(...running.map((j) => j.startedAt || Date.now()));
  const secs = Math.max(0, Math.round((Date.now() - oldest) / 1000));
  wpText.textContent = `Working · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  wpJobs.textContent = running.length > 1 ? `${running.length} jobs` : '';
}

$('wp-stop').addEventListener('click', (e) => {
  e.stopPropagation();
  for (const j of jobs.filter((x) => x.status === 'running')) api.cancelJob(j.id);
});

const MAX_MINIS = 4;
const miniEls = new Map(); // job id -> { el, leaving }

function layoutMinis() {
  let i = 0;
  for (const m of miniEls.values()) {
    if (m.leaving) continue;
    const side = i % 2 === 0 ? -1 : 1;
    m.el.style.setProperty('--dx', `${side * (84 + Math.floor(i / 2) * 38)}px`);
    i++;
  }
}

function syncMinis() {
  const live = jobs.filter((j) => j.status === 'running');
  const liveIds = new Set(live.map((j) => j.id));

  for (const j of live) {
    if (miniEls.has(j.id) || [...miniEls.values()].filter((m) => !m.leaving).length >= MAX_MINIS) continue;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `jobcopy effort-${j.effort || 'medium'}`;
    el.title = `#${j.id} ${j.title || ''} (click to open jobs)`;
    el.setAttribute('aria-label', `Job ${j.id}: ${j.title || ''}`);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      setChatOpen(true);
      switchTab('jobs');
    });
    els.minis.appendChild(el);
    miniEls.set(j.id, { el, leaving: false });
  }

  for (const [id, m] of miniEls) {
    if (liveIds.has(id) || m.leaving) continue;
    m.leaving = true;
    const job = jobs.find((x) => x.id === id);
    const failed = job && (job.status === 'error' || job.status === 'cancelled');
    // A finished copy hops back into the main slime; a failed one goes flat.
    m.el.classList.add(failed ? 'flat' : 'merge');
    setTimeout(() => {
      m.el.remove();
      miniEls.delete(id);
      layoutMinis();
    }, failed ? 1800 : 650);
  }
  layoutMinis();
}

// Feeding files: drop them on the slime (or on the open chat).
async function feedFiles(dataTransfer) {
  const paths = [...(dataTransfer?.files || [])].map((f) => api.pathForFile(f)).filter(Boolean);
  const files = await api.describeFiles(paths);
  if (!files.length) return;
  addFiles(files);
  slime.eat();
  soundEngine.playClick();
  if (!settings.chat_open) {
    showToast(`Took ${files.length} file${files.length === 1 ? '' : 's'}: ${files.map((f) => f.name).join(', ')}`);
    finishToast(`Took ${files.length} file${files.length === 1 ? '' : 's'}`);
  }
}

els.slimeZone.addEventListener('dragenter', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
els.slimeZone.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
els.slimeZone.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  feedFiles(e.dataTransfer);
});

// ---------------------------------------------------------------------------
// Chat size: drag the top edge for height and the side edges for width, use
// the arrow keys on a focused edge, or the header button. The window grows and
// shrinks around the slime, which stays where it is. A chat taller than the
// room above the slime simply covers the slime's area.
// ---------------------------------------------------------------------------
const grip = $('panel-grip');
const gripLeft = $('grip-left');
const gripRight = $('grip-right');
const btnSize = $('btn-size');
let size = {
  chatHeight: null, chatWidth: null,
  minHeight: 260, maxHeight: 720, defaultHeight: 516,
  minWidth: 428, maxWidth: 1000, defaultWidth: 428
};
const panelHeight = () => Math.round(els.chatPanel.getBoundingClientRect().height);
const panelWidth = () => Math.round(els.chatPanel.getBoundingClientRect().width);
const clampH = (h) => Math.min(Math.max(Math.round(h), size.minHeight), size.maxHeight);
const clampW = (w) => Math.min(Math.max(Math.round(w), size.minWidth), size.maxWidth);
const isExpanded = () =>
  (typeof size.chatHeight === 'number' && size.chatHeight >= size.maxHeight - 6) ||
  (typeof size.chatWidth === 'number' && size.chatWidth >= size.maxWidth - 6);

// Height of the chat as CSS wants it: what the user chose, but never more than
// the window holds. `--cover` is how far it reaches over the slime's area.
function applyPanelSize() {
  const panel = els.chatPanel;
  if (typeof size.chatHeight === 'number') {
    const h = Math.max(size.minHeight, Math.min(size.chatHeight, window.innerHeight - 16));
    panel.style.setProperty('--chat-h', `${h}px`);
    panel.style.setProperty('--cover', `${Math.max(0, h - (window.innerHeight - 224))}px`);
  } else {
    panel.style.removeProperty('--chat-h');
    panel.style.removeProperty('--cover');
  }
}

function updateSizeButton() {
  const expanded = isExpanded();
  btnSize.innerHTML = iconSvg(expanded ? 'collapse' : 'expand');
  btnSize.title = expanded ? 'Back to the default size' : 'Make the chat as large as the screen allows';
  btnSize.setAttribute('aria-label', btnSize.title);
}

function takeSize(info) {
  if (!info) return;
  size = { ...size, ...info };
  applyPanelSize();
  if (typeof info.flipped === 'boolean') applyLayoutFlip(info.flipped);
  updateSizeButton();
}

async function refreshChatLimits() {
  try {
    takeSize(await api.getChatLimits());
  } catch {}
}

// part: { chatHeight } and/or { chatWidth }; null resets that dimension.
async function setChatSize(part, commit = true) {
  const next = { ...part };
  if (typeof next.chatHeight === 'number') next.chatHeight = clampH(next.chatHeight);
  if (typeof next.chatWidth === 'number') next.chatWidth = clampW(next.chatWidth);
  // Show the new height at once; the window follows a moment later.
  if ('chatHeight' in next) size.chatHeight = next.chatHeight;
  if ('chatWidth' in next) size.chatWidth = next.chatWidth;
  applyPanelSize();
  const res = await api.setChatSize(next, commit);
  takeSize(res);
  return res;
}

// One drag for any edge. `axis` 'y' or 'x'; the top edge moves up to grow (down
// when flipped), a left edge moves left to grow, a right edge moves right.
function makeResizable(el, axis, growSign) {
  let drag = null;
  let frame = 0;
  const flipped = () => appRoot.classList.contains('flipped');
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    resizing = true;
    setCapture(true);
    el.classList.add('active');
    const start = axis === 'y' ? panelHeight() : panelWidth();
    drag = { from: axis === 'y' ? e.screenY : e.screenX, start, next: start, sign: axis === 'y' && flipped() ? -growSign : growSign };
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const delta = (axis === 'y' ? e.screenY : e.screenX) - drag.from;
    // Both side edges move with the window's centre, so the width changes twice as fast.
    drag.next = axis === 'y' ? clampH(drag.start + delta * drag.sign) : clampW(drag.start + 2 * delta * drag.sign);
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!drag) return;
        const part = axis === 'y' ? { chatHeight: drag.next } : { chatWidth: drag.next };
        if (axis === 'y') {
          size.chatHeight = drag.next;
          applyPanelSize();
        }
        api.setChatSize(part, false);
      });
    }
  });
  const end = async (e) => {
    if (!drag) return;
    const final = drag.next;
    drag = null;
    try { el.releasePointerCapture(e.pointerId); } catch {}
    el.classList.remove('active');
    resizing = false;
    await setChatSize(axis === 'y' ? { chatHeight: final } : { chatWidth: final }, true);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
makeResizable(grip, 'y', -1); // top edge: dragging up (negative y) grows
makeResizable(gripLeft, 'x', -1); // left edge: dragging left grows
makeResizable(gripRight, 'x', 1); // right edge: dragging right grows

grip.addEventListener('dblclick', () => setChatSize({ chatHeight: null }, true));
for (const g of [gripLeft, gripRight]) g.addEventListener('dblclick', () => setChatSize({ chatWidth: null }, true));

grip.addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 120 : 40;
  const now = typeof size.chatHeight === 'number' ? size.chatHeight : panelHeight();
  let next;
  if (e.key === 'ArrowUp' || e.key === 'PageUp') next = now + step;
  else if (e.key === 'ArrowDown' || e.key === 'PageDown') next = now - step;
  else if (e.key === 'Home') next = size.minHeight;
  else if (e.key === 'End') next = size.maxHeight;
  else if (e.key === 'Enter' || e.key === ' ') next = null;
  else return;
  e.preventDefault();
  setChatSize({ chatHeight: next }, true);
});
for (const g of [gripLeft, gripRight]) {
  g.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 160 : 48;
    const now = typeof size.chatWidth === 'number' ? size.chatWidth : panelWidth();
    let next;
    if (e.key === 'ArrowRight' || e.key === 'PageUp') next = now + step;
    else if (e.key === 'ArrowLeft' || e.key === 'PageDown') next = now - step;
    else if (e.key === 'Home') next = size.minWidth;
    else if (e.key === 'End') next = size.maxWidth;
    else if (e.key === 'Enter' || e.key === ' ') next = null;
    else return;
    e.preventDefault();
    setChatSize({ chatWidth: next }, true);
  });
}

btnSize.addEventListener('click', () => {
  soundEngine.playTypePop();
  if (isExpanded()) setChatSize({ chatHeight: null, chatWidth: null }, true);
  else setChatSize({ chatHeight: size.maxHeight, chatWidth: Math.min(size.maxWidth, 900) }, true);
});
window.addEventListener('resize', () => {
  applyPanelSize();
  updateSizeButton();
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function init() {
  hydrateIcons();

  const data = await api.getInitialState();
  providers = data.providers || [];
  recentProjects = data.recentProjects || [];
  scopes = data.scopes || [''];
  sessions = data.sessions || [];
  jobs = data.jobs || [];
  settings = { ...settings, ...(data.settings || {}) };
  settingsOpen = Boolean(settings.settings_open);
  slime.setMode(settings.mode);
  renderModeButton();
  applyLayoutFlip(settings.layout_flipped);

  soundEngine.setEnabled(settings.sound_enabled);
  renderSoundIcon();
  renderProjectDropdown();
  renderScopeDropdown();
  renderProviderDropdown();
  renderModelDropdown();
  renderEffortDropdown();
  renderMessages(data.messages || []);
  renderJobs();
  renderSessions();
  setChatOpen(settings.chat_open);
  setVisualStatus('idle');
  refreshTools();
  refreshChatLimits();

  setTimeout(() => {
    slime.triggerBounce(0.24, 1.8);
  }, 350);
}

init();
