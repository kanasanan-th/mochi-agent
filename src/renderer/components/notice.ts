import { els } from '../store/elements';

// One-line note in the chat that is not saved to history.
export function showNotice(text: string, onClick: (() => void) | null = null) {
  els.chatMessages.querySelector('.empty-state')?.remove();
  const n = onClick ? document.createElement('button') : document.createElement('div');
  if (n instanceof HTMLButtonElement) n.type = 'button';
  n.className = `chat-notice${onClick ? ' link' : ''}`;
  n.textContent = text;
  if (onClick) n.addEventListener('click', onClick);
  els.chatMessages.appendChild(n);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}
