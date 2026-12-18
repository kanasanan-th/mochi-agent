import { iconSvg } from '../libs/icons';
import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { $ } from '../utils/dom';
import { api } from '../libs/api';
import { els } from '../store/elements';
import { setCapture } from '../components/click-through';
import type { ChatSizeInfo, ChatSizePart } from '../../shared/types/slime-api';

/* The chat's size and the limits the main process reports for it. */
type PanelSize = Omit<ChatSizeInfo, 'windowHeight' | 'windowWidth' | 'flipped'>;

/* Near the top of the screen the main process flips the layout so the chat and
   speech bubble open below the slime instead of off-screen above it. */
export const appRoot = $('app');
export function applyLayoutFlip(flipped: boolean | undefined) {
  appRoot.classList.toggle('flipped', Boolean(flipped));
}
// ---------------------------------------------------------------------------
/* Chat size: drag the top edge for height and the side edges for width, use
   the arrow keys on a focused edge, or the header button. The window grows and
   shrinks around the slime, which stays where it is. A chat taller than the
   room above the slime simply covers the slime's area. */
// ---------------------------------------------------------------------------
export const grip = $('panel-grip');
export const gripLeft = $('grip-left');
export const gripRight = $('grip-right');
export const btnSize = $('btn-size');
export const btnFullscreen = $('btn-fullscreen');
let fullscreen = false;
let size: PanelSize = {
  chatHeight: null,
  chatWidth: null,
  minHeight: 260,
  maxHeight: 720,
  defaultHeight: 516,
  minWidth: 428,
  maxWidth: 1000,
  defaultWidth: 428
};
export const panelHeight = () => Math.round(els.chatPanel.getBoundingClientRect().height);
export const panelWidth = () => Math.round(els.chatPanel.getBoundingClientRect().width);
export const clampH = (h: number) => Math.min(Math.max(Math.round(h), size.minHeight), size.maxHeight);
export const clampW = (w: number) => Math.min(Math.max(Math.round(w), size.minWidth), size.maxWidth);
export const isFullscreen = () => fullscreen;
export const isExpanded = () =>
  (typeof size.chatHeight === 'number' && size.chatHeight >= size.maxHeight - 6) ||
  (typeof size.chatWidth === 'number' && size.chatWidth >= size.maxWidth - 6);
/* Height of the chat as CSS wants it: what the user chose, but never more than
   the window holds. `--cover` is how far it reaches over the slime's area. */
export function applyPanelSize() {
  const panel = els.chatPanel;
  if (fullscreen) {
    panel.style.removeProperty('--chat-h');
    panel.style.removeProperty('--cover');
    return;
  }
  if (typeof size.chatHeight === 'number') {
    const h = Math.max(size.minHeight, Math.min(size.chatHeight, window.innerHeight - 16));
    panel.style.setProperty('--chat-h', `${h}px`);
    panel.style.setProperty('--cover', `${Math.max(0, h - (window.innerHeight - 224))}px`);
  } else {
    panel.style.removeProperty('--chat-h');
    panel.style.removeProperty('--cover');
  }
}
export function updateSizeButton() {
  const expanded = isExpanded();
  btnSize.innerHTML = iconSvg(expanded ? 'collapse' : 'expand');
  btnSize.title = expanded ? 'Back to the default size' : 'Make the chat as large as the screen allows';
  btnSize.setAttribute('aria-label', btnSize.title);
}
export function updateFullscreenButton() {
  appRoot.classList.toggle('fullscreen', fullscreen);
  btnFullscreen.innerHTML = iconSvg(fullscreen ? 'unfullscreen' : 'fullscreen');
  btnFullscreen.title = fullscreen ? 'Exit full screen' : 'Full screen';
  btnFullscreen.setAttribute('aria-label', btnFullscreen.title);
}
export function takeSize(info: ChatSizeInfo | null | undefined) {
  if (!info) return;
  if (typeof info.fullscreen === 'boolean') fullscreen = info.fullscreen;
  size = { ...size, ...info };
  applyPanelSize();
  if (typeof info.flipped === 'boolean') applyLayoutFlip(info.flipped);
  updateSizeButton();
  updateFullscreenButton();
}
export async function setChatFullscreen(enabled: boolean) {
  fullscreen = Boolean(enabled);
  updateFullscreenButton();
  applyPanelSize();
  const res = await api.setChatFullscreen(fullscreen);
  takeSize(res);
  return res;
}
export async function refreshChatLimits() {
  try {
    takeSize(await api.getChatLimits());
  } catch {}
}
// part: { chatHeight } and/or { chatWidth }; null resets that dimension.
export async function setChatSize(part: ChatSizePart, commit = true) {
  const next = { ...part };
  if (typeof next.chatHeight === 'number') next.chatHeight = clampH(next.chatHeight);
  if (typeof next.chatWidth === 'number') next.chatWidth = clampW(next.chatWidth);
  // Show the new height at once; the window follows a moment later.
  if ('chatHeight' in next) size.chatHeight = next.chatHeight ?? null;
  if ('chatWidth' in next) size.chatWidth = next.chatWidth ?? null;
  applyPanelSize();
  const res = await api.setChatSize(next, commit);
  takeSize(res);
  return res;
}
/* One drag for any edge. `axis` 'y' or 'x'; the top edge moves up to grow (down
   when flipped), a left edge moves left to grow, a right edge moves right. */
export function makeResizable(el: HTMLElement, axis: 'x' | 'y', growSign: number) {
  let drag: { from: number; start: number; next: number; sign: number } | null = null;
  let frame = 0;
  const flipped = () => appRoot.classList.contains('flipped');
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    state.resizing = true;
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
  const end = async (e: PointerEvent) => {
    if (!drag) return;
    const final = drag.next;
    drag = null;
    try {
      el.releasePointerCapture(e.pointerId);
    } catch {}
    el.classList.remove('active');
    state.resizing = false;
    await setChatSize(axis === 'y' ? { chatHeight: final } : { chatWidth: final }, true);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
export function bindSize(): void {
  api.onLayoutFlip?.(applyLayoutFlip);
  makeResizable(grip, 'y', -1);
  // top edge: dragging up (negative y) grows
  makeResizable(gripLeft, 'x', -1);
  // left edge: dragging left grows
  makeResizable(gripRight, 'x', 1);
  // right edge: dragging right grows

  grip.addEventListener('dblclick', () => setChatSize({ chatHeight: null }, true));
  for (const g of [gripLeft, gripRight]) g.addEventListener('dblclick', () => setChatSize({ chatWidth: null }, true));
  grip.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 120 : 40;
    const now = typeof size.chatHeight === 'number' ? size.chatHeight : panelHeight();
    let next: number | null;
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
      let next: number | null;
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
    if (fullscreen) {
      void setChatFullscreen(false);
      return;
    }
    if (isExpanded()) setChatSize({ chatHeight: null, chatWidth: null }, true);
    else setChatSize({ chatHeight: size.maxHeight, chatWidth: Math.min(size.maxWidth, 900) }, true);
  });
  btnFullscreen.addEventListener('click', () => {
    soundEngine.playTypePop();
    void setChatFullscreen(!fullscreen);
  });
  window.addEventListener('resize', () => {
    applyPanelSize();
    updateSizeButton();
  });
}
