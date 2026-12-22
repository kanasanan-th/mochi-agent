/* "Notes of this chat" inside the Context card: a line that opens them, the notes themselves, and editing one part at a
   time. Texts come from a model or the user, so they are only written with textContent. */
import {
  NOTE_KEYS,
  NOTE_LIMITS,
  type ChatNotesChange,
  type ChatNotesView,
  type NoteKey
} from '../../shared/types/chat-notes';
import { api } from '../libs/api';
import { state } from '../store/state';
import { el } from './widget-dom';

const TITLE: Record<NoteKey, string> = {
  goal: 'เป้าหมาย',
  decided: 'ตัดสินใจแล้ว',
  done: 'ทำเสร็จแล้ว',
  open: 'ยังค้าง'
};

let view: ChatNotesView | null = null;
let session: number | null = null;
let failed = false;
let page: 'closed' | 'notes' | 'confirm' = 'closed';
let editing: NoteKey | null = null;
let busy = false;
let error = '';
/* Unsaved text per chat and part: closing the card or switching chats must not lose it. */
const drafts = new Map<string, string>();
let redraw: () => void = () => {};

const draftKey = (key: NoteKey): string => `${session}:${key}`;

const act = (label: string, cls: string, run: () => void, name = ''): HTMLButtonElement => {
  const b = el('button', cls, label);
  b.type = 'button';
  if (name) b.setAttribute('aria-label', name);
  b.addEventListener('click', (e) => {
    e.stopPropagation(); /* the card redraws: the click would then look like one outside it and close it */
    run();
  });
  return b;
};

const show = (next: typeof page): void => {
  page = next;
  editing = null;
  error = '';
  redraw();
};

/* Omit has to be applied to each member of the union, or the fields that differ would be lost. */
type Change<T = ChatNotesChange> = T extends unknown ? Omit<T, 'sessionId'> : never;

async function change(what: Change, after: () => void): Promise<void> {
  const id = session;
  if (busy || id === null) return;
  busy = true;
  error = '';
  redraw();
  try {
    const next = await api.changeChatNotes({ ...what, sessionId: id });
    if (what.action === 'save') drafts.delete(`${id}:${what.key}`);
    if (session === id) {
      view = next;
      after();
    }
  } catch {
    if (session === id) error = 'บันทึกไม่สำเร็จ ลองอีกครั้ง';
  } finally {
    busy = false;
    redraw();
  }
}

export async function loadChatNotes(): Promise<void> {
  const id = state.settings.active_session_id;
  if (id !== session) {
    session = id;
    view = null;
    page = 'closed';
    editing = null;
    error = '';
  }
  if (typeof id !== 'number') return;
  try {
    const next = await api.getChatNotes(id);
    if (session !== id) return;
    view = next;
    failed = false;
  } catch {
    if (session !== id) return;
    failed = true;
  }
  redraw();
}

function editor(key: NoteKey): HTMLElement {
  const box = el('div', 'cn-sec');
  const label = el('label', 'cn-hd', TITLE[key]);
  label.htmlFor = 'cn-edit';
  const area = el('textarea', 'mw-text');
  area.id = 'cn-edit';
  area.rows = key === 'goal' ? 2 : 4;
  area.maxLength = NOTE_LIMITS.items * NOTE_LIMITS.text;
  area.value = drafts.get(draftKey(key)) ?? (view?.notes?.parts[key] ?? []).join('\n');
  area.disabled = busy;
  area.addEventListener('input', () => drafts.set(draftKey(key), area.value));
  const bar = el('div', 'mw-bar');
  const save = act(busy ? 'กำลังบันทึก' : 'บันทึก', 'mw-btn primary', () => {
    /* A goal typed on several lines is still one goal. */
    const lines = key === 'goal' ? [area.value] : area.value.split('\n');
    void change({ action: 'save', key, lines }, () => (editing = null));
  });
  const cancel = act('ยกเลิก', 'mw-btn', () => {
    drafts.delete(draftKey(key));
    show('notes');
  });
  save.disabled = cancel.disabled = busy;
  bar.append(save, cancel);
  box.append(
    label,
    el('div', 'us-note', key === 'goal' ? 'หนึ่งประโยค' : `หนึ่งบรรทัดต่อหนึ่งเรื่อง ไม่เกิน ${NOTE_LIMITS.items} เรื่อง`),
    area
  );
  if (error) {
    const msg = el('div', 'cn-bad', `${error} ข้อความที่พิมพ์ยังอยู่`);
    msg.setAttribute('role', 'alert');
    box.append(msg);
  }
  box.append(bar);
  return box;
}

