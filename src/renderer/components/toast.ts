import { renderMarkdown } from '../libs/markdown';
import { stripBlocks } from '../logic/playbook';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { endInsightToast } from '../pages/companion';
import { updateWorkPill } from './work-pill';
import { handleLinkClick } from './bubble';
import { setChatOpen, switchTab } from '../pages/shell';

// ---------------------------------------------------------------------------
// Floating speech bubble (shown while the chat is minimised)
// ---------------------------------------------------------------------------
export const toastBody = document.createElement('div');
export const toastMore = document.createElement('div');
export function syncToastOverflow() {
  const over = toastBody.scrollHeight > toastBody.clientHeight + 2;
  toastBody.classList.toggle('overflowing', over);
  toastMore.classList.toggle('hidden', !over);
  return over;
}
export function showToast(
  content: string,
  { typing = false, targetBubble = null }: { typing?: boolean; targetBubble?: HTMLElement | null } = {}
) {
  clearTimeout(state.toastTimer ?? undefined);
  endInsightToast();
  state.toastTarget = targetBubble;
  toastBody.innerHTML = content ? renderMarkdown(content) : '';
  els.speechToast.classList.remove('hidden');
  updateWorkPill();
  if (!typing) syncToastOverflow();
}
export function updateToast(partial: string) {
  toastBody.innerHTML = renderMarkdown(partial);
  syncToastOverflow();
}
export function finishToast(content: string) {
  toastBody.innerHTML = renderMarkdown(stripBlocks(content));
  const over = syncToastOverflow();
  // Long replies stay up longer, short ones get time in proportion to length.
  const ms = over ? 15000 : Math.min(10000, Math.max(4200, 2500 + content.length * 45));
  clearTimeout(state.toastTimer ?? undefined);
  state.toastTimer = setTimeout(hideToast, ms);
}
export function hideToast() {
  clearTimeout(state.toastTimer ?? undefined);
  endInsightToast();
  els.speechToast.classList.add('hidden');
  state.toastTarget = null;
  updateWorkPill();
}
export function bindToast(): void {
  toastBody.className = 'toast-body md';
  toastMore.className = 'toast-more hidden';
  toastMore.textContent = 'Click to read more';
  els.speechToast.append(toastBody, toastMore);
  els.speechToast.addEventListener('click', (e) => {
    if (els.speechToast.dataset.kind === 'insight') return; // its own buttons handle clicks
    if (handleLinkClick(e)) return;
    const target = state.toastTarget;
    soundEngine.playClick();
    if (state.activeTab !== 'chat') switchTab('chat');
    setChatOpen(true);
    if (target?.isConnected) {
      target.querySelector('.bubble-body')?.classList.remove('collapsed');
      requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    }
  });
  // Hovering the bubble keeps it on screen.
  els.speechToast.addEventListener('mouseenter', () => clearTimeout(state.toastTimer ?? undefined));
  els.speechToast.addEventListener('mouseleave', () => {
    if (!els.speechToast.classList.contains('hidden') && !state.cancelTypewriter) {
      clearTimeout(state.toastTimer ?? undefined);
      state.toastTimer = setTimeout(hideToast, 3000);
    }
  });
}
