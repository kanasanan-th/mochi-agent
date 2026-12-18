import { soundEngine } from '../libs/sound';
import { setChatFxCasting } from '../components/chat-fx';
import { syncNavDrawer } from '../components/nav-drawer';
import { setInspectorTab } from '../components/right-inspector';
import { isFullscreen, setChatFullscreen } from './chat-size';
import { iconSvg } from '../libs/icons';
import { state } from '../store/state';
import { els } from '../store/elements';
import { STATUS_COLORS } from '../store/constants';
import { closePopups } from '../components/popup-menu';
import { renderJobs, renderLiveLogs } from './jobs';
import { renderSessions } from './sessions';
import { renderAchievements } from './achievements';
import { renderProductivity } from './productivity';
import { refreshPluginStudio, renderPlugins } from './plugins';
import { closeAllDropdowns } from '../components/dropdown';
import { autoGrowInput } from '../components/composer';
import { hideSpotlight } from '../components/spotlight';
import { hideToast } from '../components/toast';
import { updateWorkPill } from '../components/work-pill';
import { api } from '../libs/api';
import { rescanProviders } from '../context/project';
import { renderMessages } from './chat';
import { render as renderSettings } from './settings';
import { slime } from '../store/slime';
import { animateWobbly, clearWobbly } from '../libs/wobbly';
import type { UiTab } from '../types/ui';

