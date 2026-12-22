/* Read-only helpers in the chat: the live card (permission, progress, questions) and the report that stays under the
   reply. Texts come from a model, so they are only written with textContent. */
import type { HelperAnswer, HelperBrief, HelperReport, HelperRunView } from '../../shared/types/helpers';
import { STATUS_TEXT, cardKey, formatTokens, secondsLeft } from '../logic/helpers';
import { formatElapsed } from '../logic/live-timeline';
import { formatModelName } from '../logic/model-format';
import type { WidgetContext } from '../types/playbook.types';
import { api } from '../libs/api';
import { els } from '../store/elements';
import { state } from '../store/state';
import { el, widgetButton } from './widget-dom';

const row = (left: Node, right?: Node): HTMLElement => {
  const r = el('div', 'hp-row');
  r.append(left, ...(right ? [right] : []));
  return r;
};

function briefDetails(b: HelperBrief): HTMLElement {
  const box = el('details', 'hp-brief');
  box.appendChild(el('summary', '', 'ดูใบสั่งงาน'));
  const dl = el('dl');
  const lines: [string, string][] = [
    ['เป้าหมาย', b.goal],
    ['ตัดสินใจแล้ว', b.decided || 'ไม่มี'],
    ['ผลที่ต้องส่ง', b.deliver],
    ['เกณฑ์ผ่าน', b.criteria],
    ['ถ้าไม่ชัด', 'หยุดแล้วถาม ห้ามเดา']
  ];
  for (const [k, v] of lines) dl.append(el('dt', '', k), el('dd', '', v));
  box.appendChild(dl);
  return box;
}

function radios(name: string, options: string[], mono: boolean): { box: HTMLElement; value: () => string } {
  const box = el('div', 'mw-opts');
  for (const [i, o] of options.entries()) {
    const label = el('label', 'mw-opt');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = o;
    input.checked = i === 0;
    label.append(input, el('span', mono ? 'hp-mono' : '', o));
    box.appendChild(label);
  }
  return { box, value: () => box.querySelector<HTMLInputElement>('input:checked')?.value ?? '' };
}

type Answer = (a: Omit<HelperAnswer, 'id'>) => void;

function permissionCard(w: HTMLElement, v: HelperRunView, answer: Answer): void {
  w.appendChild(row(el('span', 'mw-title', `ขอใช้ผู้ช่วย ${v.helpers.length} ตัว`), el('span', 'hp-sub hp-left')));
  if (v.reason) w.appendChild(el('div', '', v.reason));
  w.appendChild(el('div', 'hp-sub', 'ผู้ช่วยอ่านไฟล์ได้อย่างเดียว ใช้ token เพิ่มจากการทำตัวเดียว'));
  const picks: HTMLInputElement[] = [];
  const model = v.model && v.model !== 'default' ? formatModelName(v.model) : 'โมเดลเริ่มต้น';
  const allow = widgetButton('', 'primary', () =>
    answer({ action: 'allow', picked: picks.flatMap((p, i) => (p.checked ? [i] : [])) })
  );
  const sync = (): void => {
    const n = picks.filter((p) => p.checked).length;
    allow.disabled = n === 0;
    allow.textContent = n ? `อนุญาต ${n} ตัว` : 'เลือกผู้ช่วยอย่างน้อย 1 ตัว';
  };
  for (const h of v.helpers) {
    const box = el('div', 'hp-worker');
    const label = el('label', 'hp-pick');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    input.addEventListener('change', () => {
      box.classList.toggle('off', !input.checked);
      sync();
    });
    picks.push(input);
    label.append(input, el('span', '', h.brief.title));
    box.append(
      label,
      el('span', 'hp-mono', h.brief.scope.join(' · ')),
      el('span', 'hp-sub', `${v.provider} · ${model} · ไม่เกิน ${v.minutes} นาที`),
      briefDetails(h.brief)
    );
    w.appendChild(box);
  }
  sync();
  const bar = el('div', 'mw-bar');
  bar.append(
    allow,
    widgetButton('ไม่แบ่ง ให้ Mochi ทำเอง', '', () => answer({ action: 'deny' }))
  );
  w.appendChild(bar);
}

function missingCard(w: HTMLElement, v: HelperRunView, answer: Answer): void {
  if (!v.missing) return;
  w.appendChild(row(el('span', 'mw-title', 'ไม่พบโฟลเดอร์ในใบสั่งงาน'), el('span', 'hp-sub hp-left')));
  const line = el('div');
  line.append(el('span', 'hp-mono', v.missing.path), ' ไม่มีอยู่ในขอบเขตของโปรเจกต์นี้');
  const choice = radios(`${v.id}-path`, v.missing.options, true);
  const bar = el('div', 'mw-bar');
  bar.append(
    widgetButton('ใช้ที่เลือก', 'primary', () => answer({ action: 'path', value: choice.value() })),
    widgetButton('ไม่แบ่ง ให้ Mochi ทำเอง', '', () => answer({ action: 'deny' }))
  );
  w.append(line, choice.box, bar);
}

