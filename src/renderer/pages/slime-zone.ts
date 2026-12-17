import { soundEngine } from '../libs/sound';
import { state } from '../store/state';
import { els } from '../store/elements';
import { overSlimeBody, setCapture } from '../components/click-through';
import { slime } from '../store/slime';
import { api } from '../libs/api';
import { hideSpotlight } from '../components/spotlight';
import { setChatOpen, setVisualStatus } from './shell';
import { createDragWobble } from '../libs/wobbly';

// ---------------------------------------------------------------------------
// Slime: click toggles chat, drag moves the window
// ---------------------------------------------------------------------------
export let pointerDown = false;
export let dragMoved = false;
export const start = { sx: 0, sy: 0, wx: 0, wy: 0 };
export const last = { sx: 0, sy: 0 };
export function bindZone(): void {
  /* The chat lags and jiggles behind the slime while it is dragged (it is part of the same window). */
  const dragWobble = createDragWobble(els.chatPanel, els.slimeZone);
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
      state.isDragging = true;
      hideSpotlight(true);
      els.slimeZone.classList.add('dragging');
      soundEngine.playDragStart();
      slime.setState('dragging');
      setVisualStatus('dragging');
    }

    if (dragMoved) {
      dragWobble.feed(e.screenX - last.sx, e.screenY - last.sy);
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
      dragWobble.release();
      state.isDragging = false;
      els.slimeZone.classList.remove('dragging');
      soundEngine.playDragEnd();
      slime.triggerBounce(0.28, 0);
      slime.setState(state.isBusy ? 'thinking' : 'idle', { effort: state.settings.effort });
      setVisualStatus(state.isBusy ? 'thinking' : 'idle');
      await api.saveWindowPosition(start.wx + (e.screenX - start.sx), start.wy + (e.screenY - start.sy));
    } else {
      soundEngine.playClick();
      slime.triggerBounce(0.3, 2.0);
      slime.emitParticles('bubbles', 3);
      setChatOpen(!state.settings.chat_open);
    }
  });
  api.onCursorUpdate(({ cursorX, cursorY, winX, winY }) => {
    /* The page gets no mouse events while a file is dragged in from another
       app, so the global cursor position decides whether it can be dropped here. */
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
}
