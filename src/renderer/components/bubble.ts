import { formatModelName } from '../logic/model-format';
import { iconSvg } from '../libs/icons';
import { decorateMochiBlocks, lockOldWidgets } from './playbook-ui';
import { decorateCodeBlocks, renderMarkdown } from '../libs/markdown';
import { soundEngine } from '../libs/sound';
import { createChangesUI } from './changes';
import { activityCard, hasActivity } from './activity';
import { state } from '../store/state';
import { els } from '../store/elements';
import { autoGrowInput } from './composer';
import { widgetContext } from '../context/widget-context';
import { api } from '../libs/api';
import { showNotice } from './notice';
import type { ChatMessage, MessageChanges } from '../../shared/types/slime-api';

/* A stored reply that changed files (the change viewer needs its id). */
export function hasChanges(msg: ChatMessage): msg is ChatMessage & { id: number; changes: MessageChanges } {
  return msg.id !== undefined && Boolean(msg.changes?.files?.length);
}
export function findPrecedingUserText(bubbleEl: Element | null) {
  let prev = bubbleEl?.previousElementSibling;
  while (prev) {
    if (prev.classList.contains('user')) {
      const raw = prev.querySelector('.bubble-body')?.textContent || '';
      return raw.replace(/\n\nAttached:[^\n]*$/, '').trim();
    }
    prev = prev.previousElementSibling;
  }
  return '';
}
export function isErrorReply(msg: ChatMessage | null | undefined) {
  const c = String(msg?.content || '');
  return msg?.emotion === 'confused' || /No response came back|failed:|Error:/i.test(c);
}
export function metaNode(msg: ChatMessage) {
  const meta = document.createElement('div');
  meta.className = 'meta';
  // Emotion and effect only drive the slime's animation; they are not shown.
  const info = document.createElement('span');
  if (msg.provider) {
    const prov = state.providers.find((p) => p.id === msg.provider);
    const provName = prov?.name || msg.provider;
    const m = msg.model && msg.model !== 'default' ? ` · ${formatModelName(msg.model)}` : '';
    info.textContent = `${provName}${m}`;
  }
  meta.appendChild(info);

  const actions = document.createElement('span');
  actions.className = 'msg-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'msg-act-btn';
  copyBtn.title = 'Copy reply';
  copyBtn.innerHTML = `${iconSvg('copy', 12)}<span>Copy</span>`;
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(msg.content || '');
      copyBtn.innerHTML = `${iconSvg('check', 12)}<span>Copied</span>`;
      setTimeout(() => {
        copyBtn.innerHTML = `${iconSvg('copy', 12)}<span>Copy</span>`;
      }, 1400);
    } catch {}
  });
  actions.appendChild(copyBtn);

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = `msg-act-btn${isErrorReply(msg) ? ' retry-prominent' : ''}`;
  retryBtn.title = 'Retry previous message';
  retryBtn.innerHTML = `${iconSvg('retry', 12)}<span>Retry</span>`;
  retryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.isBusy) return;
    const prompt = findPrecedingUserText(meta.closest('.bubble'));
    if (!prompt) return;
    els.chatInput.value = prompt;
    autoGrowInput();
    els.chatForm.requestSubmit();
  });
  actions.appendChild(retryBtn);

  meta.appendChild(actions);
  return meta;
}
export function markTails() {
  lockOldWidgets(els.chatMessages); // only the latest reply can still be answered
  const bubbles = [...els.chatMessages.querySelectorAll('.bubble')];
  bubbles.forEach((b, i) => {
    const next = bubbles[i + 1];
    const role = b.classList.contains('user') ? 'user' : 'assistant';
    const nextRole = next ? (next.classList.contains('user') ? 'user' : 'assistant') : null;
    b.classList.toggle('has-tail', nextRole !== role);
  });
}
// Long messages fold to this height; a toggle appears only when they overflow.
export const COLLAPSE_PX = 240;
export function fillBody(body: HTMLElement, role: string, content: string) {
  if (role === 'assistant') {
    body.innerHTML = renderMarkdown(content);
    decorateMochiBlocks(body, widgetContext); // questions, plans and mock-ups become interactive
    decorateCodeBlocks(body);
  } else {
    body.textContent = content;
  }
}
export function makeCollapsible(bubble: HTMLElement, body: HTMLElement, startCollapsed: boolean) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'bubble-toggle hidden';
  body.after(toggle);

  const sync = () => {
    const collapsed = body.classList.contains('collapsed');
    toggle.innerHTML = `${collapsed ? 'Show more' : 'Show less'}<span class="chev${collapsed ? '' : ' up'}"></span>`;
  };
  const measure = () => {
    if (!body.isConnected || body.offsetParent === null) return;
    const long = body.scrollHeight > COLLAPSE_PX + 32;
    toggle.classList.toggle('hidden', !long);
    if (!long) body.classList.remove('collapsed');
    sync();
  };

  if (startCollapsed) body.classList.add('collapsed');
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const collapsing = !body.classList.contains('collapsed');
    body.classList.toggle('collapsed', collapsing);
    sync();
    soundEngine.playTypePop();
    if (collapsing) bubble.scrollIntoView({ block: 'nearest' });
  });

  new ResizeObserver(measure).observe(body);
  sync();
}
export function bubbleNode(msg: ChatMessage, { collapsed = true }: { collapsed?: boolean } = {}) {
  const div = document.createElement('div');
  div.className = `bubble ${msg.role}`;
  if (msg.id) div.dataset.msgId = String(msg.id);
  const body = document.createElement('div');
  body.className = `bubble-body${msg.role === 'assistant' ? ' md' : ''}`;
  fillBody(body, msg.role, msg.content);
  div.appendChild(body);
  makeCollapsible(div, body, collapsed);
  if (msg.role === 'assistant') {
    if (hasChanges(msg)) div.appendChild(changesUI.card(msg));
    if (hasActivity(msg)) div.appendChild(activityCard(msg));
    div.appendChild(metaNode(msg));
  }
  return div;
}
// Files the agent changed: card under the reply, diff viewer, undo.
export const changesUI = createChangesUI({
  api,
  panel: els.chatPanel,
  onSound: () => soundEngine.playTypePop(),
  onNotice: (text: string) => showNotice(text)
});
// Links inside replies open in the system browser, never inside the pet window.
export function handleLinkClick(e: Event) {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a) return false;
  e.preventDefault();
  e.stopPropagation();
  api.openExternal(a.getAttribute('href') ?? '');
  return true;
}
export function bindBubble(): void {
  els.chatMessages.addEventListener('click', handleLinkClick);
}
