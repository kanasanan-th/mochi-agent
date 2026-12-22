import { renderSteps, resetSteps } from '../components/step-bar';
import { formatModelLabel, reconcileSelection } from '../logic/model-format';
import { refreshBranches } from '../components/branch-menu';
import { soundEngine } from '../libs/sound';
import { iconSvg } from '../libs/icons';
import { providerLogoSvg } from '../libs/provider-icons';
import { state } from '../store/state';
import { addItem, addMenuSep, closeAllDropdowns } from '../components/dropdown';
import { api } from '../libs/api';
import { dd, els } from '../store/elements';
import { esc, folderName } from '../utils/format';
import { syncSpotlightMeta } from '../components/spotlight';
import { refreshTools } from '../pages/tools';
import { refreshPluginStudio } from '../pages/plugins';
import { queueSettingsSummary } from '../pages/shell';
import { refreshEmptyState } from '../pages/chat';
import { syncNavDrawer } from '../components/nav-drawer';
import { refreshInspector } from '../components/right-inspector';
import { EFFORT_OPTIONS } from '../store/constants';
import { slime } from '../store/slime';
import type { Provider, ProjectResult } from '../../shared/types/slime-api';

export function currentProvider(): Provider | undefined {
  return state.providers.find((p) => p.id === state.settings.provider) || state.providers[0];
}
export function modelLabel(provider: Provider | undefined, id: string) {
  return formatModelLabel(provider, id);
}
export async function pickProjectFolder() {
  closeAllDropdowns();
  soundEngine.playClick();
  const res = await api.pickProjectFolder();
  if (res && !res.canceled) applyProject(res);
}
export function renderProjectDropdown() {
  const { val, menu, btn } = dd.project;
  val.textContent = state.settings.project_path ? folderName(state.settings.project_path) : 'No project';
  btn.title = state.settings.project_path || 'Choose a project folder';
  menu.innerHTML = '';
  syncSpotlightMeta();

  if (state.recentProjects.length === 0) {
    addItem(menu, { html: '<span class="dd-left">No recent projects</span>', disabled: true });
  }
  for (const p of state.recentProjects) {
    addItem(menu, {
      html: `<span class="dd-left">${esc(folderName(p))}</span><small>${esc(p)}</small>`,
      selected: p === state.settings.project_path,
      title: p,
      onPick: async () => {
        const res = await api.setProjectFolder(p);
        if (res && !('error' in res)) applyProject(res);
      }
    });
  }
  addMenuSep(menu);
  addItem(menu, {
    html: `<span class="dd-left">${iconSvg('folder', 14)}Open folder…</span>`,
    onPick: () => pickProjectFolder()
  });
  menu.lastElementChild?.classList.add('dd-action');
}
export function applyProject(res: ProjectResult) {
  state.settings.project_path = res.projectPath;
  state.settings.scope_path = '';
  state.recentProjects = res.recentProjects || state.recentProjects;
  state.scopes = res.scopes || [''];
  renderProjectDropdown();
  renderScopeDropdown();
  refreshEmptyState();
  resetSteps();
  syncNavDrawer();
  refreshInspector();
  void refreshBranches();
  refreshTools();
  void refreshPluginStudio();
  soundEngine.playTypePop();
}
export function renderScopeDropdown() {
  const { val, menu, btn } = dd.scope;
  const hasProject = Boolean(state.settings.project_path);
  btn.disabled = !hasProject;
  btn.style.opacity = hasProject ? '1' : '0.45';
  val.textContent = state.settings.scope_path ? state.settings.scope_path : 'all';
  btn.title = hasProject
    ? `Agent works only in: ${state.settings.project_path}${state.settings.scope_path ? '/' + state.settings.scope_path : ''}`
    : 'Choose a project first';
  menu.innerHTML = '';

  for (const s of state.scopes) {
    addItem(menu, {
      html: `<span class="dd-left">${s ? esc(s) : '/ (whole project)'}</span>`,
      selected: s === state.settings.scope_path,
      onPick: async () => {
        const res = await api.setProjectScope({ projectPath: state.settings.project_path, scopePath: s });
        state.settings.scope_path = res.scopePath;
        renderScopeDropdown();
        refreshEmptyState();
        soundEngine.playTypePop();
      }
    });
  }
}
export function applyDetectedProviders(providers: Provider[]) {
  state.providers = providers;
  const rec = reconcileSelection(state.providers, state.settings.provider, state.settings.model);
  if (rec.changed) {
    state.settings.provider = rec.provider;
    state.settings.model = rec.model;
    api.saveSettings({ provider: state.settings.provider, model: state.settings.model });
  }
  renderProviderDropdown();
  renderModelDropdown();
  refreshTools();
}
export async function rescanProviders() {
  soundEngine.playClick();
  if (els.btnRefreshCli) els.btnRefreshCli.disabled = true;
  applyDetectedProviders(await api.detectProviders());
  if (els.btnRefreshCli) els.btnRefreshCli.disabled = false;
}
export function renderProviderDropdown() {
  const active = currentProvider();
  const activeLogo = providerLogoSvg(active?.id, 14);
  els.providerLogo.innerHTML = activeLogo;
  els.spProviderLogo.innerHTML = activeLogo;
  syncSpotlightMeta();

  for (const target of [dd.provider, dd.spProvider]) {
    const { val, menu } = target;
    val.textContent = active ? active.name : '-';
    menu.innerHTML = '';

    for (const p of state.providers) {
      addItem(menu, {
        html: `<span class="dd-left"><span class="dd-dot ${p.available ? 'on' : 'off'}"></span>${providerLogoSvg(p.id, 14)}${esc(p.name)}</span>${
          p.available ? '' : '<small>not found</small>'
        }`,
        selected: p.id === state.settings.provider,
        disabled: !p.available,
        onPick: () => {
          state.settings.provider = p.id;
          renderSteps(); /* some providers never change files */
          const first = p.models?.[0]?.id || 'default';
          state.settings.model = p.models?.some((m) => m.id === state.settings.model) ? state.settings.model : first;
          renderProviderDropdown();
          renderModelDropdown();
          api.saveSettings({ provider: state.settings.provider, model: state.settings.model });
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
}
export function renderModelDropdown() {
  const active = currentProvider();
  const list = active?.models?.length ? active.models : [{ id: 'default', label: 'Default' }];
  if (!list.some((m) => m.id === state.settings.model)) {
    state.settings.model = list[0].id;
    api.saveSettings({ model: state.settings.model });
  }

  const activeLabel = modelLabel(active, state.settings.model);
  syncSpotlightMeta();

  for (const target of [dd.model, dd.spModel]) {
    const { val, menu, btn } = target;
    val.textContent = activeLabel;
    btn.title = state.settings.model;
    menu.innerHTML = '';

    for (const m of list) {
      const display = modelLabel(active, m.id);
      addItem(menu, {
        html: `<span class="dd-left">${esc(display)}</span>`,
        selected: m.id === state.settings.model,
        title: m.id,
        onPick: () => {
          state.settings.model = m.id;
          renderModelDropdown();
          api.saveSettings({ model: state.settings.model });
          soundEngine.playTypePop();
        }
      });
    }
  }
}
export function renderEffortDropdown() {
  queueSettingsSummary();
  const current = EFFORT_OPTIONS.find((e) => e.id === state.settings.effort) || EFFORT_OPTIONS[1];
  for (const meter of [els.effortMeter, els.spEffortMeter]) {
    [...meter.children].forEach((bar, i) => bar.classList.toggle('on', i < current.level));
  }

  for (const target of [dd.effort, dd.spEffort]) {
    const { val, menu } = target;
    val.textContent = current.label;
    menu.innerHTML = '';

    for (const opt of EFFORT_OPTIONS) {
      addItem(menu, {
        html: `<span class="dd-left">${opt.label}</span><small>${opt.hint}</small>`,
        selected: opt.id === state.settings.effort,
        onPick: () => {
          state.settings.effort = opt.id;
          renderEffortDropdown();
          api.saveSettings({ effort: state.settings.effort });
          soundEngine.playTypePop();
          if (opt.id === 'high') {
            slime.emitParticles('runes', 1);
            slime.triggerBounce(0.2, 1.2);
          }
        }
      });
    }
  }
}
