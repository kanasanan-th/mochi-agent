import { state } from '../store/state';
import { api } from '../libs/api';
import { els } from '../store/elements';
import { isSpotlightOpen, scheduleSpotlightHide, scheduleSpotlightShow } from './spotlight';

// ---------------------------------------------------------------------------
// Click-through hit testing (only the slime body and the open panel catch the mouse)
// ---------------------------------------------------------------------------
let captureMouse = false;
export function setCapture(capture: boolean) {
  if (captureMouse === capture) return;
  captureMouse = capture;
  api.setIgnoreMouseEvents(!capture);
}
export function overSlimeBody(clientX: number, clientY: number) {
  const r = els.slimeZone.getBoundingClientRect();
  const x = (clientX - (r.left + r.width / 2)) / (r.width * 0.36);
  const y = (clientY - (r.top + r.height * 0.5)) / (r.height * 0.25);
  return x * x + y * y <= 1;
}
export function bindThrough(): void {
  window.addEventListener('mousemove', (e) => {
    if (state.isDragging || state.resizing || state.openDropdown) {
      setCapture(true);
      return;
    }
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const overPanel = !els.chatPanel.classList.contains('hidden') && Boolean(hit?.closest('#chat-panel'));
    const overSpotlight = isSpotlightOpen() && Boolean(hit?.closest('#spotlight'));
    const overToast = Boolean(hit?.closest('#speech-toast, #work-pill, .jobcopy'));
    const overSlime = overSlimeBody(e.clientX, e.clientY);
    setCapture(overPanel || overSpotlight || overToast || overSlime);

    if (!state.settings.chat_open) {
      if (overSlime || overSpotlight) scheduleSpotlightShow();
      else scheduleSpotlightHide();
    }
  });
  window.addEventListener('mouseleave', () => {
    if (!state.isDragging && !state.openDropdown) {
      setCapture(false);
      scheduleSpotlightHide();
    }
  });
}
