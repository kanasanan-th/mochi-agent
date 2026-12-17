import { iconSvg } from '../libs/icons';
import { parseDiff } from '../logic/diff-parse';
import type { ChangedFile, ChangesMessage, ChangesUI, ChangesUiOptions } from '../types/changes.types';

/* Review of files an agent changed: a card under the reply, a diff viewer,
   and undo for one file or all of them. */

const STATUS_MARK: Record<string, string> = { added: 'A', modified: 'M', deleted: 'D' };

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

function required<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
}

function counts(f: ChangedFile): string {
  if (f.added == null && f.removed == null) return '<span class="ch-bin">binary</span>';
  return `<span class="ch-add">+${f.added ?? 0}</span><span class="ch-del">−${f.removed ?? 0}</span>`;
}

export function createChangesUI({ api, panel, onSound, onNotice }: ChangesUiOptions): ChangesUI {
  // ---------------------------------------------------------------- diff view
  const view = document.createElement('div');
  view.className = 'diff-view hidden';
  view.innerHTML = `
    <div class="diff-head">
      <button type="button" class="icon-btn diff-back" aria-label="Back to chat" title="Back">${iconSvg('back')}</button>
      <div class="diff-title">
        <span class="diff-path"></span>
        <span class="diff-sub"></span>
      </div>
      <button type="button" class="btn mini danger diff-undo">Undo</button>
    </div>
    <div class="diff-tabs" role="tablist" aria-label="Changed files"></div>
    <div class="diff-body"></div>
    <div class="diff-foot">
      <span class="diff-count"></span>
      <button type="button" class="icon-btn diff-prev" aria-label="Previous file" title="Previous file">${iconSvg('back')}</button>
      <button type="button" class="icon-btn diff-next" aria-label="Next file" title="Next file"><span style="display:block;transform:scaleX(-1)">${iconSvg('back')}</span></button>
    </div>`;
  panel.appendChild(view);
  const vPath = required<HTMLElement>(view, '.diff-path');
  const vBody = required<HTMLElement>(view, '.diff-body');
  const vUndo = required<HTMLButtonElement>(view, '.diff-undo');
  const vSub = required<HTMLElement>(view, '.diff-sub');
  const vTabs = required<HTMLElement>(view, '.diff-tabs');
  const vCount = required<HTMLElement>(view, '.diff-count');
  const vPrev = required<HTMLButtonElement>(view, '.diff-prev');
  const vNext = required<HTMLButtonElement>(view, '.diff-next');
  const vBack = required<HTMLButtonElement>(view, '.diff-back');
  type Viewing = { msg: ChangesMessage; file: ChangedFile; refresh?: () => void };
  let viewing: Viewing | null = null;

  // Step through the changed files of the reply being reviewed.
  const filesOf = (msg: ChangesMessage): ChangedFile[] => msg.changes?.files ?? [];

  function step(delta: number) {
    if (!viewing) return;
    const files = filesOf(viewing.msg);
    const i = files.indexOf(viewing.file) + delta;
    const next = files[i];
    if (i >= 0 && next) void openDiff(viewing.msg, next, viewing.refresh);
  }
  vPrev.addEventListener('click', () => step(-1));
  vNext.addEventListener('click', () => step(1));

  const closeView = () => {
    view.classList.add('hidden');
    viewing = null;
  };
  vBack.addEventListener('click', closeView);
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeView();
    }
  });

  function renderDiff(text: string) {
    vBody.innerHTML = '';
    const { rows, hasText } = parseDiff(text);
    if (!hasText) {
      vBody.innerHTML =
        '<div class="diff-line meta">No text differences to show (binary or whitespace-only file).</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    const MARK = { add: '+', del: '−', ctx: '' } as const;
    for (const r of rows) {
      const el = document.createElement('div');
      if (r.type === 'hunk') {
        el.className = 'diff-line hunk';
        el.textContent = r.text;
      } else {
        el.className = `diff-line ${r.type}`;
        el.innerHTML = `<span class="n">${r.oldNo}</span><span class="n">${r.newNo}</span><span class="mk">${MARK[r.type]}</span><span class="t"></span>`;
        required<HTMLElement>(el, '.t').textContent = r.text || ' ';
      }
      frag.appendChild(el);
    }
    vBody.appendChild(frag);
  }

  // One tab per changed file; the active one is kept in view.
  function renderTabs(msg: ChangesMessage, active: ChangedFile, refresh?: () => void) {
    vTabs.innerHTML = '';
    for (const f of filesOf(msg)) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(f === active));
      tab.className = `diff-tab ${f.status}${f.reverted ? ' reverted' : ''}`;
      tab.title = f.path;
      const base = f.path.split('/').pop();
      tab.innerHTML = `<span class="ch-mark">${STATUS_MARK[f.status] || 'M'}</span><span class="tn">${esc(base)}</span>`;
      tab.addEventListener('click', () => void openDiff(msg, f, refresh));
      vTabs.appendChild(tab);
    }
    vTabs.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  async function openDiff(msg: ChangesMessage, file: ChangedFile, refresh?: () => void) {
    viewing = { msg, file, refresh };
    const files = filesOf(msg);
    const idx = files.indexOf(file);
    vPath.textContent = file.path;
    vPath.title = file.path;
    vSub.innerHTML =
      `${esc(file.status)}` +
      (file.added == null && file.removed == null
        ? ''
        : ` · <span class="ch-add">+${file.added ?? 0}</span> <span class="ch-del">−${file.removed ?? 0}</span>`);
    const live = files.filter((f) => !f.reverted);
    const plus = live.reduce((n, f) => n + (f.added || 0), 0);
    const minus = live.reduce((n, f) => n + (f.removed || 0), 0);
    vCount.innerHTML = `${idx + 1} of ${files.length} · <span class="ch-add">+${plus}</span> <span class="ch-del">−${minus}</span>`;
    renderTabs(msg, file, refresh);
    vPrev.disabled = idx <= 0;
    vNext.disabled = idx >= files.length - 1;
    syncUndoButton(vUndo, msg, file);
    vBody.innerHTML = '<div class="diff-line meta">Loading…</div>';
    view.classList.remove('hidden');
    vBack.focus();
    const res = await api.diffFile(msg.id, file.path);
    if (viewing?.file !== file) return;
    if (res.error !== undefined) vBody.innerHTML = `<div class="diff-line meta">${esc(res.error)}</div>`;
    else renderDiff(res.diff);
  }

  vUndo.addEventListener('click', async () => {
    if (!viewing) return;
    const { msg, file, refresh } = viewing;
    await undo(msg, file.path, vUndo, refresh);
    syncUndoButton(vUndo, msg, filesOf(msg).find((f) => f.path === file.path) || file);
  });

  function syncUndoButton(btn: HTMLButtonElement, msg: ChangesMessage, file: ChangedFile) {
    const armed = armedOf(msg).has(file.path);
    btn.classList.toggle('armed', armed);
    btn.disabled = Boolean(file.reverted) || file.revertible === false;
    btn.textContent = file.reverted
      ? 'Undone'
      : file.revertible === false
        ? 'Too large'
        : armed
          ? 'Overwrite?'
          : 'Undo';
    btn.title = armed ? 'Changed again after the job. Click again to overwrite with the earlier version.' : '';
  }

  // ---------------------------------------------------------------- undo
  /* First click undoes. If a file was edited again after the job, the button
     turns into "Overwrite?" and a second click forces it. `key` is a file
     path or 'all'; the armed state lives on the message so it survives
     re-rendering. */
  const armedOf = (msg: ChangesMessage): Set<string> => (msg._armed ||= new Set<string>());

  async function undo(msg: ChangesMessage, key: string, btn: HTMLButtonElement, refresh?: () => void) {
    const armed = armedOf(msg);
    const force = armed.has(key);
    btn.disabled = true;
    const res = await api.revertChanges(msg.id, key === 'all' ? 'all' : [key], force);
    btn.disabled = false;
    if (res.error !== undefined) {
      onNotice?.(`Undo failed: ${res.error}`);
      return;
    }
    msg.changes = res.changes;
    onSound?.();
    armed.delete(key);
    if (res.conflicts.length) {
      armed.add(key);
      for (const p of res.conflicts) armed.add(p);
      onNotice?.(
        `Changed again after the job, not undone: ${res.conflicts.join(', ')}. Click Overwrite? to undo anyway.`
      );
    }
    for (const e of res.errors) onNotice?.(`Could not undo ${e.path}: ${e.message}`);
    refresh?.();
  }

  // ---------------------------------------------------------------- card
  function card(msg: ChangesMessage): HTMLElement {
    const box = document.createElement('div');
    box.className = 'changes-card';

    const render = () => {
      const files = msg.changes?.files || [];
      const open = files.filter((f) => !f.reverted);
      const add = files.reduce((n, f) => n + (f.reverted ? 0 : f.added || 0), 0);
      const del = files.reduce((n, f) => n + (f.reverted ? 0 : f.removed || 0), 0);
      const more =
        (msg.changes?.total ?? 0) > files.length ? ` (showing ${files.length} of ${msg.changes?.total})` : '';
      box.innerHTML = `
        <div class="ch-head">
          <span class="ch-title">${open.length ? `${open.length} file${open.length === 1 ? '' : 's'} changed` : 'All changes undone'}${more}</span>
          ${open.length ? `<span class="ch-sum"><span class="ch-add">+${add}</span><span class="ch-del">−${del}</span></span>` : ''}
          ${open.length ? '<button type="button" class="ch-review">Review</button>' : ''}
          ${open.length ? `<button type="button" class="ch-undo-all${armedOf(msg).has('all') ? ' armed' : ''}">${armedOf(msg).has('all') ? 'Overwrite all?' : 'Undo all'}</button>` : ''}
        </div>
        <div class="ch-list"></div>`;
      const list = required<HTMLElement>(box, '.ch-list');
      for (const f of files) {
        const row = document.createElement('div');
        row.className = `ch-row ${f.status}${f.reverted ? ' reverted' : ''}`;
        row.title = `${f.path}\nClick to view the diff`;
        row.innerHTML = `
          <span class="ch-mark">${STATUS_MARK[f.status] || 'M'}</span>
          <span class="ch-path">${esc(f.path)}</span>
          <span class="ch-counts">${counts(f)}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ch-undo';
        syncUndoButton(btn, msg, f);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          void undo(msg, f.path, btn, render);
        });
        row.appendChild(btn);
        row.addEventListener('click', () => void openDiff(msg, f, render));
        list.appendChild(row);
      }
      box.querySelector('.ch-review')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const first = files.find((f) => !f.reverted) || files[0];
        if (first) void openDiff(msg, first, render);
      });
      const undoAll = box.querySelector<HTMLButtonElement>('.ch-undo-all');
      undoAll?.addEventListener('click', (e) => {
        e.stopPropagation();
        void undo(msg, 'all', undoAll, render);
      });
    };

    render();
    return box;
  }

  return { card, closeView, isOpen: () => !view.classList.contains('hidden') };
}
