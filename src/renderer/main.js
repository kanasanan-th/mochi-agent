import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import './styles.css';

import { SlimeScene } from './slime3d.js';
import { soundEngine } from './sound.js';
import { hydrateIcons, iconSvg } from './icons.js';
import { renderMarkdown, decorateCodeBlocks } from './markdown.js';
import { createChangesUI } from './changes.js';
import { formatModelName, formatModelLabel, reconcileSelection } from './modelFormat.mjs';
import { createCompanion } from './companionRuntime.mjs';
import { PHASES, advance, goTo, normalizePlaybookMap, phasePrompt, startPlaybook, stripBlocks } from './playbook.mjs';
import { decorateMochiBlocks, lockOldWidgets } from './playbookUi.js';
import { DEFAULT_PREFS as COMPANION_DEFAULTS } from './companion.mjs';

const api = window.slimeAPI;
// Progress events waiting to be sent (declared early: the slime may report before the rest of this file has run).
const pending = { events: [], timer: null };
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
  btnLevel: $('btn-level'),
  lvLabel: $('lv-label'),
  lvBarFill: $('lv-bar-fill'),
  profilePop: $('profile-pop'),
  avatar: $('avatar'),
  jobsChip: $('jobs-chip'),
  chatUnread: $('chat-unread'),
  btnPlus: $('btn-plus'),
  plusMenu: $('plus-menu'),
  btnMode: $('btn-mode'),
  modeMenu: $('mode-menu'),
  attachments: $('attachments'),
  btnTools: $('btn-tools'),
  btnPlaybook: $('btn-playbook'),
  playbookMenu: $('playbook-menu'),
  playbookBar: $('playbook-bar'),
  slimeBadge: $('slime-badge'),
  workPill: $('work-pill'),
  minis: $('minis'),
  toolsMenu: $('tools-menu'),
  slashMenu: $('slash-menu'),

  viewChat: $('view-chat'),
  viewJobs: $('view-jobs'),
  viewHistory: $('view-history'),
  viewAch: $('view-achievements'),
  achRoot: $('ach-root'),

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
  spotlight: $('spotlight'),
  spotlightInput: $('spotlight-input'),
  spMode: $('sp-mode'),
  spMeta: $('sp-meta'),
  spOpenChat: $('sp-open-chat'),
  spSend: $('sp-send'),
  effortMeter: $('effort-meter')
};

const dd = {
  project: { root: $('dd-project'), btn: $('dd-project-btn'), val: $('dd-project-val'), menu: $('dd-project-menu') },
  scope: { root: $('dd-scope'), btn: $('dd-scope-btn'), val: $('dd-scope-val'), menu: $('dd-scope-menu') },
  provider: {
    root: $('dd-provider'),
    btn: $('dd-provider-btn'),
    val: $('dd-provider-val'),
    menu: $('dd-provider-menu')
  },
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
let progression = null;

const slime = new SlimeScene(els.slimeCanvas);

// ---------------------------------------------------------------------------
// Slime RPG Progression, Profile Popover & 3D Meadow/Battle sync
// ---------------------------------------------------------------------------
function renderProfilePopover() {
  if (!progression || !els.profilePop) return;
  const p = progression;
  const pct = Math.min(100, Math.round((p.xp / Math.max(1, p.xpNeeded)) * 100));
  const maxStat = Math.max(1, p.stats?.int || 1, p.stats?.dex || 1, p.stats?.wis || 1);
  const statPct = (v) => Math.max(18, Math.round(((v || 1) / maxStat) * 100));

  const questsHtml = (p.daily?.quests || [])
    .map(
      (q) =>
        `<div class="prof-quest${q.claimed ? ' done' : ''}">` +
        `<span class="prof-q-left">${q.claimed ? iconSvg('check', 13) : ''}<span class="prof-q-title">${esc(q.title)}</span></span>` +
        `<span class="prof-q-right">${q.progress}/${q.target} · +${q.reward}</span></div>`
    )
    .join('');

  const cosList = [
    { key: 'darkAura', label: 'Dark Aura', lv: 2 },
    { key: 'magicRing', label: 'Magic Orbs', lv: 3 },
    { key: 'halo', label: 'Radiant Halo', lv: 5 },
    { key: 'crown', label: 'Crown', lv: 10 },
    { key: 'prism', label: 'Prism', lv: 15 }
  ];
  const cosHtml = cosList
    .map((c) => {
      const unlocked = Boolean(p.unlockedCosmetics?.[c.key]);
      const on = Boolean(p.activeCosmetics?.[c.key]);
      const right = unlocked
        ? `<span class="prof-dot"></span>`
        : `<span class="prof-lock">${iconSvg('lock', 11)}Lv.${c.lv}</span>`;
      return `<button type="button" class="prof-toggle${on ? ' on' : ''}" data-cos="${c.key}" ${unlocked ? '' : 'disabled'}><span>${esc(c.label)}</span>${right}</button>`;
    })
    .join('');

  els.profilePop.innerHTML =
    `<div class="prof-head">` +
    `<div class="prof-title-wrap"><span class="prof-lv-badge">Lv.${p.level}</span>` +
    `<div><div class="prof-rank">${esc(p.rank?.name || 'Slime')}</div>` +
    `<div class="prof-sub">${esc(p.rank?.titleTh || '')}</div></div></div>` +
    `<span class="prof-streak">${p.streak || 0}d · ×${p.streakMultiplier || 1}</span></div>` +
    `<div class="prof-xp-wrap"><div class="prof-xp-meta"><span>${p.xp} / ${p.xpNeeded} Magicules</span><span>${pct}%</span></div>` +
    `<div class="prof-xp-track"><div class="prof-xp-fill" style="width:${pct}%"></div></div></div>` +
    `<div class="prof-stats">` +
    `<div class="prof-stat"><div class="prof-stat-top"><span>INT</span><b>${p.stats?.int || 1}</b></div><div class="prof-stat-bar"><i style="width:${statPct(p.stats?.int)}%"></i></div></div>` +
    `<div class="prof-stat"><div class="prof-stat-top"><span>DEX</span><b>${p.stats?.dex || 1}</b></div><div class="prof-stat-bar"><i style="width:${statPct(p.stats?.dex)}%"></i></div></div>` +
    `<div class="prof-stat"><div class="prof-stat-top"><span>WIS</span><b>${p.stats?.wis || 1}</b></div><div class="prof-stat-bar"><i style="width:${statPct(p.stats?.wis)}%"></i></div></div></div>` +
    `<div class="prof-section"><div class="prof-sec-head"><span class="prof-sec-title">Daily Quests</span>` +
    `${p.daily?.chestClaimed ? '<span class="prof-sec-note">Chest Claimed</span>' : ''}</div>` +
    `<div class="prof-quests">${questsHtml}</div></div>` +
    `<button type="button" class="prof-ach" data-open-ach="1"><span>${iconSvg('check', 13)} Achievements</span><b>${p.achievementsUnlocked || 0} / ${p.achievementsTotal || 0}</b></button>` +
    `<div class="prof-section"><div class="prof-sec-title">World</div><div class="prof-grid-2">` +
    `<button type="button" class="prof-toggle${p.prefs?.meadow ? ' on' : ''}" data-pref="meadow"><span>Grass Meadow</span><span class="prof-dot"></span></button>` +
    `<button type="button" class="prof-toggle${p.prefs?.battle ? ' on' : ''}" data-pref="battle"><span>RPG Battle</span><span class="prof-dot"></span></button></div></div>` +
    `<div class="prof-section"><div class="prof-sec-title">Cosmetics</div><div class="prof-grid-2">${cosHtml}</div></div>`;

  els.profilePop.querySelector('[data-open-ach]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    els.profilePop.classList.add('hidden');
    setChatOpen(true);
    switchTab('achievements');
  });
  els.profilePop.querySelectorAll('[data-pref]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const key = btn.dataset.pref;
      const next = await api.updateProgressionPrefs({ [key]: !progression.prefs[key] });
      soundEngine.playTypePop();
      applyProgression(next);
    });
  });
  els.profilePop.querySelectorAll('[data-cos]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const key = btn.dataset.cos;
      const next = await api.updateProgressionPrefs({ cosmetics: { [key]: !progression.prefs.cosmetics[key] } });
      soundEngine.playTypePop();
      applyProgression(next);
    });
  });
}

