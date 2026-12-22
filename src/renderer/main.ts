import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import './styles.css';

import { soundEngine } from './libs/sound';
import { hydrateIcons } from './libs/icons';
import { normalizePlaybookMap } from './logic/playbook';
import { api } from './libs/api';
import { state } from './store/state';
import { slime } from './store/slime';
import { bindCard } from './components/profile-card';
import { bindProgression, applyProgression, flushEvents } from './pages/progression';
import { bindDropdown } from './components/dropdown';
import { initSettings, syncPrivacyIndicator } from './pages/settings';
import { bindBranchMenu, refreshBranches } from './components/branch-menu';
import { bindUsageCard } from './components/usage-card';
import {
  applyDetectedProviders,
  renderEffortDropdown,
  renderModelDropdown,
  renderProjectDropdown,
  renderProviderDropdown,
  renderScopeDropdown
} from './context/project';
import { bindJobs, renderJobs } from './pages/jobs';
import { bindSessions, renderSessions } from './pages/sessions';
import { bindMenus, renderModeButton } from './components/composer-menus';
import { bindTools, refreshTools } from './pages/tools';
import { bindAttachments } from './components/attachments';
import { bindBubble } from './components/bubble';
import { bindToast } from './components/toast';
import { bindPlaybook, renderPlaybookUi } from './pages/playbook';
import { bindPwPermission } from './components/pw-permission';
import { bindHelperCard } from './components/helper-card';
import { bindProductivity, initProductivity } from './pages/productivity';
import { bindCompanion, startCompanion } from './pages/companion';
import { bindSpotlight } from './components/spotlight';
import { initChatFx } from './components/chat-fx';
import { bindNavDrawer, syncNavDrawer } from './components/nav-drawer';
import { bindRightInspector, refreshInspector } from './components/right-inspector';
import { bindThrough } from './components/click-through';
import { bindZone } from './pages/slime-zone';
import { bindShell, renderSoundIcon, setChatOpen, setVisualStatus } from './pages/shell';
import { bindComposer } from './components/composer';
import { applyLayoutFlip, bindSize, refreshChatLimits } from './pages/chat-size';
import { bindPill } from './components/work-pill';
import { renderMessages } from './pages/chat';

/*
 * Every module registers its listeners in a bind function. They are called here, in the order the
 * listeners were registered when this was a single file, before the first render.
 */
bindCard();
bindProgression();
bindDropdown();
bindBranchMenu();
bindUsageCard();
bindJobs();
bindSessions();
bindMenus();
bindTools();
bindAttachments();
bindBubble();
bindToast();
bindPlaybook();
bindPwPermission();
bindHelperCard();
bindProductivity();
bindCompanion();
bindSpotlight();
initChatFx();
bindNavDrawer();
bindRightInspector();
bindThrough();
bindZone();
bindShell();
bindComposer();
bindSize();
bindPill();

async function init(): Promise<void> {
  hydrateIcons();
  await initSettings();

  const data = await api.getInitialState();
  state.providers = data.providers || [];
  state.recentProjects = data.recentProjects || [];
  state.scopes = data.scopes || [''];
  state.sessions = data.sessions || [];
  state.jobs = data.jobs || [];
  state.settings = { ...state.settings, ...(data.settings || {}) };
  slime.setMode(state.settings.mode);
  renderModeButton();
  applyLayoutFlip(state.settings.layout_flipped);

  soundEngine.setEnabled(state.settings.sound_enabled);
  renderSoundIcon();
  renderProjectDropdown();
  renderScopeDropdown();
  void refreshBranches();
  renderProviderDropdown();
  renderModelDropdown();
  renderEffortDropdown();
  renderMessages(data.messages || []);
  renderJobs();
  renderSessions();
  syncNavDrawer();
  refreshInspector();
  setChatOpen(state.settings.chat_open, false);
  setVisualStatus('idle');
  state.ready = true;
  if (data.progression) applyProgression(data.progression);
  refreshTools();
  refreshChatLimits();
  state.playbooks = normalizePlaybookMap(state.settings.playbook);
  renderPlaybookUi();
  void initProductivity();
  startCompanion();
  syncPrivacyIndicator();
  flushEvents(); // settles achievements an older save already qualifies for

  api.onProvidersUpdated((providers) => {
    if (!state.ready) return;
    applyDetectedProviders(providers);
  });

  setTimeout(() => {
    slime.triggerBounce(0.24, 1.8);
  }, 350);
}

init();
