import { state } from '../store/state';
import { els } from '../store/elements';
import { submitPromptText } from '../pages/chat';
import { handleSlashKey, updateSlash } from './slash-menu';
import { handleMentionKey, updateMention, closeMention } from './mention-menu';
import { bindInputHighlight } from './input-highlight';
import { closePopups, popupOpen } from './popup-menu';
import { setChatOpen } from '../pages/shell';
import { showNotice } from './notice';

/* Multi-line input: Enter sends, Shift+Enter adds a line, the box grows with
   its text up to about six lines. IME composition (e.g. Thai) is left alone. */
export function autoGrowInput() {
  const box = els.chatInput;
  box.style.height = 'auto';
  box.style.height = `${Math.min(Math.max(box.scrollHeight, 22), 132)}px`;
}
export function bindComposer(): void {
  els.chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isBusy) return;
    const text = els.chatInput.value.trim();
    if (!text) return;
    if (!state.ready) {
      showNotice('Mochi กำลังตรวจหา CLI อยู่ รอสักครู่แล้วส่งอีกครั้ง'); /* the draft stays in the box */
      return;
    }
    closeMention();
    els.chatInput.value = '';
    await submitPromptText(text, { switchToChat: true });
  });
  els.chatInput.addEventListener('input', () => {
    autoGrowInput();
    state.slashIndex = 0;
    updateSlash();
    updateMention();
  });
  /* moving the caret into or out of an @word opens or closes the menu */
  els.chatInput.addEventListener('click', updateMention);
  els.chatInput.addEventListener('keyup', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateMention();
  });
  els.chatInput.addEventListener('blur', () => setTimeout(closeMention, 120));
  bindInputHighlight();
  els.chatInput.addEventListener('keydown', (e) => {
    if (handleMentionKey(e) || handleSlashKey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      els.chatForm.requestSubmit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (popupOpen()) closePopups();
      else setChatOpen(false);
    }
  });
}