function applyProgression(next, rpgEvent = null) {
  if (!next) return;
  progression = next;
  if (els.lvLabel) els.lvLabel.textContent = `Lv.${next.level}`;
  if (els.lvBarFill) {
    const pct = Math.min(100, Math.round((next.xp / Math.max(1, next.xpNeeded)) * 100));
    els.lvBarFill.style.width = `${pct}%`;
  }
  slime.setIdleSkills(next.unlockedSkills);
  slime.setRpgPrefs({
    meadow: next.prefs?.meadow !== false,
    battle: next.prefs?.battle !== false,
    cosmetics: next.activeCosmetics || {}
  });
  if (els.profilePop && !els.profilePop.classList.contains('hidden')) renderProfilePopover();
  if (activeTab === 'achievements') renderAchievements();
  if (rpgEvent?.achievements?.length) announceAchievements(rpgEvent.achievements);

  if (rpgEvent?.evolved) {
    soundEngine.playLevelUp();
    slime.emitParticles('stars', 10);
    slime.triggerBounce(0.38, 3.0);
    showNotice(`แจ้งเตือน: บรรลุเงื่อนไขแล้ว — วิวัฒนาการสู่ [${next.rank?.name}] (Lv.${next.level})!`);
  } else if (rpgEvent?.leveledUp) {
    soundEngine.playLevelUp();
    slime.emitParticles('stars', 7);
    slime.triggerBounce(0.32, 2.5);
    showNotice(`Level Up! Mochi ขึ้นสู่ Lv.${next.level} (+${rpgEvent.xpGain} Magicules)`);
  } else if (rpgEvent?.chestBonus) {
    soundEngine.playLevelUp();
    slime.emitParticles('stars', 6);
    showNotice(`Daily Quests ครบแล้ว! รับโบนัส +80 Magicules`);
  } else if (rpgEvent?.revenge) {
    showNotice(`Revenge Clear! +${rpgEvent.xpGain} Magicules`);
  }
}

els.btnLevel?.addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllDropdowns();
  closePopups();
  const willOpen = els.profilePop.classList.contains('hidden');
  els.profilePop.classList.toggle('hidden', !willOpen);
  if (willOpen) {
    renderProfilePopover();
    soundEngine.playTypePop();
  }
});
document.addEventListener('click', (e) => {
  if (
    els.profilePop &&
    !els.profilePop.classList.contains('hidden') &&
    !els.profilePop.contains(e.target) &&
    e.target !== els.btnLevel
  ) {
    els.profilePop.classList.add('hidden');
  }
});

slime.onHerbEaten = async () => {
  soundEngine.playHerbEat();
  const res = await api.claimHerb?.();
  if (res?.progression) applyProgression(res.progression, res);
};
slime.onSkillCast = (skill) => {
  soundEngine.playSkillCast(skill);
  queueEvent({ type: 'skill', id: skill });
};
const SKILL_NAMES = {
  water_blade: 'Water Blade',
  slime_bullet: 'Slime Bullet',
  fireball: 'Fireball',
  steel_thread: 'Sticky Steel Thread',
  ice_shards: 'Ice Shards',
  megiddo: 'Megiddo',
  lightning: 'Lightning Strike',
  black_hole: 'Black Hole',
  black_flame: 'Black Flame'
};
// Treats other than the herb: a little reaction in the bubble, no XP.
const FOOD_LINES = {
  berry: 'หวานเจี๊ยบ! เบอร์รี่สีม่วงอร่อยจัง',
  mushroom: 'ฟู่ว! เห็ดนี้ทำให้ตัวผมกระโดดเด้งเลย',
  crystal: 'ผลึกข้อมูล! พลังเต็มเปี่ยม ขอลองสกิลหน่อย'
};
slime.onFoodEaten = (kind) => {
  queueEvent({ type: 'food', kind });
  if (kind !== 'herb') soundEngine.playHerbEat();
  if (FOOD_LINES[kind]) showInsight({ text: FOOD_LINES[kind] }, { quick: true });
};
slime.onIdleEvent = (e) => {
  if (e.type === 'practice') queueEvent({ type: 'practice' });
  if (e.type === 'practice') showInsight({ text: `ซ้อม ${SKILL_NAMES[e.skill] || e.skill} อยู่ครับ` }, { quick: true });
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

function folderName(p) {
  if (!p) return '';
  const parts = String(p)
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/);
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
  return formatModelLabel(provider, id);
}

function setVisualStatus(state, effort = settings.effort) {
  const key = state === 'thinking' && effort === 'high' ? 'thinking_high' : state;
  els.statusDot.style.background = STATUS_COLORS[key] || STATUS_COLORS.idle;
  const labels = {
    idle: 'Ready',
    dragging: 'Moving',
    happy: 'Done',
    excited: 'Done',
    confused: 'Needs a look',
    error: 'Failed'
  };
  els.statusLabel.textContent = state === 'thinking' ? `Working · ${effort}` : labels[state] || state;
}

function switchTab(tab) {
  activeTab = tab;
  els.chatPanel.dataset.tab = tab;
  els.viewChat.classList.toggle('hidden', tab !== 'chat');
  els.viewJobs.classList.toggle('hidden', tab !== 'jobs');
  els.viewHistory.classList.toggle('hidden', tab !== 'history');
  els.viewAch.classList.toggle('hidden', tab !== 'achievements');
  // Chat is the home view; Jobs and Chats open on top of it with a back arrow.
  els.btnBack.classList.toggle('hidden', tab === 'chat');
  els.avatar.classList.toggle('hidden', tab !== 'chat');
  els.btnTabHistory.classList.toggle('hidden', tab !== 'chat');
  els.viewTitle.textContent =
    tab === 'jobs' ? 'Jobs' : tab === 'history' ? 'Chats' : tab === 'achievements' ? 'Achievements' : 'Mochi';
  els.composerForm.classList.toggle('hidden', tab !== 'chat');
  closePopups();
  if (tab === 'chat') setUnread(0);
  if (tab === 'jobs') {
    renderJobs();
    renderLiveLogs();
  }
  if (tab === 'history') renderSessions();
  if (tab === 'achievements') renderAchievements();
}

// Bottom context bar replaces the old top settings drawer.
function queueSettingsSummary() {}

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

async function pickProjectFolder() {
  closeAllDropdowns();
  soundEngine.playClick();
  const res = await api.pickProjectFolder();
  if (res && !res.canceled) applyProject(res);
}

function addMenuSep(menu) {
  const sep = document.createElement('div');
  sep.className = 'dd-sep';
  menu.appendChild(sep);
}