export function setVisualStatus(status: string, effort: string = state.settings.effort) {
  setChatFxCasting(status === 'thinking');
  const key = status === 'thinking' && effort === 'high' ? 'thinking_high' : status;
  els.statusDot.style.background = STATUS_COLORS[key] || STATUS_COLORS.idle;
  const labels: Record<string, string> = {
    idle: 'Ready',
    dragging: 'Moving',
    happy: 'Done',
    excited: 'Done',
    confused: 'Needs a look',
    error: 'Failed'
  };
  els.statusLabel.textContent = status === 'thinking' ? `Working · ${effort}` : labels[status] || status;
}
export function switchTab(tab: UiTab) {
  state.activeTab = tab;
  els.chatPanel.dataset.tab = tab;
  els.viewChat.classList.toggle('hidden', tab !== 'chat');
  els.viewJobs.classList.toggle('hidden', tab !== 'jobs');
  els.viewHistory.classList.toggle('hidden', tab !== 'history');
  els.viewAch.classList.toggle('hidden', tab !== 'achievements');
  els.viewProductivity.classList.toggle('hidden', tab !== 'productivity');
  els.viewPlugins.classList.toggle('hidden', tab !== 'plugins');
  els.viewSettings.classList.toggle('hidden', tab !== 'settings');
  // Chat is the home view; Jobs and Chats open on top of it with a back arrow.
  els.btnBack.classList.toggle('hidden', tab === 'chat');
  els.avatar.classList.toggle('hidden', tab !== 'chat');
  els.btnTabHistory.classList.toggle('hidden', tab !== 'chat');
  els.viewTitle.textContent =
    tab === 'jobs'
      ? 'Jobs'
      : tab === 'history'
        ? 'Chats'
        : tab === 'achievements'
          ? 'Achievements'
          : tab === 'productivity'
            ? 'Focus'
            : tab === 'plugins'
              ? 'Plugins'
              : tab === 'settings'
                ? 'Settings'
                : 'Mochi';
  els.composerForm.classList.toggle('hidden', tab !== 'chat');
  closePopups();
  if (tab === 'chat') setUnread(0);
  if (tab === 'jobs') {
    renderJobs();
    renderLiveLogs();
  }
  if (tab === 'history') renderSessions();
  syncNavDrawer();
  if (tab === 'achievements') renderAchievements();
  if (tab === 'productivity') renderProductivity();
  if (tab === 'plugins') {
    renderPlugins();
    void refreshPluginStudio();
  }
  if (tab === 'settings') renderSettings();
}
// Bottom context bar replaces the old top settings drawer.
export function queueSettingsSummary() {}
export function setUnread(n: number) {
  state.unreadCount = n;
  els.chatUnread.textContent = String(n);
  els.chatUnread.classList.toggle('hidden', n === 0);
  updateSlimeBadge();
}
// The same count on the slime itself, while the chat is minimised.
export function updateSlimeBadge() {
  const show = state.unreadCount > 0 && !state.settings.chat_open;
  els.slimeBadge.classList.toggle('hidden', !show);
  if (show) els.slimeBadge.textContent = String(state.unreadCount);
}
// ---------------------------------------------------------------------------
// Chat rendering
// ---------------------------------------------------------------------------
/* `animate` is false when the app restores the saved state at start-up, so the chat does not spring out on launch. */
export function setChatOpen(open: boolean, animate = true) {
  const was = state.settings.chat_open;
  state.settings.chat_open = Boolean(open);
  closeAllDropdowns();
  closePopups();
  if (state.settings.chat_open) {
    // Carry over any drafted text from Spotlight into the full chat composer.
    const draft = els.spotlightInput?.value || '';
    if (draft && !els.chatInput.value) {
      els.chatInput.value = draft;
      els.spotlightInput.value = '';
      autoGrowInput();
    }
    hideSpotlight(true);
    clearWobbly(els.chatPanel);
    els.chatPanel.classList.remove('hidden');
    if (animate && !was) {
      slime.chatReact(true);
      void animateWobbly(els.chatPanel, els.slimeZone, 'open');
    }
    hideToast();
    if (state.activeTab === 'chat') setUnread(0);
    setTimeout(() => els.chatInput.focus(), 60);
  } else if (!state.settings.chat_open && isFullscreen()) {
    els.chatPanel.classList.add('hidden');
    void setChatFullscreen(false);
  } else if (animate && was && !els.chatPanel.classList.contains('hidden')) {
    /* The panel is sucked into the slime, then hidden for real once the animation has ended. */
    void animateWobbly(els.chatPanel, els.slimeZone, 'close').then(() => {
      if (state.settings.chat_open) return; /* it was opened again meanwhile */
      els.chatPanel.classList.add('hidden');
      clearWobbly(els.chatPanel);
      slime.chatReact(false);
    });
  } else {
    els.chatPanel.classList.add('hidden');
  }
  updateSlimeBadge();
  updateWorkPill();
  api.saveSettings({ chat_open: state.settings.chat_open });
}
export function renderSoundIcon() {
  els.soundIcon.innerHTML = iconSvg(state.settings.sound_enabled ? 'sound' : 'mute', 12);
}
export function bindShell(): void {
  // ---------------------------------------------------------------------------
  // Header controls
  // ---------------------------------------------------------------------------
  els.btnClose.addEventListener('click', () => {
    soundEngine.playClick();
    setChatOpen(false);
  });
  els.btnSound.addEventListener('click', () => {
    state.settings.sound_enabled = !state.settings.sound_enabled;
    soundEngine.setEnabled(state.settings.sound_enabled);
    renderSoundIcon();
    if (state.settings.sound_enabled) soundEngine.playClick();
    api.saveSettings({ sound_enabled: state.settings.sound_enabled });
  });
  els.btnRefreshCli.addEventListener('click', () => rescanProviders());
  els.btnBack.addEventListener('click', () => switchTab('chat'));
  els.btnTabHistory.addEventListener('click', () => switchTab('history'));
  els.btnSettings.addEventListener('click', () => switchTab(state.activeTab === 'settings' ? 'chat' : 'settings'));
  els.privacyIndicator.addEventListener('click', () => {
    soundEngine.playClick();
    switchTab('settings');
  });
  /* Keep the user on the chat view while inspecting running/background jobs in the right inspector. */
  els.jobsChip.addEventListener('click', () => {
    soundEngine.playClick();
    setInspectorTab(state.inspectorTab === 'proc' ? null : 'proc');
  });
  api.onTrayToggleChat(() => {
    soundEngine.playClick();
    setChatOpen(!state.settings.chat_open);
  });
  api.onTrayClearHistory(() => renderMessages([]));
  api.onPetVisibility?.((visible) => (visible ? slime.resume() : slime.pause()));
  api.onTrayOpenChat?.(() => {
    soundEngine.playClick();
    if (state.activeTab !== 'chat') switchTab('chat');
    setChatOpen(true);
  });
}
