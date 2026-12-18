import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { folderName } from '../utils/format';
import { closeAllDropdowns } from './dropdown';
import { setMode } from './composer-menus';
import { setChatOpen } from '../pages/shell';
import { submitPromptText } from '../pages/chat';
import type { Timer } from '../types/ui';

// ---------------------------------------------------------------------------
// Hover-activated Quick Spotlight (appears above slime when chat is closed)
// ---------------------------------------------------------------------------
let spShowTimer: Timer | null = null;
let spHideTimer: Timer | null = null;
export function syncSpotlightMeta() {
  if (!els.spMeta) return;
  const proj = state.settings.project_path ? folderName(state.settings.project_path) : 'No project';
  els.spMeta.textContent = proj;
}
export function autoGrowSpotlight() {
  const box = els.spotlightInput;
  if (!box) return;
  box.style.height = 'auto';
  box.style.height = `${Math.min(Math.max(box.scrollHeight, 22), 110)}px`;
}
export function isSpotlightOpen() {
  return Boolean(els.spotlight && !els.spotlight.classList.contains('hidden'));
}
export function showSpotlight() {
  clearTimeout(spHideTimer ?? undefined);
  if (state.settings.chat_open || state.isDragging || isSpotlightOpen()) return;
  syncSpotlightMeta();
  els.spotlight.classList.remove('hidden');
  autoGrowSpotlight();
}
export function hideSpotlight(force = false) {
  clearTimeout(spShowTimer ?? undefined);
  clearTimeout(spHideTimer ?? undefined);
  if (!isSpotlightOpen()) return;
  if (!force) {
    const focused = document.activeElement instanceof Node && els.spotlight.contains(document.activeElement);
    const hasDraft = Boolean(els.spotlightInput?.value.trim());
    const hasOpenMenu = Boolean(state.openDropdown && els.spotlight.contains(state.openDropdown));
    if (focused || hasDraft || hasOpenMenu) return;
  } else if (state.openDropdown && els.spotlight.contains(state.openDropdown)) {
    closeAllDropdowns();
  }
  els.spotlight.classList.add('hidden');
}
export function scheduleSpotlightShow() {
  clearTimeout(spHideTimer ?? undefined);
  if (state.settings.chat_open || state.isDragging || isSpotlightOpen()) return;
  if (!spShowTimer) {
    spShowTimer = setTimeout(() => {
      spShowTimer = null;
      showSpotlight();
    }, 120);
  }
}
export function scheduleSpotlightHide() {
  clearTimeout(spShowTimer ?? undefined);
  spShowTimer = null;
  if (!isSpotlightOpen()) return;
  clearTimeout(spHideTimer ?? undefined);
  spHideTimer = setTimeout(() => {
    spHideTimer = null;
    hideSpotlight(false);
  }, 340);
}
export function bindSpotlight(): void {
  els.spMode?.addEventListener('click', (e) => {
    e.stopPropagation();
    setMode(state.settings.mode === 'ask' ? 'edit' : 'ask');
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
  els.spotlightInput?.addEventListener('blur', (e) => {
    const next = e.relatedTarget;
    if (next instanceof Node && els.spotlight.contains(next)) return;
    if (!els.spotlightInput.value.trim()) scheduleSpotlightHide();
  });
  els.spotlight?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = els.spotlightInput.value.trim();
    if (!text || state.isBusy) return;
    els.spotlightInput.value = '';
    autoGrowSpotlight();
    els.spotlightInput.blur();
    hideSpotlight(true);
    await submitPromptText(text, { switchToChat: false });
  });
}