function renderProjectDropdown() {
  const { val, menu, btn } = dd.project;
  val.textContent = settings.project_path ? folderName(settings.project_path) : 'No project';
  btn.title = settings.project_path || 'Choose a project folder';
  menu.innerHTML = '';
  syncSpotlightMeta();

  if (recentProjects.length === 0) {
    addItem(menu, { html: '<span class="dd-left">No recent projects</span>', disabled: true });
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
  addMenuSep(menu);
  addItem(menu, {
    html: `<span class="dd-left">${iconSvg('folder', 13)}Open folder…</span>`,
    onPick: () => pickProjectFolder()
  });
  menu.lastElementChild?.classList.add('dd-action');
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
  const { val, menu, btn } = dd.scope;
  const hasProject = Boolean(settings.project_path);
  btn.disabled = !hasProject;
  btn.style.opacity = hasProject ? '1' : '0.45';
  val.textContent = settings.scope_path ? settings.scope_path : 'all';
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

async function rescanProviders() {
  soundEngine.playClick();
  if (els.btnRefreshCli) els.btnRefreshCli.disabled = true;
  providers = await api.detectProviders();
  const rec = reconcileSelection(providers, settings.provider, settings.model);
  if (rec.changed) {
    settings.provider = rec.provider;
    settings.model = rec.model;
    api.saveSettings({ provider: settings.provider, model: settings.model });
  }
  renderProviderDropdown();
  renderModelDropdown();
  refreshTools();
  if (els.btnRefreshCli) els.btnRefreshCli.disabled = false;
}

function renderProviderDropdown() {
  const { val, menu } = dd.provider;
  const active = currentProvider();
  val.textContent = active ? active.name : '-';
  menu.innerHTML = '';
  syncSpotlightMeta();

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
  addMenuSep(menu);
  addItem(menu, {
    html: `<span class="dd-left">${iconSvg('refresh', 12)}Rescan CLIs</span>`,
    onPick: () => rescanProviders()
  });
  menu.lastElementChild?.classList.add('dd-action');
}

function renderModelDropdown() {
  const { val, menu, btn } = dd.model;
  const active = currentProvider();
  const list = active?.models?.length ? active.models : [{ id: 'default', label: 'Default' }];
  if (!list.some((m) => m.id === settings.model)) {
    settings.model = list[0].id;
    api.saveSettings({ model: settings.model });
  }

  val.textContent = modelLabel(active, settings.model);
  btn.title = settings.model;
  menu.innerHTML = '';
  syncSpotlightMeta();

  for (const m of list) {
    const display = modelLabel(active, m.id);
    addItem(menu, {
      html: `<span class="dd-left">${esc(display)}</span>`,
      selected: m.id === settings.model,
      title: m.id,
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
    els.jobsList.innerHTML =
      '<div class="muted" style="padding:6px 4px">No jobs yet. They appear here while an agent is working.</div>';
    return;
  }

  const mmss = (ms) => {
    const t = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  const modeTag = (j) =>
    j.mode
      ? `<span class="mode-tag ${j.mode === 'ask' ? 'ask' : 'edit'}">${j.mode === 'ask' ? 'Ask' : 'Edit'}</span>`
      : '';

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
    els.liveLogList.innerHTML =
      '<div class="log-line diag"><span class="log-text">Waiting for a task. Agent activity streams here.</span></div>';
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

let lastCrystalAt = 0;
api.onAgentJobs((updated) => {
  const before = new Map(jobs.map((j) => [j.id, j.status]));
  jobs = updated || [];
  renderJobs();
  // A finished job leaves a data crystal on the grass (at most one every 10 minutes).
  const finished = jobs.some((j) => j.status === 'done' && before.get(j.id) === 'running');
  if (finished && Date.now() - lastCrystalAt > 10 * 60_000) {
    lastCrystalAt = Date.now();
    slime.dropFood('crystal');
  }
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
    (s) =>
      !q || `${s.title || ''} ${s.project_path ? folderName(s.project_path) : 'no project'}`.toLowerCase().includes(q)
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
    head.innerHTML = project
      ? `${iconSvg('folder', 13)}<span>${esc(folderName(project))}</span>`
      : '<span>No project</span>';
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
    // Carry over any drafted text from Spotlight into the full chat composer.
    const draft = els.spotlightInput?.value || '';
    if (draft && !els.chatInput.value) {
      els.chatInput.value = draft;
      els.spotlightInput.value = '';
      autoGrowInput();
    }
    hideSpotlight(true);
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

function findPrecedingUserText(bubbleEl) {
  let prev = bubbleEl?.previousElementSibling;
  while (prev) {
    if (prev.classList.contains('user')) {
      const raw = prev.querySelector('.bubble-body')?.textContent || '';
      return raw.replace(/\n\nAttached:[^\n]*$/, '').trim();
    }
    prev = prev.previousElementSibling;
  }
  return '';
}

function isErrorReply(msg) {
  const c = String(msg?.content || '');
  return msg?.emotion === 'confused' || /No response came back|failed:|Error:/i.test(c);
}

function metaNode(msg) {
  const meta = document.createElement('div');
  meta.className = 'meta';
  // Emotion and effect only drive the slime's animation; they are not shown.
  const info = document.createElement('span');
  if (msg.provider) {
    const prov = providers.find((p) => p.id === msg.provider);
    const provName = prov?.name || msg.provider;
    const m = msg.model && msg.model !== 'default' ? ` · ${formatModelName(msg.model)}` : '';
    info.textContent = `${provName}${m}`;
  }
  meta.appendChild(info);

  const actions = document.createElement('span');
  actions.className = 'msg-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'msg-act-btn';
  copyBtn.title = 'Copy reply';
  copyBtn.innerHTML = `${iconSvg('copy', 12)}<span>Copy</span>`;
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(msg.content || '');
      copyBtn.innerHTML = `${iconSvg('check', 12)}<span>Copied</span>`;
      setTimeout(() => {
        copyBtn.innerHTML = `${iconSvg('copy', 12)}<span>Copy</span>`;
      }, 1400);
    } catch {}
  });
  actions.appendChild(copyBtn);

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = `msg-act-btn${isErrorReply(msg) ? ' retry-prominent' : ''}`;
  retryBtn.title = 'Retry previous message';
  retryBtn.innerHTML = `${iconSvg('retry', 12)}<span>Retry</span>`;
  retryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isBusy) return;
    const prompt = findPrecedingUserText(meta.closest('.bubble'));
    if (!prompt) return;
    els.chatInput.value = prompt;
    autoGrowInput();
    els.chatForm.requestSubmit();
  });
  actions.appendChild(retryBtn);

  meta.appendChild(actions);
  return meta;
}

function markTails() {
  lockOldWidgets(els.chatMessages); // only the latest reply can still be answered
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
    decorateMochiBlocks(body, widgetContext); // questions, plans and mock-ups become interactive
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
  if (els.spMode) {
    els.spMode.innerHTML = `${iconSvg(ask ? 'eye' : 'edit', 13)}${ask ? 'Ask' : 'Edit'}`;
    els.spMode.classList.toggle('ask', ask);
  }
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
  for (const [menu, btn] of [
    [els.plusMenu, els.btnPlus],
    [els.modeMenu, els.btnMode],
    [els.toolsMenu, els.btnTools],
    [els.playbookMenu, els.btnPlaybook]
  ]) {
    menu.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }
  closeSlash();
}
const popupOpen = () =>
  [els.plusMenu, els.modeMenu, els.toolsMenu, els.playbookMenu, els.slashMenu].some(
    (m) => !m.classList.contains('hidden')
  );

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
  menuItem(m, { icon: 'clip', label: 'Screenshot this screen', right: 'Ctrl+Alt+S', onPick: attachScreenshot });
  menuItem(m, { icon: 'clip', label: 'Paste image from clipboard', onPick: attachClipboardImage });
  menuItem(m, { icon: 'folder', label: 'Add folder', right: 'Project', onPick: pickProjectFolder });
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
  menuItem(m, {
    icon: 'eye',
    label: 'Ask',
    desc: 'Reads and answers. Never changes files.',
    selected: settings.mode === 'ask',
    onPick: pick('ask')
  });
  menuItem(m, {
    icon: 'edit',
    label: 'Edit',
    desc: 'Changes files inside the scope. Every change can be reviewed and undone.',
    selected: settings.mode !== 'ask',
    onPick: pick('edit')
  });
  menuItem(m, {
    icon: 'lock',
    label: 'Full access',
    desc: 'Also runs any command and network. Not offered yet.',
    disabled: true
  });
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
    add(
      'empty',
      provider && ['claude', 'codex'].includes(provider.id)
        ? 'No MCP servers are set up for this CLI.'
        : 'Mochi cannot list MCP servers for this CLI.'
    );
  }
  for (const s of toolsData.mcp) {
    const on = mcpIsOn(s);
    const row = add(
      `mcp-row${on ? '' : ' off'}`,
      `<span class="dot"></span><span class="nm mono">${esc(s.name)}</span><span class="ds">${esc(s.detail || s.source || '')}</span>`
    );
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'sw';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', `${s.name} ${on ? 'on' : 'off'}`);
    sw.disabled = !s.switchable || s.configuredOff;
    sw.title = s.configuredOff
      ? "Turned off in the CLI's own settings"
      : !s.switchable
        ? 'This CLI manages its own servers'
        : '';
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

// Long-term memory: what Mochi saved from chats, always visible and deletable.
function noteRemembered(items) {
  const div = document.createElement('div');
  div.className = 'memory-note';
  div.innerHTML = `${iconSvg('check', 12)}<span>Remembered: ${esc(items.join(' · '))}</span><button type="button" class="link">Manage</button>`;
  div
    .querySelector('button')
    .addEventListener('click', () => togglePopup(els.toolsMenu, els.btnTools, renderMemoryMenu));
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

async function renderMemoryMenu() {
  const m = els.toolsMenu;
  const data = await api.listMemories();
  m.innerHTML = '';
  const add = (cls, html) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };
  add('hd', `MEMORY · ${data.items.length}`);
  const row = add('mcp-row', `<span class="nm">Remember things from chats</span>`);
  const sw = document.createElement('button');
  sw.type = 'button';
  sw.className = 'sw';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(data.enabled));
  sw.addEventListener('click', async (e) => {
    e.stopPropagation();
    await api.setMemoryEnabled(!data.enabled);
    renderMemoryMenu();
  });
  row.appendChild(sw);
  if (!data.items.length)
    add('empty', 'Nothing saved yet. Tell Mochi a lasting preference, e.g. "remember that I prefer Thai replies".');
  for (const it of data.items) {
    const scope = it.project_path ? it.project_path.split(/[\\/]/).filter(Boolean).pop() : 'everywhere';
    const r = add('mcp-row', `<span class="nm">${esc(it.text)}</span><span class="ds">${esc(scope)}</span>`);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link';
    del.textContent = 'Forget';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      await api.deleteMemory(it.id);
      renderMemoryMenu();
    });
    r.appendChild(del);
  }
  if (data.items.length) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'mi';
    clr.innerHTML = '<span class="nm">Forget everything</span>';
    clr.addEventListener('click', async (e) => {
      e.stopPropagation();
      await api.clearMemories();
      renderMemoryMenu();
    });
    m.appendChild(clr);
  }
  add(
    'note',
    'Notes are sent with your messages to the CLI you pick. They are never created from attached files or tool output.'
  );
}