function part(key: NoteKey): HTMLElement {
  if (editing === key) return editor(key);
  const box = el('div', 'cn-sec');
  const top = el('div', 'cn-row');
  const edit = act(
    drafts.has(draftKey(key)) ? 'แก้ไขต่อ' : 'แก้ไข',
    'cn-link',
    () => {
      editing = key;
      error = '';
      redraw();
      document.getElementById('cn-edit')?.focus();
    },
    `แก้ไข${TITLE[key]}`
  );
  edit.disabled = busy;
  top.append(el('span', 'cn-hd', TITLE[key]), edit);
  box.append(top);
  const lines = view?.notes?.parts[key] ?? [];
  if (!lines.length) box.append(el('div', 'us-note', 'ยังไม่มี'));
  else if (key === 'goal') box.append(el('div', 'cn-text', lines[0]));
  else {
    const list = el('ul', 'cn-list');
    for (const t of lines) list.append(el('li', '', t));
    box.append(list);
  }
  if (view?.notes?.mine.includes(key)) {
    const mine = el('div', 'us-note', 'คุณแก้เอง Agent จะไม่เขียนทับ ');
    mine.append(act('ให้ Agent อัปเดตต่อ', 'cn-link', () => void change({ action: 'release', key }, () => {})));
    box.append(mine);
  }
  return box;
}

const status = (): HTMLElement => {
  const misses = view?.notes?.misses ?? 0;
  if (!view?.notes) return el('div', 'us-note', 'Agent จะเริ่มจดเมื่อคุยต่อ');
  return misses
    ? el('div', 'us-note cn-warn', `! ยังไม่อัปเดตมา ${misses} คำตอบ ใช้บันทึกเดิมอยู่`)
    : el('div', 'us-note', 'อัปเดตจากคำตอบล่าสุด');
};

function notesPage(): HTMLElement[] {
  const top = el('div', 'cn-row');
  top.append(
    el('span', 'cn-hd', 'บันทึกของแชทนี้'),
    act('กลับ', 'cn-link', () => show('closed'))
  );
  if (page === 'confirm') {
    const box = el('div', 'cn-sec');
    const bar = el('div', 'mw-bar');
    const yes = act(
      'ล้างบันทึก',
      'mw-btn primary',
      () =>
        void change({ action: 'clear' }, () => {
          for (const key of NOTE_KEYS) drafts.delete(draftKey(key));
          page = view?.quotes.length ? 'notes' : 'closed';
        })
    );
    const no = act('ยกเลิก', 'mw-btn', () => show('notes'));
    yes.disabled = no.disabled = busy;
    bar.append(yes, no);
    box.append(
      el('div', 'cn-text', 'ล้างบันทึกทั้งหมดของแชทนี้ไหม รวมส่วนที่คุณแก้เอง'),
      el('div', 'us-note', 'ข้อความในแชทยังอยู่ครบ แต่บันทึกที่ล้างแล้วเรียกคืนไม่ได้'),
      ...(error ? [el('div', 'cn-bad', error)] : []),
      bar
    );
    return [top, box];
  }
  const out = [top, status()];
  if (view?.notes) out.push(...NOTE_KEYS.map(part));
  if (error && !editing) out.push(el('div', 'cn-bad', error));
  if (view?.quotes.length) {
    const box = el('details', 'cn-sec');
    box.open = !view.notes;
    box.append(el('summary', 'cn-text', `ข้อความเดิมของคุณที่ส่งให้ Agent (${view.quotes.length})`));
    for (const q of view.quotes) box.append(el('blockquote', 'cn-quote', q));
    out.push(box);
  }
  if (view?.notes) {
    const box = el('div', 'cn-sec');
    box.append(act('ล้างบันทึก', 'cn-link', () => show('confirm')));
    out.push(box);
  }
  return out;
}

/* True while the user types: the card must not be redrawn under them by something else. */
export const isEditingNotes = (): boolean => editing !== null && document.activeElement?.id === 'cn-edit' && !busy;

/* The whole card when the notes are open, else null. */
export const openNotesPage = (): HTMLElement[] | null => (page === 'closed' ? null : notesPage());

/* The line in the Context card. */
export function notesLine(): HTMLElement {
  const box = el('div', 'cn-sec');
  const top = el('div', 'cn-row');
  top.append(el('span', 'cn-hd', 'บันทึกของแชทนี้'));
  const count = NOTE_KEYS.reduce((n, k) => n + (view?.notes?.parts[k].length ?? 0), 0);
  if (view?.notes || view?.quotes.length) top.append(act('ดูและแก้ไข', 'cn-link', () => show('notes')));
  box.append(top);
  if (failed && !view) box.append(el('div', 'cn-bad', 'โหลดบันทึกไม่สำเร็จ ปิดแล้วเปิดการ์ดอีกครั้ง'));
  else if (!view) box.append(el('div', 'us-note', 'กำลังโหลด'));
  else if (view.notes?.misses) box.append(status());
  else if (view.notes) box.append(el('div', 'us-note', `${count} เรื่อง อัปเดตจากคำตอบล่าสุด`));
  else box.append(el('div', 'us-note', view.quotes.length ? 'Agent จะเริ่มจดเมื่อคุยต่อ' : 'เริ่มจดเมื่อมีงานในแชทนี้'));
  return box;
}

export function bindChatNotes(onChange: () => void): void {
  redraw = onChange;
}
