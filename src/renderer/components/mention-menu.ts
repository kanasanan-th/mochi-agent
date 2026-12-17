import { state } from '../store/state';
import { els } from '../store/elements';
import { api } from '../libs/api';
import { mentionAtCaret } from '../../shared/mentions';
import type { PathEntry } from '../../shared/types/slime-api';
import { closeSlash } from './slash-menu';
import { autoGrowInput } from './composer';

/* "@" in the message box lists the files and folders of the working folder; picking one writes "@path" into the
   text. Only the path is sent: the agent opens the file itself. The list comes from the main process, which keeps
   it inside the working folder. */

const SEARCH_DEBOUNCE_MS = 70;
let items: PathEntry[] = [];
let index = 0;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

export const mentionOpen = (): boolean => !els.mentionMenu.classList.contains('hidden');

export function closeMention(): void {
  els.mentionMenu.classList.add('hidden');
  items = [];
  index = 0;
  seq++;
  if (timer) clearTimeout(timer);
  timer = null;
}

function row(entry: PathEntry, i: number): HTMLElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `mi slash mention${i === index ? ' active' : ''}`;
  b.setAttribute('role', 'option');
  b.setAttribute('aria-selected', String(i === index));
  const trimmed = entry.path.replace(/\/$/, '');
  const slash = trimmed.lastIndexOf('/');
  const name = document.createElement('span');
  name.className = `nm mention-${entry.kind}`;
  name.textContent = trimmed.slice(slash + 1) + (entry.kind === 'dir' ? '/' : '');
  const dir = document.createElement('span');
  dir.className = 'ds';
  dir.textContent = slash >= 0 ? trimmed.slice(0, slash + 1) : '';
  const tag = document.createElement('span');
  tag.className = 'tg';
  tag.textContent = entry.kind === 'dir' ? 'folder' : 'file';
  b.append(name, dir, tag);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    pick(entry);
  });
  return b;
}

function render(note?: string): void {
  const m = els.mentionMenu;
  m.replaceChildren();
  const hd = document.createElement('div');
  hd.className = 'hd';
  hd.textContent = 'FILES AND FOLDERS';
  m.append(hd);
  if (note) {
    const n = document.createElement('div');
    n.className = 'note';
    n.textContent = note;
    m.append(n);
  }
  items.forEach((e, i) => m.append(row(e, i)));
  if (items.length) {
    const foot = document.createElement('div');
    foot.className = 'note';
    foot.textContent = '↑↓ choose · Tab or Enter to use · Esc to close';
    m.append(foot);
  }
  m.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  m.classList.remove('hidden');
}

/* Called when the text or the caret changes. */
export function updateMention(): void {
  const box = els.chatInput;
  const at = box.selectionStart === box.selectionEnd ? mentionAtCaret(box.value, box.selectionStart) : null;
  if (!at) {
    if (mentionOpen()) closeMention();
    return;
  }
  closeSlash();
  const projectPath = state.settings.project_path;
  if (!projectPath) {
    items = [];
    render('เลือกโฟลเดอร์โปรเจกต์ก่อน จึงจะอ้างไฟล์ด้วย @ ได้');
    return;
  }
  const mine = ++seq;
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const res = await api.searchPaths({ projectPath, scopePath: state.settings.scope_path || '', query: at.query });
      if (mine !== seq) return; /* a newer search is on its way */
      items = res.items;
      index = Math.min(index, Math.max(0, items.length - 1));
      if (items.length) render();
      else render(at.query ? 'ไม่พบไฟล์หรือโฟลเดอร์ที่ตรงกัน' : 'โฟลเดอร์นี้ว่างเปล่า');
    } catch {
      if (mine === seq) closeMention();
    }
  }, SEARCH_DEBOUNCE_MS);
}

/* Writes "@path" in place of "@query". A folder keeps the menu open so the user can go deeper; a file ends with a space. */
function pick(entry: PathEntry): void {
  const box = els.chatInput;
  const at = mentionAtCaret(box.value, box.selectionStart);
  if (!at) {
    closeMention();
    return;
  }
  const insert = `@${entry.path}${entry.kind === 'dir' ? '' : ' '}`;
  const before = box.value.slice(0, at.start);
  const after = box.value.slice(box.selectionStart);
  box.value = before + insert + after;
  const caret = (before + insert).length;
  box.setSelectionRange(caret, caret);
  box.focus();
  autoGrowInput();
  index = 0;
  if (entry.kind === 'dir') updateMention();
  else closeMention();
}

/* Keys for the open menu; true when the key was used. */
export function handleMentionKey(e: KeyboardEvent): boolean {
  if (!mentionOpen() || e.isComposing) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeMention();
    return true;
  }
  if (!items.length) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    index = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    render();
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    const entry = items[index];
    if (entry) pick(entry);
    return true;
  }
  return false;
}