// Slash commands: typing "/" at the start of the box lists Mochi's own
// commands, the CLI's custom commands and skills.
const BUILTIN_COMMANDS = [
  { name: 'ask', description: 'Switch to Ask mode (read-only)', run: () => setMode('ask') },
  { name: 'edit', description: 'Switch to Edit mode', run: () => setMode('edit') },
  { name: 'new', description: 'Start a new chat', run: () => newChat() },
  { name: 'files', description: 'Add files to this message', run: () => addFilesFromDialog() },
  { name: 'screenshot', description: 'Attach a screenshot of this screen', run: () => attachScreenshot() },
  { name: 'jobs', description: 'Show running and past jobs', run: () => switchTab('jobs') },
  { name: 'chats', description: 'Show your chats', run: () => switchTab('history') },
  {
    name: 'playbook',
    description: 'Plan, mock up, build and verify a feature step by step',
    run: () => togglePopup(els.playbookMenu, els.btnPlaybook, renderPlaybookMenu)
  },
  {
    name: 'achievements',
    description: 'See your achievements and bestiary',
    run: () => {
      switchTab('achievements');
    }
  },
  {
    name: 'companion',
    description: 'Choose when Mochi speaks up while idle',
    run: () => togglePopup(els.toolsMenu, els.btnTools, renderCompanionMenu)
  },
  {
    name: 'memory',
    description: 'See and edit what Mochi remembers',
    run: () => togglePopup(els.toolsMenu, els.btnTools, renderMemoryMenu)
  },
  {
    name: 'tools',
    description: 'Choose MCP servers and skills',
    run: () => togglePopup(els.toolsMenu, els.btnTools, renderToolsMenu)
  }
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
  for (const [menu, btn] of [
    [els.plusMenu, els.btnPlus],
    [els.modeMenu, els.btnMode],
    [els.toolsMenu, els.btnTools]
  ]) {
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

const fmtSize = (n) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

function renderAttachments() {
  els.attachments.innerHTML = '';
  els.attachments.classList.toggle('hidden', attached.length === 0);
  for (const f of attached) {
    const chip = document.createElement('span');
    chip.className = 'file-chip';
    chip.title = f.path;
    chip.innerHTML = `${f.thumb ? `<img class="thumb" alt="" src="${esc(f.thumb)}">` : ''}<span class="name">${esc(f.name)}</span><span class="size">${fmtSize(f.size)}</span>`;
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

// Pictures as context: a screenshot of this screen (Mochi hides for a moment),
// the clipboard, or an image pasted into the box. Nothing is sent until the
// user sends the message, and the chip shows exactly what will go.
function takeCapture(res) {
  if (res?.files?.length) {
    addFiles(res.files);
    if (!settings.chat_open) els.chatInput?.focus();
  } else if (res?.error) {
    showNotice(res.error);
  }
}
async function attachScreenshot() {
  closePopups();
  takeCapture(await api.captureScreen());
}
async function attachClipboardImage() {
  closePopups();
  takeCapture(await api.captureClipboard());
}
api.onCaptureAttached?.((res) => {
  takeCapture(res);
  if (activeTab !== 'chat') switchTab('chat');
  setChatOpen(true);
});
els.chatInput.addEventListener('paste', async (e) => {
  const item = [...(e.clipboardData?.items || [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
  if (!item) return;
  e.preventDefault();
  const file = item.getAsFile();
  if (file) takeCapture(await api.saveImage(new Uint8Array(await file.arrayBuffer())));
});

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
      ? '<b>Ready</b>Mochi will only work inside the project and scope selected below. Give it a task.'
      : '<b>No project selected</b>Choose a project folder from the bar below. Until then Mochi answers questions without touching any files.';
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
    if (!settings.chat_open) updateToast(stripBlocks(partial));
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
  endInsightToast();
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
  toastBody.innerHTML = renderMarkdown(stripBlocks(content));
  const over = syncToastOverflow();
  // Long replies stay up longer, short ones get time in proportion to length.
  const ms = over ? 15000 : Math.min(10000, Math.max(4200, 2500 + content.length * 45));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}

function hideToast() {
  clearTimeout(toastTimer);
  endInsightToast();
  els.speechToast.classList.add('hidden');
  toastTarget = null;
  updateWorkPill();
}

// ---------------------------------------------------------------------------
// Achievements: events batched to the engine, unlock announcements, the view
// ---------------------------------------------------------------------------
const MONSTER_INFO = [
  { id: 'swee', name: 'Swee', boss: false },
  { id: 'ghost', name: 'Ghost', boss: false },
  { id: 'golem', name: 'Golem', boss: false },
  { id: 'bat', name: 'Bat Beastman', boss: true },
  { id: 'dragon', name: 'Dragon', boss: true }
];
const SKILL_LEVELS = {
  water_blade: 1,
  slime_bullet: 2,
  fireball: 3,
  steel_thread: 5,
  ice_shards: 7,
  megiddo: 10,
  lightning: 13,
  black_hole: 16,
  black_flame: 20
};

function queueEvent(e) {
  pending.events.push(e);
  if (!pending.timer) pending.timer = setTimeout(flushEvents, 5000);
}
async function flushEvents() {
  clearTimeout(pending.timer);
  pending.timer = null;
  const batch = pending.events;
  pending.events = [];
  try {
    const res = await api.progressionEvents(batch);
    if (res?.progression) applyProgression(res.progression, res);
  } catch {
    /* progress is a nicety: never let it break the app */
  }
}

// Unlocks are shown one after another so several at once do not pile up.
const announceQueue = [];
let announcing = false;
function announceAchievements(list) {
  announceQueue.push(...list);
  if (!announcing) nextAnnouncement();
}
function nextAnnouncement() {
  const a = announceQueue.shift();
  if (!a) {
    announcing = false;
    return;
  }
  announcing = true;
  soundEngine.playLevelUp();
  slime.emitParticles('stars', 6);
  slime.triggerBounce(0.3, 2.2);
  showNotice(`🏆 ปลดล็อกความสำเร็จ: ${a.name} — ${a.desc} (+${a.reward} Magicules)`, () => {
    switchTab('achievements');
  });
  if (!settings.chat_open) showInsight({ text: `🏆 ${a.name}\n${a.desc} · +${a.reward} Magicules` }, { quick: true });
  setTimeout(nextAnnouncement, 3600);
}

function renderAchievements() {
  const p = progression;
  const root = els.achRoot;
  if (!p || !root) return;
  const list = p.achievementList || [];
  const total = p.achievementsTotal || list.length;
  const got = p.achievementsUnlocked || 0;
  const pct = total ? Math.round((got / total) * 100) : 0;
  const monsters = p.bestiary?.monsters || {};
  const skills = p.bestiary?.skills || {};

  const bestiary = MONSTER_INFO.map((m) => {
    const n = monsters[m.id] || 0;
    return (
      `<div class="ach-mon${n ? ' seen' : ''}${m.boss ? ' boss' : ''}" title="${esc(m.name)}">` +
      `<div class="ach-mon-face">${n ? esc(m.name[0]) : '?'}</div>` +
      `<div class="ach-mon-name">${n ? esc(m.name) : '???'}</div>` +
      `<div class="ach-mon-n">${n ? `×${n}` : m.boss ? 'บอส' : ''}</div></div>`
    );
  }).join('');

  const skillChips = Object.entries(SKILL_LEVELS)
    .map(([id, lv]) => {
      const n = skills[id] || 0;
      const unlocked = (p.unlockedSkills || []).includes(id);
      return `<span class="ach-skill${unlocked ? '' : ' locked'}" title="${unlocked ? '' : `ปลดล็อกที่ Lv.${lv}`}">${esc(SKILL_NAMES[id] || id)}${unlocked ? ` · ${n}` : ` · Lv.${lv}`}</span>`;
    })
    .join('');

  const row = (a) => {
    const done = Boolean(a.unlockedAt);
    const w = Math.round((Math.min(a.value, a.target) / Math.max(1, a.target)) * 100);
    const when = done ? new Date(a.unlockedAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : '';
    return (
      `<div class="ach-row${done ? ' done' : ''}">` +
      `<div class="ach-badge">${done ? '🏆' : a.secret ? '？' : '🔒'}</div>` +
      `<div class="ach-body"><div class="ach-name">${esc(a.name)}</div><div class="ach-desc">${esc(a.desc)}</div>` +
      `<div class="ach-bar"><i style="width:${w}%"></i></div></div>` +
      `<div class="ach-side">${done ? `<span class="ach-when">${esc(when)}</span>` : `<span>${a.secret ? '' : `${a.value}/${a.target}`}</span>`}<b>+${a.reward}</b></div></div>`
    );
  };

  const sections = (p.achievementCategories || [])
    .map((c) => {
      const items = list.filter((a) => a.category === c.id);
      if (!items.length) return '';
      const done = items.filter((a) => a.unlockedAt).length;
      const ordered = [...items.filter((a) => !a.unlockedAt), ...items.filter((a) => a.unlockedAt)];
      return `<div class="ach-sec"><div class="ach-sec-head"><span>${esc(c.name)}</span><span>${done}/${items.length}</span></div>${ordered.map(row).join('')}</div>`;
    })
    .join('');

  root.innerHTML =
    `<div class="ach-summary"><div class="ach-sum-top"><b>${got} / ${total}</b><span>ความสำเร็จที่ปลดล็อก</span><span class="ach-pct">${pct}%</span></div>` +
    `<div class="ach-bar big"><i style="width:${pct}%"></i></div></div>` +
    `<div class="ach-sec"><div class="ach-sec-head"><span>ตำรามอนสเตอร์</span><span>${MONSTER_INFO.filter((m) => monsters[m.id]).length}/${MONSTER_INFO.length}</span></div><div class="ach-bestiary">${bestiary}</div></div>` +
    `<div class="ach-sec"><div class="ach-sec-head"><span>สกิลที่ใช้</span></div><div class="ach-skills">${skillChips}</div></div>` +
    sections;
}

// ---------------------------------------------------------------------------
// Playbook: plan -> mock-up -> implement -> verify, driven by buttons
// ---------------------------------------------------------------------------
let playbooks = {};

const activePlaybook = () => playbooks[settings.active_session_id] || null;

function savePlaybooks() {
  api.saveSettings({ playbook: playbooks });
  renderPlaybookUi();
}

function renderPlaybookUi() {
  const pb = activePlaybook();
  els.btnPlaybook.textContent = pb ? `Playbook · ${pb.phase}/6` : 'Playbook';
  els.btnPlaybook.classList.toggle('on', Boolean(pb));
  const bar = els.playbookBar;
  bar.classList.toggle('hidden', !pb);
  bar.innerHTML = '';
  if (!pb) return;
  for (const p of PHASES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    const state = pb.done.includes(p.id) ? 'done' : p.id === pb.phase ? 'now' : '';
    chip.className = `pb-step ${state}`.trim();
    chip.title = `${p.title}: ${p.goal}`;
    chip.textContent = `${p.id}. ${p.short}`;
    chip.addEventListener('click', () => {
      playbooks[settings.active_session_id] = goTo(pb, p.id);
      savePlaybooks();
    });
    bar.appendChild(chip);
  }
}

// Sends the instructions for the current step as a message to the CLI.
async function runPlaybookPhase(extra = '') {
  const pb = activePlaybook();
  if (!pb) return;
  if (!settings.project_path) {
    showNotice('เลือกโฟลเดอร์โปรเจกต์ก่อน Playbook ถึงจะอ่านและอัปเดตเอกสารได้');
    return;
  }
  if (isBusy) {
    showNotice('รอ Mochi ตอบเสร็จก่อน แล้วลองอีกครั้ง');
    return;
  }
  await submitPromptText(`${phasePrompt(pb.phase, { title: pb.title })}${extra ? `\n\n${extra}` : ''}`);
}

// What the interactive blocks in a reply can do.
const widgetContext = {
  send: (text) => {
    if (isBusy) {
      showNotice('รอ Mochi ตอบเสร็จก่อน แล้วค่อยกดอีกครั้ง');
      return false;
    }
    queueEvent({ type: 'insight' });
    submitPromptText(text);
    return true;
  },
  // Approving a plan (step 2) or a mock-up (step 3) moves the Playbook on and asks for the next step in the same message.
  sendApproved: (kind, text) => {
    const pb = activePlaybook();
    const want = kind === 'plan' ? 2 : 3;
    if (!pb || pb.phase !== want) return widgetContext.send(text);
    if (isBusy) return widgetContext.send(text);
    playbooks[settings.active_session_id] = advance(pb);
    savePlaybooks();
    const next = playbooks[settings.active_session_id];
    return widgetContext.send(`${text}\n\n${phasePrompt(next.phase, { title: next.title })}`);
  }
};

async function renderPlaybookMenu() {
  const m = els.playbookMenu;
  const pb = activePlaybook();
  m.innerHTML = '';
  const add = (cls, html) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };
  add('hd', 'PLAYBOOK · ถาม → แผน → mock-up → เอกสาร → implement → สรุป');
  if (!pb) {
    menuItem(m, {
      label: 'เริ่ม Playbook ใหม่',
      desc: 'ใช้ข้อความในช่องพิมพ์เป็นไอเดียของฟีเจอร์ แล้วให้ Mochi ถามจนเข้าใจ',
      onPick: async () => {
        const idea = els.chatInput.value.trim();
        playbooks[settings.active_session_id] = startPlaybook(idea.slice(0, 120));
        els.chatInput.value = '';
        autoGrowInput();
        savePlaybooks();
        closePopups();
        await runPlaybookPhase(idea ? `ไอเดียของฉัน: ${idea}` : '');
      }
    });
  } else {
    add('note', `ฟีเจอร์: ${esc(pb.title || '(ยังไม่ตั้งชื่อ)')}`);
    for (const p of PHASES) {
      menuItem(m, {
        label: `${p.id}. ${p.title}`,
        desc: p.goal,
        selected: p.id === pb.phase,
        right: pb.done.includes(p.id) ? 'เสร็จ' : '',
        onPick: () => {
          playbooks[settings.active_session_id] = goTo(pb, p.id);
          savePlaybooks();
          renderPlaybookMenu();
        }
      });
    }
    menuItem(m, {
      label: `ทำขั้นที่ ${pb.phase} (ส่งคำสั่งให้ Mochi)`,
      onPick: () => {
        closePopups();
        runPlaybookPhase();
      }
    });
    if (pb.phase < 6) {
      menuItem(m, {
        label: `เสร็จขั้นนี้ ไปขั้นที่ ${pb.phase + 1}`,
        onPick: () => {
          playbooks[settings.active_session_id] = advance(pb);
          savePlaybooks();
          closePopups();
          runPlaybookPhase();
        }
      });
    }
    menuItem(m, {
      label: 'จบ Playbook นี้',
      onPick: () => {
        delete playbooks[settings.active_session_id];
        savePlaybooks();
        closePopups();
      }
    });
  }
  // Project documents the Playbook relies on.
  if (settings.project_path) {
    const st = await api.playbookDocsStatus(settings.project_path);
    const have = (st.docs || []).filter((d) => d.exists).length;
    const total = (st.docs || []).length;
    add('hd', `เอกสารโปรเจกต์ · ${have}/${total}`);
    menuItem(m, {
      label: have === total ? 'เอกสารครบแล้ว' : 'สร้างไฟล์ที่ยังขาด',
      desc: 'AGENTS.md, WORKFLOW.md, SECURITY.md, CODE_STYLE.md, ARCHITECTURE.md ... (ไม่เขียนทับไฟล์ที่มี)',
      disabled: have === total,
      onPick: async () => {
        closePopups();
        const res = await api.playbookScaffoldDocs(settings.project_path);
        if (res?.error) showNotice(res.error);
        else
          showNotice(
            `สร้างเอกสาร ${res.created.length} ไฟล์ (ข้ามที่มีอยู่แล้ว ${res.skipped.length}) — ขั้นที่ 4 จะให้ Mochi เติมเนื้อหา`
          );
      }
    });
  } else {
    add('note', 'เลือกโฟลเดอร์โปรเจกต์เพื่อสร้างและอ่านเอกสาร');
  }
}

els.btnPlaybook.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePopup(els.playbookMenu, els.btnPlaybook, renderPlaybookMenu);
});

// ---------------------------------------------------------------------------
// Idle companion: Mochi speaks up with a suggestion (and buttons) in the bubble
// ---------------------------------------------------------------------------
const toastActions = document.createElement('div');
toastActions.className = 'toast-actions hidden';
els.speechToast.appendChild(toastActions);
let companion = null;

function endInsightToast() {
  delete els.speechToast.dataset.kind;
  toastActions.classList.add('hidden');
  toastActions.innerHTML = '';
}

function runInsightAction(a) {
  hideToast();
  queueEvent({ type: 'insight' });
  if (a.type === 'prompt') {
    if (activeTab !== 'chat') switchTab('chat');
    setChatOpen(true);
    els.chatInput.value = a.value;
    autoGrowInput();
    els.chatInput.focus(); // the message is only drafted: the user decides to send it
  } else if (a.type === 'tab') {
    switchTab(a.value);
    setChatOpen(true);
  } else if (a.type === 'command') {
    BUILTIN_COMMANDS.find((c) => c.name === a.value)?.run();
  }
}

const MOOD_REACTION = {
  happy: () => slime.setState('happy', { effect: 'sparkles' }),
  excited: () => slime.setState('excited', { effect: 'exclaim' }),
  confused: () => slime.setState('confused', { duration: 3.5 }),
  idle: () => {
    slime.triggerBounce(0.22, 1.2);
    slime.emitParticles('exclaim', 1);
  }
};

// quick: a short remark with no buttons (food, practice) that does not interrupt.
function showInsight(insight, { quick = false } = {}) {
  if (settings.chat_open && quick) return;
  clearTimeout(toastTimer);
  toastTarget = null;
  toastBody.textContent = insight.text;
  toastMore.classList.add('hidden');
  toastBody.classList.remove('overflowing');
  els.speechToast.dataset.kind = 'insight';
  toastActions.innerHTML = '';
  if (!quick) {
    for (const a of insight.actions || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast-btn primary';
      b.textContent = a.label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        soundEngine.playClick();
        runInsightAction(a);
      });
      toastActions.appendChild(b);
    }
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'toast-btn';
    later.textContent = 'ไว้ก่อน';
    later.addEventListener('click', (e) => {
      e.stopPropagation();
      hideToast();
    });
    toastActions.appendChild(later);
    if (insight.id) {
      const never = document.createElement('button');
      never.type = 'button';
      never.className = 'toast-btn quiet';
      never.textContent = 'ไม่ต้องบอกเรื่องนี้อีก';
      never.addEventListener('click', (e) => {
        e.stopPropagation();
        companion?.mute(insight.id);
        hideToast();
      });
      toastActions.appendChild(never);
    }
  }
  toastActions.classList.toggle('hidden', quick);
  els.speechToast.classList.remove('hidden');
  updateWorkPill();
  soundEngine.playTypePop();
  if (!quick) (MOOD_REACTION[insight.mood] || MOOD_REACTION.idle)();
  const ms = quick ? 3800 : Math.min(20000, 9000 + insight.text.length * 60);
  toastTimer = setTimeout(hideToast, ms);
}

function companionState() {
  const typing = document.activeElement === els.chatInput && els.chatInput.value.trim().length > 0;
  const working = jobs.some((j) => j.status === 'running');
  const toastUp = !els.speechToast.classList.contains('hidden');
  return {
    busy: Boolean(
      settings.chat_open ||
      typing ||
      working ||
      toastUp ||
      slime.battle.active ||
      slime.state !== 'idle' ||
      slime.sleeping ||
      slime.practice
    ),
    cursorStillSec: slime.cursorStill,
    jobs,
    progression
  };
}

function startCompanion() {
  companion = createCompanion({
    prefs: settings.companion || COMPANION_DEFAULTS,
    memory: settings.companion_memory || null,
    getState: companionState,
    snapshot: () => api.companionSnapshot(),
    show: (insight) => showInsight(insight),
    save: ({ prefs, memory }) => {
      settings.companion = prefs;
      settings.companion_memory = memory;
      api.saveSettings({ companion: prefs, companion_memory: memory });
    }
  });
  companion.start();
}

async function renderCompanionMenu() {
  const m = els.toolsMenu;
  const prefs = companion?.prefs || COMPANION_DEFAULTS;
  m.innerHTML = '';
  const add = (cls, html) => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = html;
    m.appendChild(d);
    return d;
  };
  const switchRow = (label, on, onToggle, desc = '') => {
    const row = add(
      'mcp-row',
      `<span class="nm">${esc(label)}</span>${desc ? `<span class="ds">${esc(desc)}</span>` : ''}`
    );
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'sw';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      onToggle(!on);
      renderCompanionMenu();
    });
    row.appendChild(sw);
  };
  add('hd', 'COMPANION · Mochi ชวนคุยตอนว่าง');
  switchRow('Mochi พูดแนะนำตอนว่าง', prefs.enabled, (v) => companion?.setPrefs({ enabled: v }));
  const levels = [
    ['quiet', 'เงียบ (เฉพาะเรื่องสำคัญ)'],
    ['normal', 'ปกติ'],
    ['chatty', 'ช่างคุย']
  ];
  for (const [id, label] of levels) {
    menuItem(m, {
      label,
      selected: prefs.level === id,
      onPick: () => {
        companion?.setPrefs({ level: id });
        renderCompanionMenu();
      }
    });
  }
  add('hd', 'เรื่องที่ให้พูด');
  const cats = [
    ['work', 'งานและโปรเจกต์', 'git ที่ค้างอยู่ งานที่ล้มเหลว'],
    ['health', 'สุขภาพ', 'พักสายตา ดื่มน้ำ นอนดึก'],
    ['quest', 'ภารกิจและสตรีค', 'ใกล้เลเวลอัป ภารกิจรายวัน'],
    ['mood', 'ทักทาย', 'เช้า / กลับมาหลังพัก'],
    ['tip', 'ทริคการใช้งาน', 'ฟีเจอร์ที่อาจยังไม่รู้']
  ];
  for (const [id, label, desc] of cats) {
    switchRow(label, prefs.categories[id] !== false, (v) => companion?.setPrefs({ categories: { [id]: v } }), desc);
  }
  switchRow(
    'ดูข้อความที่ก๊อปไว้ (error / โค้ด)',
    prefs.clipboard,
    (v) => companion?.setPrefs({ clipboard: v }),
    'ปิดไว้เป็นค่าเริ่มต้น'
  );
  const row = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mi';
    b.innerHTML = `<span class="nm">${esc(label)}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    m.appendChild(b);
  };
  row('ลองให้ Mochi พูดตอนนี้เลย', async () => {
    closePopups();
    if (!(await companion?.preview())) showNotice('ตอนนี้ยังไม่มีอะไรจะแนะนำ');
  });
  row('เรียกคืนเรื่องที่ปิดไว้ ("ไม่ต้องบอกอีก")', () => {
    companion?.unmuteAll();
    showNotice('เรียกคืนเรื่องที่ปิดไว้แล้ว');
  });
  add('note', 'ข้อความที่ก๊อปจะถูกอ่านในเครื่องเท่านั้น ไม่ถูกบันทึกหรือส่งออกไปไหน ปุ่มที่แนะนำเพียงร่างข้อความไว้ให้ คุณเป็นคนกดส่งเอง');
}

els.speechToast.addEventListener('click', (e) => {
  if (els.speechToast.dataset.kind === 'insight') return; // its own buttons handle clicks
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
  const x = (clientX - (r.left + r.width / 2)) / (r.width * 0.36);
  const y = (clientY - (r.top + r.height * 0.5)) / (r.height * 0.25);
  return x * x + y * y <= 1;
}

// ---------------------------------------------------------------------------
// Hover-activated Quick Spotlight (appears above slime when chat is closed)
// ---------------------------------------------------------------------------
let spShowTimer = null;
let spHideTimer = null;

function syncSpotlightMeta() {
  if (!els.spMeta) return;
  const p = currentProvider();
  const proj = settings.project_path ? folderName(settings.project_path) : 'No project';
  const mod = modelLabel(p, settings.model);
  els.spMeta.textContent = `${proj} · ${p?.name || '-'} · ${mod}`;
}

function autoGrowSpotlight() {
  const box = els.spotlightInput;
  if (!box) return;
  box.style.height = 'auto';
  box.style.height = `${Math.min(Math.max(box.scrollHeight, 22), 110)}px`;
}

function isSpotlightOpen() {
  return Boolean(els.spotlight && !els.spotlight.classList.contains('hidden'));
}

function showSpotlight() {
  clearTimeout(spHideTimer);
  if (settings.chat_open || isDragging || isSpotlightOpen()) return;
  syncSpotlightMeta();
  els.spotlight.classList.remove('hidden');
  autoGrowSpotlight();
}

function hideSpotlight(force = false) {
  clearTimeout(spShowTimer);
  clearTimeout(spHideTimer);
  if (!isSpotlightOpen()) return;
  if (!force) {
    const focused = document.activeElement === els.spotlightInput;
    const hasDraft = Boolean(els.spotlightInput?.value.trim());
    if (focused || hasDraft) return;
  }
  els.spotlight.classList.add('hidden');
}

function scheduleSpotlightShow() {
  clearTimeout(spHideTimer);
  if (settings.chat_open || isDragging || isSpotlightOpen()) return;
  if (!spShowTimer) {
    spShowTimer = setTimeout(() => {
      spShowTimer = null;
      showSpotlight();
    }, 120);
  }
}

function scheduleSpotlightHide() {
  clearTimeout(spShowTimer);
  spShowTimer = null;
  if (!isSpotlightOpen()) return;
  clearTimeout(spHideTimer);
  spHideTimer = setTimeout(() => {
    spHideTimer = null;
    hideSpotlight(false);
  }, 340);
}

els.spMode?.addEventListener('click', (e) => {
  e.stopPropagation();
  setMode(settings.mode === 'ask' ? 'edit' : 'ask');
  soundEngine.playTypePop();
});
els.spMeta?.addEventListener('click', (e) => {
  e.stopPropagation();
  soundEngine.playClick();
  setChatOpen(true);
});
els.spOpenChat?.addEventListener('click', (e) => {
  e.stopPropagation();
  soundEngine.playClick();
  setChatOpen(true);
});
els.spotlightInput?.addEventListener('input', autoGrowSpotlight);
els.spotlightInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    els.spotlight.requestSubmit();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    els.spotlightInput.blur();
    hideSpotlight(true);
  }
});
els.spotlightInput?.addEventListener('blur', () => {
  if (!els.spotlightInput.value.trim()) scheduleSpotlightHide();
});
els.spotlight?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = els.spotlightInput.value.trim();
  if (!text || isBusy) return;
  els.spotlightInput.value = '';
  autoGrowSpotlight();
  els.spotlightInput.blur();
  hideSpotlight(true);
  await submitPromptText(text, { switchToChat: false });
});

window.addEventListener('mousemove', (e) => {
  if (isDragging || resizing || openDropdown) {
    setCapture(true);
    return;
  }
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const overPanel = !els.chatPanel.classList.contains('hidden') && Boolean(hit?.closest('#chat-panel'));
  const overSpotlight = isSpotlightOpen() && Boolean(hit?.closest('#spotlight'));
  const overToast = Boolean(hit?.closest('#speech-toast, #work-pill, .jobcopy'));
  const overSlime = overSlimeBody(e.clientX, e.clientY);
  setCapture(overPanel || overSpotlight || overToast || overSlime);

  if (!settings.chat_open) {
    if (overSlime || overSpotlight) scheduleSpotlightShow();
    else scheduleSpotlightHide();
  }
});

window.addEventListener('mouseleave', () => {
  if (!isDragging && !openDropdown) {
    setCapture(false);
    scheduleSpotlightHide();
  }
});

// ---------------------------------------------------------------------------
// Slime: click toggles chat, drag moves the window
// ---------------------------------------------------------------------------
let pointerDown = false;
let dragMoved = false;
const start = { sx: 0, sy: 0, wx: 0, wy: 0 };
const last = { sx: 0, sy: 0 };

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
    hideSpotlight(true);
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
  try {
    els.slimeZone.releasePointerCapture(e.pointerId);
  } catch {}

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

els.btnRefreshCli.addEventListener('click', () => rescanProviders());

els.btnBack.addEventListener('click', () => switchTab('chat'));
els.btnTabHistory.addEventListener('click', () => switchTab('history'));
els.jobsChip.addEventListener('click', () => switchTab('jobs'));

// ---------------------------------------------------------------------------
// Sending (shared by full Chat composer and hover Quick Spotlight)
// ---------------------------------------------------------------------------
async function submitPromptText(rawText, { switchToChat = true } = {}) {
  if (isBusy) return;
  const text = String(rawText || '').trim();
  if (!text) return;

  closeAllDropdowns();
  closePopups();
  if (switchToChat && activeTab !== 'chat') switchTab('chat');

  const sentFiles = attached;
  attached = [];
  renderAttachments();

  isBusy = true;
  // The box stays editable while Mochi works, so the next task can be drafted;
  // only sending waits.
  els.btnSend.disabled = true;
  if (els.spSend) els.spSend.disabled = true;
  autoGrowInput();

  appendUserBubble(sentFiles.length ? `${text}\n\nAttached: ${sentFiles.map((f) => f.name).join(', ')}` : text);
  soundEngine.playThinking(settings.effort);
  slime.setState('thinking', { effort: settings.effort });
  slime.startBattle({
    mode: settings.mode,
    effort: settings.effort,
    unlockedSkills: progression?.unlockedSkills || ['water_blade']
  });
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
    if (res?.progression) applyProgression(res.progression, res.rpgEvent);

    if (res?.assistantMsg) {
      const ok = !res.error && !/No response came back from the CLI/i.test(res.assistantMsg.content || '');
      if (ok && slime.battle.active) {
        queueEvent({ type: 'monster', id: slime.monsterId });
        flushEvents();
      }
      slime.finishBattle(ok);
      const { emotion, effect } = res.assistantMsg;
      soundEngine.playReply(emotion);
      slime.setState(emotion || 'happy', { effort: settings.effort, effect: effect || 'sparkles', duration: 5.5 });
      setVisualStatus(emotion || 'happy');
      if (stillHere()) await streamAssistantReply(res.assistantMsg);
      else showElsewhere(res.assistantMsg);
      if (res.memoryAdded?.length && stillHere()) noteRemembered(res.memoryAdded);
      setTimeout(() => {
        if (!isBusy && !isDragging) setVisualStatus('idle');
      }, 2500);
    }
  } catch (err) {
    slime.finishBattle(false);
    soundEngine.playReply('confused');
    slime.setState('error', { duration: 4 });
    setVisualStatus('error');
    const msg = { role: 'assistant', content: `Error: ${err.message || err}`, emotion: 'confused', effect: 'question' };
    if (stillHere()) await streamAssistantReply(msg);
    else showElsewhere(msg);
  } finally {
    isBusy = false;
    els.btnSend.disabled = false;
    if (els.spSend) els.spSend.disabled = false;
    if (settings.chat_open) els.chatInput.focus();
  }
}

els.chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isBusy) return;
  const text = els.chatInput.value.trim();
  if (!text) return;
  els.chatInput.value = '';
  await submitPromptText(text, { switchToChat: true });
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
api.onPetVisibility?.((visible) => (visible ? slime.resume() : slime.pause()));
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
    setTimeout(
      () => {
        m.el.remove();
        miniEls.delete(id);
        layoutMinis();
      },
      failed ? 1800 : 650
    );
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
  chatHeight: null,
  chatWidth: null,
  minHeight: 260,
  maxHeight: 720,
  defaultHeight: 516,
  minWidth: 428,
  maxWidth: 1000,
  defaultWidth: 428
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
    drag = {
      from: axis === 'y' ? e.screenY : e.screenX,
      start,
      next: start,
      sign: axis === 'y' && flipped() ? -growSign : growSign
    };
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
    try {
      el.releasePointerCapture(e.pointerId);
    } catch {}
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
  if (data.progression) applyProgression(data.progression);
  refreshTools();
  refreshChatLimits();
  playbooks = normalizePlaybookMap(settings.playbook);
  renderPlaybookUi();
  startCompanion();
  flushEvents(); // settles achievements an older save already qualifies for

  setTimeout(() => {
    slime.triggerBounce(0.24, 1.8);
  }, 350);
}

init();
