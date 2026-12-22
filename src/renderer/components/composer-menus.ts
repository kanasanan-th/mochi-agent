import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { slime } from '../store/slime';
import { queueSettingsSummary } from '../pages/shell';
import { refreshEmptyState } from '../pages/chat';
import { api } from '../libs/api';
import { renderSteps, stepModeLabel, stepsEnabled, toggleSteps } from './step-bar';
import { closePopups, menuItem, popupOpen, togglePopup } from './popup-menu';
import { addFilesFromDialog, attachClipboardImage, attachScreenshot } from './attachments';
import { pickProjectFolder } from '../context/project';
import { startSlash } from './slash-menu';
import { enabledMcpCount, renderToolsMenu } from '../pages/tools';
import { folderName } from '../utils/format';
import type { ChatMode } from '../../shared/types/slime-api';

// ---------------------------------------------------------------------------
// Composer: + menu, permission mode, files given to Mochi
// ---------------------------------------------------------------------------
/* Ask = read-only, Edit = the agent may change files (and every change can be
   reviewed and undone). */
export const modeBtn = els.btnMode;
export function renderModeButton() {
  const ask = state.settings.mode === 'ask';
  modeBtn.innerHTML = `${iconSvg(ask ? 'eye' : 'edit', 13)}${ask ? 'Ask' : `Edit${stepModeLabel()}`}<span class="chev"></span>`;
  modeBtn.classList.toggle('ask', ask);
  modeBtn.title = ask
    ? 'Ask mode: Mochi only reads and answers, it will not change files.'
    : 'Edit mode: Mochi may change files in the project; every change can be reviewed and undone.';
  if (els.spMode) {
    els.spMode.innerHTML = `${iconSvg(ask ? 'eye' : 'edit', 13)}${ask ? 'Ask' : 'Edit'}`;
    els.spMode.classList.toggle('ask', ask);
  }
}
export function setMode(mode: ChatMode) {
  state.settings.mode = mode;
  slime.setMode(mode);
  renderSteps();
  refreshEmptyState();
  queueSettingsSummary();
  api.saveSettings({ mode });
  soundEngine.playTypePop();
}
export function renderPlusMenu() {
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
    right: state.settings.mode === 'ask' ? 'Ask ›' : 'Edit ›',
    onPick: () => setTimeout(() => togglePopup(els.modeMenu, els.btnMode, renderModeMenu), 0)
  });
}
export function renderModeMenu() {
  const m = els.modeMenu;
  m.innerHTML = '';
  const scope = state.settings.project_path
    ? `${folderName(state.settings.project_path)}${state.settings.scope_path ? ' / ' + state.settings.scope_path : ''}`
    : 'the selected project';
  const hd = document.createElement('div');
  hd.className = 'hd';
  hd.textContent = `WHAT MOCHI MAY DO IN ${scope.toUpperCase()}`;
  m.appendChild(hd);
  const pick = (mode: ChatMode) => () => setMode(mode);
  menuItem(m, {
    icon: 'eye',
    label: 'Ask',
    desc: 'Reads and answers. Never changes files.',
    selected: state.settings.mode === 'ask',
    onPick: pick('ask')
  });
  menuItem(m, {
    icon: 'edit',
    label: 'Edit',
    desc: 'Changes files inside the scope. Every change can be reviewed and undone.',
    selected: state.settings.mode !== 'ask',
    onPick: pick('edit')
  });
  menuItem(m, {
    icon: 'check',
    label: `ทำตามขั้นตอน: ${stepsEnabled() ? 'เปิด' : 'ปิด'}`,
    desc: 'งานใหม่ในโหมด Edit ต้องผ่าน ถาม แผน และ mock-up ก่อนแก้ไฟล์ (เปิดแยกแต่ละโปรเจกต์)',
    selected: stepsEnabled(),
    disabled: !state.settings.project_path,
    onPick: () => void toggleSteps()
  });
  menuItem(m, {
    icon: 'lock',
    label: 'Full access',
    desc: 'Also runs any command and network. Not offered yet.',
    disabled: true
  });
}
export function bindMenus(): void {
  els.btnPlus.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopup(els.plusMenu, els.btnPlus, renderPlusMenu);
  });
  els.btnMode.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopup(els.modeMenu, els.btnMode, renderModeMenu);
  });
  document.addEventListener('click', (e) => {
    if (popupOpen() && !(e.target instanceof Element && e.target.closest('.menu-anchor, .menu'))) closePopups();
  });
}