function questionBox(v: HelperRunView, answer: Answer): HTMLElement | null {
  const q = v.question;
  if (!q) return null;
  const box = el('div', 'mw-q');
  box.append(
    row(el('span', 'hp-sub', `จาก: ${v.helpers[q.helper]?.brief.title ?? ''}`), el('span', 'hp-sub hp-left')),
    el('div', 'mw-q-text', q.text)
  );
  const choice = q.options.length ? radios(`${v.id}-q`, q.options, false) : null;
  const own = document.createElement('textarea');
  own.className = 'mw-text';
  own.rows = 1;
  own.maxLength = 500;
  own.placeholder = choice ? 'หรือพิมพ์คำตอบเอง' : 'พิมพ์คำตอบ';
  own.setAttribute('aria-label', own.placeholder);
  if (choice) box.appendChild(choice.box);
  const bar = el('div', 'mw-bar');
  bar.appendChild(
    widgetButton('ส่งคำตอบ', 'primary', () => {
      const value = own.value.trim() || choice?.value() || '';
      if (value) answer({ action: 'reply', value });
      else own.focus();
    })
  );
  box.append(own, bar);
  return box;
}

function runningCard(w: HTMLElement, v: HelperRunView, answer: Answer): void {
  const active = v.helpers.filter((h) => h.status === 'running' || h.status === 'question').length;
  w.appendChild(
    row(el('span', 'mw-title', active ? `ผู้ช่วยกำลังทำงาน ${active} ตัว` : 'กำลังรวมผล'), el('span', 'hp-sub hp-elapsed'))
  );
  for (const [i, h] of v.helpers.entries()) {
    const box = el('div', 'hp-worker');
    const busy = h.status === 'running' || h.status === 'question';
    const stop = widgetButton('หยุด', 'mini', (b) => {
      b.disabled = true;
      answer({ action: 'stopOne', helper: i });
    });
    stop.setAttribute('aria-label', `หยุดผู้ช่วย: ${h.brief.title}`);
    box.append(
      row(el('span', 'hp-name', h.brief.title), busy ? stop : el('span', `hp-tag ${h.status}`, STATUS_TEXT[h.status])),
      el('span', 'hp-sub hp-last')
    );
    w.appendChild(box);
  }
  const q = questionBox(v, answer);
  if (q) w.appendChild(q);
  if (active > 1) {
    const bar = el('div', 'mw-bar');
    bar.appendChild(widgetButton('หยุดทั้งหมด', '', () => answer({ action: 'stop' })));
    w.appendChild(bar);
  }
}

function changedCard(w: HTMLElement, v: HelperRunView, answer: Answer): void {
  w.appendChild(
    row(el('span', 'mw-title hp-warn', `! มีไฟล์เปลี่ยน ${v.changed.length} ไฟล์`), el('span', 'hp-sub hp-left'))
  );
  for (const f of v.changed.slice(0, 8)) w.appendChild(el('div', 'hp-mono', f));
  if (v.changed.length > 8) w.appendChild(el('div', 'hp-sub', `และอีก ${v.changed.length - 8} ไฟล์`));
  w.appendChild(el('div', 'hp-sub', 'อาจเป็นคุณ โปรแกรมอื่น หรือผู้ช่วย ถ้าไม่ใช่คุณ ให้หยุดเพื่อดูและย้อนไฟล์ได้'));
  const bar = el('div', 'mw-bar');
  bar.append(
    widgetButton('หยุดและดูการแก้ไข', 'primary', () => answer({ action: 'stop' })),
    widgetButton('ฉันแก้เอง ทำต่อ', '', () => answer({ action: 'continue' }))
  );
  w.appendChild(bar);
}

/* Draws one state of the live card. */
export function helperCard(v: HelperRunView, answer: Answer): HTMLElement {
  const w = el('div', 'mochi-widget mw-helpers');
  w.setAttribute('role', 'group');
  w.setAttribute('aria-label', 'ผู้ช่วยแบบอ่านอย่างเดียว');
  if (v.phase === 'permission') permissionCard(w, v, answer);
  else if (v.phase === 'missing') missingCard(w, v, answer);
  else if (v.phase === 'changed') changedCard(w, v, answer);
  else runningCard(w, v, answer);
  updateCard(w, v);
  return w;
}

/* The parts that change every second, without redrawing what the user is choosing. */
function updateCard(w: HTMLElement, v: HelperRunView): void {
  const left = w.querySelector('.hp-left');
  if (left) left.textContent = v.deadline ? `เหลือเวลาตอบ ${formatElapsed(secondsLeft(v.deadline) * 1000)}` : '';
  const elapsed = w.querySelector('.hp-elapsed');
  if (elapsed) elapsed.textContent = formatElapsed(Date.now() - v.startedAt);
  for (const [i, node] of [...w.querySelectorAll('.hp-last')].entries()) {
    const h = v.helpers[i];
    node.textContent = h?.status === 'running' ? h.last || 'กำลังเริ่ม' : h?.status === 'question' ? 'รอคำตอบของคุณ' : '';
  }
}

