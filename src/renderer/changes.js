// Review of files an agent changed: a card under the reply, a diff viewer,
// and undo for one file or all of them.

const STATUS_MARK = { added: 'A', modified: 'M', deleted: 'D' };

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function counts(f) {
  if (f.added == null && f.removed == null) return '<span class="ch-bin">binary</span>';
  return `<span class="ch-add">+${f.added ?? 0}</span><span class="ch-del">−${f.removed ?? 0}</span>`;
}

export function createChangesUI({ api, panel, onSound, onNotice }) {
  // ---------------------------------------------------------------- diff view
  const view = document.createElement('div');
  view.className = 'diff-view hidden';
  view.innerHTML = `
    <div class="diff-head">
      <button type="button" class="px-btn mini diff-back">Back</button>
      <span class="diff-path"></span>
      <button type="button" class="px-btn mini danger diff-undo">Undo file</button>
    </div>
    <div class="diff-body px"></div>`;
  panel.appendChild(view);
  const vPath = view.querySelector('.diff-path');
  const vBody = view.querySelector('.diff-body');
  const vUndo = view.querySelector('.diff-undo');
  let viewing = null; // { msg, file, refresh }

  const closeView = () => {
    view.classList.add('hidden');
    viewing = null;
  };
  view.querySelector('.diff-back').addEventListener('click', closeView);
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeView();
    }
  });

  function renderDiff(text) {
    vBody.innerHTML = '';
    const lines = String(text || '').split('\n');
    // Skip git's header lines (diff --git, index, ---, +++).
    let start = lines.findIndex((l) => l.startsWith('@@'));
    if (start === -1) start = lines.length;
    if (start === lines.length) {
      vBody.innerHTML = '<div class="diff-line meta">No text differences to show (binary or whitespace-only file).</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    for (const line of lines.slice(start)) {
      if (line === '\\ No newline at end of file') continue;
      const row = document.createElement('div');
      const kind = line.startsWith('@@') ? 'hunk' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'ctx';
      row.className = `diff-line ${kind}`;
      row.textContent = line || ' ';
      frag.appendChild(row);
    }
    vBody.appendChild(frag);
  }

  async function openDiff(msg, file, refresh) {
    viewing = { msg, file, refresh };
    vPath.textContent = file.path;
    vPath.title = file.path;
    syncUndoButton(vUndo, msg, file);
    vBody.innerHTML = '<div class="diff-line meta">Loading…</div>';
    view.classList.remove('hidden');
    view.querySelector('.diff-back').focus();
    const res = await api.diffFile(msg.id, file.path);
    if (viewing?.file !== file) return;
    if (res?.error) vBody.innerHTML = `<div class="diff-line meta">${esc(res.error)}</div>`;
    else renderDiff(res.diff);
  }

  vUndo.addEventListener('click', async () => {
    if (!viewing) return;
    const { msg, file, refresh } = viewing;
    await undo(msg, file.path, vUndo, refresh);
    syncUndoButton(vUndo, msg, msg.changes.files.find((f) => f.path === file.path) || file);
  });

  function syncUndoButton(btn, msg, file) {
    const armed = armedOf(msg).has(file.path);
    btn.classList.toggle('armed', armed);
    btn.disabled = Boolean(file.reverted) || file.revertible === false;
    btn.textContent = file.reverted ? 'Undone' : file.revertible === false ? 'Too large' : armed ? 'Overwrite?' : 'Undo';
    btn.title = armed ? 'Changed again after the job. Click again to overwrite with the earlier version.' : '';
  }

  // ---------------------------------------------------------------- undo
  // First click undoes. If a file was edited again after the job, the button
  // turns into "Overwrite?" and a second click forces it. `key` is a file
  // path or 'all'; the armed state lives on the message so it survives
  // re-rendering.
  const armedOf = (msg) => (msg._armed ||= new Set());

  async function undo(msg, key, btn, refresh) {
    const armed = armedOf(msg);
    const force = armed.has(key);
    btn.disabled = true;
    const res = await api.revertChanges(msg.id, key === 'all' ? 'all' : [key], force);
    btn.disabled = false;
    if (res?.error) {
      onNotice?.(`Undo failed: ${res.error}`);
      return;
    }
    msg.changes = res.changes;
    onSound?.();
    armed.delete(key);
    if (res.conflicts.length) {
      armed.add(key);
      for (const p of res.conflicts) armed.add(p);
      onNotice?.(`Changed again after the job, not undone: ${res.conflicts.join(', ')}. Click Overwrite? to undo anyway.`);
    }
    for (const e of res.errors) onNotice?.(`Could not undo ${e.path}: ${e.message}`);
    refresh?.();
  }

  // ---------------------------------------------------------------- card
  function card(msg) {
    const box = document.createElement('div');
    box.className = 'changes-card';

    const render = () => {
      const files = msg.changes?.files || [];
      const open = files.filter((f) => !f.reverted);
      const add = files.reduce((n, f) => n + (f.reverted ? 0 : f.added || 0), 0);
      const del = files.reduce((n, f) => n + (f.reverted ? 0 : f.removed || 0), 0);
      const more = msg.changes?.total > files.length ? ` (showing ${files.length} of ${msg.changes.total})` : '';
      box.innerHTML = `
        <div class="ch-head">
          <span class="ch-title">${open.length ? `${open.length} file${open.length === 1 ? '' : 's'} changed` : 'All changes undone'}${more}</span>
          ${open.length ? `<span class="ch-sum"><span class="ch-add">+${add}</span><span class="ch-del">−${del}</span></span>` : ''}
          ${open.length ? `<button type="button" class="ch-undo-all${armedOf(msg).has('all') ? ' armed' : ''}">${armedOf(msg).has('all') ? 'Overwrite all?' : 'Undo all'}</button>` : ''}
        </div>
        <div class="ch-list"></div>`;
      const list = box.querySelector('.ch-list');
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
          undo(msg, f.path, btn, render);
        });
        row.appendChild(btn);
        row.addEventListener('click', () => openDiff(msg, f, render));
        list.appendChild(row);
      }
      box.querySelector('.ch-undo-all')?.addEventListener('click', (e) => {
        e.stopPropagation();
        undo(msg, 'all', e.currentTarget, render);
      });
    };

    render();
    return box;
  }

  return { card, closeView, isOpen: () => !view.classList.contains('hidden') };
}
