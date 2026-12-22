import { withoutNext } from '../logic/playbook';
import { formatModelName } from '../logic/model-format';
import { formatErrorLog } from '../logic/live-timeline';
import { isErrorReply } from '../logic/reply-status';
import { iconSvg } from '../libs/icons';
import { decorateMochiBlocks, lockOldWidgets } from './playbook-ui';
import { decorateCodeBlocks, renderMarkdown } from '../libs/markdown';
import { soundEngine } from '../libs/sound';
import { createChangesUI } from './changes';
import { docHintsCard } from './doc-hints';
import { activityCard, hasActivity } from './activity';
import { state } from '../store/state';
import { els } from '../store/elements';
import { autoGrowInput } from './composer';
import { widgetContext } from '../context/widget-context';
import { api } from '../libs/api';
import { showNotice } from './notice';
import { openFileInInspector, openUrlInInspector } from './right-inspector';
import { tokenize, type CommandKind } from '../logic/input-tokens';
import { BUILTIN_COMMANDS } from './slash-menu';
import type { ChatMessage, MessageChanges } from '../../shared/types/slime-api';

/* A stored reply that changed files (the change viewer needs its id). */
export function hasChanges(msg: ChatMessage): msg is ChatMessage & { id: number; changes: MessageChanges } {
  return msg.id !== undefined && Boolean(msg.changes?.files?.length);
}
/* The changed files, and the documents they may have made wrong. */
export function changeCards(msg: ChatMessage & { id: number; changes: MessageChanges }): HTMLElement[] {
  const hints = isErrorReply(msg) ? null : docHintsCard(msg.changes);
  return hints ? [changesUI.card(msg), hints] : [changesUI.card(msg)];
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

/* Styles a failed assistant bubble with a clear status header plus Retry and Copy Log actions. */
export function decorateFailedBubble(div: HTMLElement, msg: ChatMessage): void {
  if (!isErrorReply(msg) || div.classList.contains('failed')) return;
  div.classList.add('failed');

  const banner = document.createElement('div');
  banner.className = 'fail-banner';
  const title = document.createElement('span');
  title.className = 'fail-banner-title';
  title.textContent = '✕ ทำงานไม่สำเร็จ';
  const prov = msg.provider ? state.providers.find((p) => p.id === msg.provider)?.name || msg.provider : '';
  const tag = document.createElement('span');
  tag.className = 'fail-banner-prov';
  tag.textContent = prov;
  banner.append(title, tag);
  div.prepend(banner);

  const bar = document.createElement('div');
  bar.className = 'fail-actions';

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'fail-btn primary';
  retryBtn.title = 'ลองส่งคำสั่งเดิมอีกครั้ง';
  retryBtn.innerHTML = `${iconSvg('retry', 12)}<span>ลองใหม่</span>`;
  retryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.isBusy) return;
    const prompt = findPrecedingUserText(div);
    if (!prompt) return;
    els.chatInput.value = prompt;
    autoGrowInput();
    els.chatForm.requestSubmit();
  });

  const copyLogBtn = document.createElement('button');
  copyLogBtn.type = 'button';
  copyLogBtn.className = 'fail-btn';
  copyLogBtn.title = 'คัดลอกข้อความผิดพลาดและ log ของงาน';
  copyLogBtn.innerHTML = `${iconSvg('copy', 12)}<span>คัดลอก Log</span>`;
  copyLogBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(formatErrorLog(msg));
      copyLogBtn.innerHTML = `${iconSvg('check', 12)}<span>คัดลอกแล้ว</span>`;
      setTimeout(() => {
        copyLogBtn.innerHTML = `${iconSvg('copy', 12)}<span>คัดลอก Log</span>`;
      }, 1600);
    } catch {}
  });

  bar.append(retryBtn, copyLogBtn);
  const meta = div.querySelector(':scope > .meta');
  if (meta) div.insertBefore(bar, meta);
  else div.appendChild(bar);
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
      await navigator.clipboard.writeText(withoutNext(msg.content));
      copyBtn.innerHTML = `${iconSvg('check', 12)}<span>Copied</span>`;
      setTimeout(() => {
        copyBtn.innerHTML = `${iconSvg('copy', 12)}<span>Copy</span>`;
      }, 1400);
    } catch {}
  });
  actions.appendChild(copyBtn);

  /* Failed bubbles already show a primary Retry button in .fail-actions; avoid duplicating it in .meta. */
  if (!isErrorReply(msg)) {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'msg-act-btn';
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
  }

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
function userCommandMap(): Map<string, CommandKind> {
  const map = new Map<string, CommandKind>();
  for (const c of state.toolsData.skills) map.set(c.name, 'skill');
  for (const c of state.toolsData.commands) map.set(c.name, 'command');
  for (const c of BUILTIN_COMMANDS) map.set(c.name, 'built-in');
  return map;
}

export function fillBody(body: HTMLElement, role: string, content: string) {
  if (role === 'assistant') {
    body.innerHTML = renderMarkdown(content);
    decorateMochiBlocks(body, widgetContext); // questions, plans and mock-ups become interactive
    decorateCodeBlocks(body);
  } else {
    /* Render user text safely with textContent while preserving /command and @mention colours. */
    body.replaceChildren();
    const segs = tokenize(content, { commands: userCommandMap(), resolved: new Map() });
    for (const s of segs) {
      if (s.type === null) {
        body.append(document.createTextNode(s.text));
      } else {
        const span = document.createElement('span');
        span.className = `tk tk-${s.type}`;
        span.textContent = s.text;
        body.append(span);
      }
    }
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
    if (hasChanges(msg)) div.append(...changeCards(msg));
    if (hasActivity(msg)) div.appendChild(activityCard(msg));
    div.appendChild(metaNode(msg));
    decorateFailedBubble(div, msg);
  }
  return div;
}
// Files the agent changed: card under the reply, diff viewer, undo.
export const changesUI = createChangesUI({
  api,
  panel: els.chatPanel,
  onSound: () => soundEngine.playTypePop(),
  onNotice: (text: string) => showNotice(text),
  onOpenUrl: (url: string) => openUrlInInspector(url)
});
/* Links inside replies: http(s) opens in the right-hand Built-in Browser, mailto opens externally,
   and file:/// or project-relative paths open directly in the right-hand IDE File Viewer. */
export function handleLinkClick(e: Event) {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a) return false;
  e.preventDefault();
  e.stopPropagation();
  const href = (a.getAttribute('href') ?? '').trim();
  if (!href) return true;
  if (/^mailto:/i.test(href)) {
    void api.openExternal(href).then((ok) => {
      if (ok) showNotice('เปิดแอปอีเมลภายนอกแล้ว');
    });
  } else if (/^https?:/i.test(href)) {
    openUrlInInspector(href);
  } else {
    void openFileInInspector(href);
  }
  return true;
}
export function bindBubble(): void {
  els.chatMessages.addEventListener('click', handleLinkClick);
}