const nextButtons = (next: string[], ctx: WidgetContext): HTMLElement[] => {
  const bar = el('div', 'mw-bar');
  for (const [i, label] of next.entries())
    bar.appendChild(widgetButton(label, i === 0 ? 'primary' : '', () => void ctx.send(label)));
  return [el('div', 'mw-title', 'ทำอะไรต่อ'), bar];
};

/* The next-step buttons under an ordinary reply. */
export function nextSteps(next: string[], ctx: WidgetContext): HTMLElement {
  const w = el('div', 'mochi-widget mw-next');
  w.setAttribute('role', 'group');
  w.setAttribute('aria-label', 'ทำอะไรต่อ');
  w.append(...nextButtons(next, ctx));
  return w;
}

/* The report under a reply. */
export function helperReport(r: HelperReport, ctx: WidgetContext): HTMLElement {
  if (!r.helpers.length) return el('div', 'hp-line', `ไม่ได้ใช้ผู้ช่วย: ${r.skipped}`);
  const w = el('div', 'mochi-widget mw-helpers');
  w.appendChild(
    row(el('span', 'mw-title', `ผลจากผู้ช่วย ${r.helpers.length} ตัว`), el('span', 'hp-sub', formatElapsed(r.ms)))
  );
  for (const h of r.helpers) {
    const box = el('div', 'hp-worker');
    box.appendChild(row(el('span', 'hp-name', h.title), el('span', `hp-tag ${h.status}`, STATUS_TEXT[h.status])));
    if (h.summary) box.appendChild(el('span', '', h.summary));
    for (const p of h.problems) box.appendChild(el('span', 'hp-problem', p));
    if (h.status === 'failed') {
      const tried = h.attempts > 1 ? 'ลองใหม่แล้ว 1 ครั้ง ' : '';
      box.appendChild(el('span', 'hp-sub', `${tried}ผลนี้ไม่ถูกนำไปใช้`));
    }
    if (h.findings.length) {
      const list = el('details', 'hp-brief');
      list.open = h.findings.length <= 5;
      list.appendChild(el('summary', '', `หลักฐาน ${h.findings.length} จุด`));
      for (const f of h.findings) {
        const item = el('div', 'hp-finding');
        const link = el('button', 'hp-file', `${f.file}${f.line ? `:${f.line}` : ''}`);
        link.type = 'button';
        link.title = 'เปิดไฟล์ในแผงด้านขวา';
        link.addEventListener('click', (e) => {
          e.stopPropagation();
          ctx.openFile?.(f.line ? `${f.file}#L${f.line}` : f.file);
        });
        item.append(link, el('span', '', f.note));
        list.appendChild(item);
      }
      box.appendChild(list);
    }
    if (h.notChecked.length) box.appendChild(el('span', 'hp-sub', `ยังไม่ได้ตรวจ: ${h.notChecked.join(', ')}`));
    if (h.tokens) box.appendChild(el('span', 'hp-sub', `ใช้ ${formatTokens(h.tokens)} token`));
    w.appendChild(box);
  }
  w.appendChild(el('div', 'hp-sub', '“ผ่านเกณฑ์” คือส่งผลครบและไฟล์ที่อ้างมีจริง ยังไม่ได้รับรองว่าข้อสรุปถูกทั้งหมด'));
  if (r.next.length) w.append(...nextButtons(r.next, ctx));
  return w;
}

let current: HelperRunView | null = null;
let shell: HTMLElement | null = null;
let drawn = '';
let clock: ReturnType<typeof setInterval> | null = null;

function clear(): void {
  shell?.remove();
  shell = null;
  drawn = '';
  if (clock) clearInterval(clock);
  clock = null;
}

/* Shows the live card in the chat it belongs to (again after the user comes back to that chat). */
export function syncHelperCard(): void {
  const v = current;
  if (!v || v.phase === 'closed' || v.sessionId !== state.settings.active_session_id) return clear();
  const card = shell?.firstElementChild;
  if (shell?.isConnected && drawn === cardKey(v) && card instanceof HTMLElement) return updateCard(card, v);
  const fresh = helperCard(v, (a) => void api.answerHelpers({ ...a, id: v.id }));
  drawn = cardKey(v);
  if (shell?.isConnected) shell.replaceChildren(fresh);
  else {
    shell = el('div', 'bubble assistant helper-bubble');
    shell.appendChild(fresh);
    els.chatMessages.appendChild(shell);
  }
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  clock ??= setInterval(syncHelperCard, 1000);
}

export function bindHelperCard(): void {
  api.onHelpersEvent((view) => {
    current = view;
    syncHelperCard();
  });
}
