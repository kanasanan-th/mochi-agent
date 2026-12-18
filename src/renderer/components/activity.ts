import type { Activity, ActivityItem, ChatMessage } from '../../shared/types/slime-api';
import { fmtTime } from '../utils/format';

/* "Activity" under a reply: what the agent did while it answered (the tools, skills, commands and MCP calls it used,
   the files it changed, and the job log). Folded by default so a long run does not crowd the chat. Everything in it
   came from a model or a tool, so it is only ever put in with textContent. */

const KIND_LABEL: Record<ActivityItem['kind'], string> = {
  skill: 'skill',
  command: 'cmd',
  file: 'file',
  mcp: 'mcp',
  search: 'web',
  agent: 'agent',
  tool: 'tool'
};

const STATUS_GLYPH: Record<ActivityItem['status'], string> = { ok: '✓', error: '✕', pending: '…' };

export function hasActivity(msg: ChatMessage): msg is ChatMessage & { activity: Activity } {
  const a = msg.activity;
  return Boolean(a && (a.items.length > 0 || a.log.length > 0));
}

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 950) return `${Math.max(1, Math.round(ms))}ms`;
  const s = ms / 1000;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

/* The text on the closed button: how many calls and how long. */
export function activitySummary(a: Activity): string {
  const calls = a.items.length + a.truncated;
  const parts = [calls > 0 ? `${calls} ขั้น` : 'log'];
  const d = formatDuration(a.ms);
  if (d) parts.push(d);
  return `Activity · ${parts.join(' · ')}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function itemRow(item: ActivityItem): HTMLElement {
  const row = el('div', `act-row ${item.status}`);
  row.appendChild(el('span', `act-kind k-${item.kind}`, KIND_LABEL[item.kind]));
  const main = el('span', 'act-main');
  main.appendChild(el('span', 'act-name', item.name));
  if (item.detail) main.appendChild(el('span', 'act-detail', item.detail));
  if (item.output) main.appendChild(el('span', 'act-output', item.output));
  row.appendChild(main);
  const right = el('span', 'act-right');
  right.appendChild(el('span', 'act-status', STATUS_GLYPH[item.status]));
  const d = formatDuration(item.ms);
  if (d) right.appendChild(el('span', 'act-ms', d));
  row.appendChild(right);
  return row;
}

function section(title: string): HTMLElement {
  const box = el('div', 'act-section');
  box.appendChild(el('div', 'act-sub', title));
  return box;
}

function buildPanel(msg: ChatMessage & { activity: Activity }): HTMLElement {
  const a = msg.activity;
  const panel = el('div', 'act-panel');

  if (a.items.length > 0) {
    const box = section('เครื่องมือที่เรียก');
    for (const item of a.items) box.appendChild(itemRow(item));
    if (a.truncated > 0) box.appendChild(el('div', 'act-more', `…และอีก ${a.truncated} ขั้น (แสดงไม่หมด)`));
    panel.appendChild(box);
  }

  const files = msg.changes?.files ?? [];
  if (files.length > 0) {
    const box = section(`ไฟล์ที่แก้ (${files.length})`);
    for (const f of files.slice(0, 40)) {
      const row = el('div', 'act-row');
      row.appendChild(el('span', 'act-kind k-file', typeof f.status === 'string' ? f.status.slice(0, 5) : 'file'));
      row.appendChild(el('span', 'act-main', typeof f.path === 'string' ? f.path : '(unknown)'));
      box.appendChild(row);
    }
    panel.appendChild(box);
  }

  if (a.log.length > 0) {
    const box = section(`log ของงาน (${a.log.length})`);
    const pre = el('pre', 'act-log');
    pre.textContent = a.log
      .map((l) => `${l.time ? fmtTime(l.time) : '--:--:--'}  ${l.level.padEnd(5)} ${l.text}`)
      .join('\n');
    box.appendChild(pre);
    panel.appendChild(box);
  }
  return panel;
}

/* The folded card for one reply. Its contents are built the first time it is opened. */
export function activityCard(msg: ChatMessage & { activity: Activity }): HTMLElement {
  const card = el('div', 'act-card');
  const toggle = el('button', 'act-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  const chev = el('span', 'act-chev', '▸');
  toggle.append(chev, el('span', '', activitySummary(msg.activity)));
  let panel: HTMLElement | null = null;
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    chev.textContent = open ? '▾' : '▸';
    if (open && !panel) {
      panel = buildPanel(msg);
      card.appendChild(panel);
    }
    if (panel) panel.hidden = !open;
  });
  card.appendChild(toggle);
  return card;
}
