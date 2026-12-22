import { dd } from '../store/elements';
import { api } from '../libs/api';
import { contextLevel, contextShare, formatCost, formatTokens, summarizeReplies } from '../logic/usage-format';
import { bindChatNotes, isEditingNotes, loadChatNotes, notesLine, openNotesPage } from './chat-notes';
import type { ChatMessage, UsageTotals } from '../../shared/types/slime-api';

/* A small ring in the bottom bar and a card behind it: how full the model's window is after the latest reply, what
   this chat has used, and what today has used. Every number is what the CLI reported with its replies; the account's
   own limits (5-hour, weekly) are not something a CLI exposes, so they are not shown. Built from text nodes only. */

let replies: readonly ChatMessage[] = [];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

const row = (label: string, value: string, cls = ''): HTMLElement => {
  const r = el('div', `us-row ${cls}`.trim());
  r.append(el('span', 'us-k', label), el('span', 'us-v', value));
  return r;
};

function totalsRows(t: UsageTotals): HTMLElement[] {
  if (!t.replies) return [el('div', 'us-note', 'No replies with token counts yet.')];
  const cost = formatCost(t.costUsd);
  return [
    row('Replies', String(t.replies)),
    row('Input', formatTokens(t.inputTokens)),
    row('Output', formatTokens(t.outputTokens)),
    row('Cache read / written', `${formatTokens(t.cacheReadTokens)} / ${formatTokens(t.cacheWriteTokens)}`),
    ...(cost ? [row('Cost', cost)] : [])
  ];
}

let today: UsageTotals | null = null;

function render(): void {
  const { val, menu, btn, root } = dd.usage;
  const { last, totals } = summarizeReplies(replies);
  const share = contextShare(last);
  const pct = share?.pct ?? null;
  root.style.setProperty('--p', String(pct ?? 0));
  root.dataset.level = contextLevel(pct);
  val.textContent = pct === null ? (share ? formatTokens(share.used) : '—') : `${Math.round(pct)}%`;
  btn.title = share
    ? `Context: ${formatTokens(share.used)}${share.window ? ` of ${formatTokens(share.window)}` : ''}`
    : 'Context and token usage';

  if (isEditingNotes()) return;
  const notes = openNotesPage();
  if (notes) {
    menu.replaceChildren(...notes);
    return;
  }
  menu.replaceChildren();
  const hd = el('div', 'us-hd', 'Context');
  menu.append(hd);
  if (share) {
    const head = el('div', 'us-head');
    head.append(
      el('span', 'us-big', pct === null ? 'Used' : `${pct}% used`),
      el(
        'span',
        'us-k',
        share.window ? `${formatTokens(share.used)} / ${formatTokens(share.window)}` : formatTokens(share.used)
      )
    );
    const bar = el('div', 'us-bar');
    bar.dataset.level = contextLevel(pct);
    const fill = el('i');
    fill.style.width = `${pct ?? 0}%`;
    bar.append(fill);
    menu.append(head, bar, el('div', 'us-note', 'What the model held in its window at the latest reply.'));
  } else {
    menu.append(el('div', 'us-note', 'Appears after the first reply that reports token counts (Claude Code does).'));
  }
  menu.append(notesLine());
  menu.append(el('div', 'us-hd', 'This chat'), ...totalsRows(totals));
  menu.append(el('div', 'us-hd', 'Today'), ...(today ? totalsRows(today) : [el('div', 'us-note', 'Loading…')]));
  menu.append(
    el(
      'div',
      'us-foot',
      'Usage limits of your plan (5-hour, weekly) are not reported by CLIs, so they are not shown here.'
    )
  );
}

/* The chat on screen changed (opened, cleared, a reply arrived). */
export function setUsageReplies(messages: readonly ChatMessage[] | null | undefined): void {
  replies = messages ? messages.filter((m) => m.role === 'assistant') : [];
  render();
  void loadChatNotes();
}

export function noteReply(msg: ChatMessage): void {
  if (msg.role === 'assistant') {
    replies = [...replies, msg];
    today = null;
    render();
    void loadChatNotes();
  }
}

async function loadToday(): Promise<void> {
  try {
    today = await api.usageToday();
  } catch {
    today = null;
  }
  render();
}

export function bindUsageCard(): void {
  /* The user's own click asked for this redraw, so it also happens while a part is being edited. */
  bindChatNotes(() => {
    if (document.activeElement instanceof HTMLElement && document.activeElement.id === 'cn-edit')
      document.activeElement.blur();
    render();
  });
  dd.usage.btn.addEventListener('click', () => {
    /* the dropdown's own handler runs first, so 'open' means it was just opened */
    if (dd.usage.root.classList.contains('open')) {
      void loadToday();
      void loadChatNotes();
    }
  });
  render();
}
