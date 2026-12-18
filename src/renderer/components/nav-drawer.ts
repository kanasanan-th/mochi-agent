import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { folderName } from '../utils/format';
import { switchTab } from '../pages/shell';
import { newChat } from '../pages/sessions';

const WIDE_MIN_PX = 720;

const canPin = (): boolean => els.chatPanel.clientWidth >= WIDE_MIN_PX;

export function syncNavDrawer(): void {
  const docked = state.drawerPinned && canPin();
  els.chatPanel.classList.toggle('drawer-docked', docked);
  els.navDrawer.classList.toggle('open', !docked && state.drawerOpen);
  els.navScrim.classList.toggle('hidden', docked || !state.drawerOpen);
  els.btnDrawer.classList.toggle('hidden', docked);
  els.btnDrawer.setAttribute('aria-expanded', String(docked || state.drawerOpen));
  els.btnDrawerPin.classList.toggle('active', state.drawerPinned);
  els.btnDrawerPin.title = state.drawerPinned ? 'Unpin sidebar' : 'Pin sidebar open';
  els.btnDrawerPin.setAttribute('aria-label', els.btnDrawerPin.title);

  els.drawerProject.textContent = state.settings.project_path ? folderName(state.settings.project_path) : 'No project';
  els.drawerProject.title = state.settings.project_path || 'No project selected';
  els.drawerChatsCount.textContent = String(state.sessions.length);

  const prog = state.progression;
  if (prog) {
    const unlocked = Object.keys(prog.achievements || {}).length;
    els.drawerAchCount.textContent = String(unlocked);
    const pct = prog.xpNeeded > 0 ? Math.min(100, Math.round((prog.xp / prog.xpNeeded) * 100)) : 0;
    els.drawerLvLabel.textContent = `Lv.${prog.level} ${prog.rank.name}`;
    els.drawerXpPct.textContent = `${pct}%`;
    els.drawerXpFill.style.width = `${pct}%`;
  }

  els.btnDrawerChat.classList.toggle('active', state.activeTab === 'chat');
  els.btnDrawerFocus.classList.toggle('active', state.activeTab === 'productivity');
  els.btnTabHistory.classList.toggle('active', state.activeTab === 'history');
  els.btnDrawerAch.classList.toggle('active', state.activeTab === 'achievements');
  els.btnDrawerPlugins.classList.toggle('active', state.activeTab === 'plugins');
  els.btnSettings.classList.toggle('active', state.activeTab === 'settings');
}

export function setDrawerOpen(open: boolean): void {
  state.drawerOpen = Boolean(open);
  syncNavDrawer();
}

export function closeDrawerIfFloating(): void {
  if (!state.drawerPinned || !canPin()) {
    state.drawerOpen = false;
    syncNavDrawer();
  }
}

export function bindNavDrawer(): void {
  els.btnDrawer.addEventListener('click', () => {
    soundEngine.playClick();
    setDrawerOpen(!state.drawerOpen);
  });
  els.btnDrawerClose.addEventListener('click', () => {
    soundEngine.playClick();
    setDrawerOpen(false);
  });
  els.navScrim.addEventListener('click', () => setDrawerOpen(false));
  els.btnDrawerPin.addEventListener('click', () => {
    soundEngine.playClick();
    state.drawerPinned = !state.drawerPinned;
    state.drawerOpen = state.drawerPinned;
    syncNavDrawer();
  });
  els.btnDrawerNew.addEventListener('click', () => {
    closeDrawerIfFloating();
    void newChat();
  });
  els.btnDrawerChat.addEventListener('click', () => {
    soundEngine.playClick();
    switchTab('chat');
    closeDrawerIfFloating();
  });
  els.btnDrawerFocus.addEventListener('click', () => {
    soundEngine.playClick();
    switchTab('productivity');
    closeDrawerIfFloating();
  });
  els.btnDrawerAch.addEventListener('click', () => {
    soundEngine.playClick();
    switchTab('achievements');
    closeDrawerIfFloating();
  });
  els.btnDrawerPlugins.addEventListener('click', () => {
    soundEngine.playClick();
    switchTab('plugins');
    closeDrawerIfFloating();
  });
  els.btnDrawerRpg.addEventListener('click', () => {
    soundEngine.playClick();
    closeDrawerIfFloating();
    els.btnLevel.click();
  });

  /* Close floating drawer after picking any of the existing buttons inside it. */
  for (const btn of [els.btnTabHistory, els.btnRefreshCli, els.btnSettings]) {
    btn.addEventListener('click', () => closeDrawerIfFloating());
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.drawerOpen && !els.chatPanel.classList.contains('drawer-docked')) {
      setDrawerOpen(false);
    }
  });

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => syncNavDrawer()).observe(els.chatPanel);
  }
  syncNavDrawer();
}
