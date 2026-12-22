import { iconSvg } from '../libs/icons';
import { parseDiff } from '../logic/diff-parse';
import { currentStep, shortBranch, stepList, type StepInput } from '../logic/job-steps';
import type { JobFolderInfo } from '../../shared/types/worktree';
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

export function createChangesUI({ api, panel, onSound, onNotice, onOpenUrl }: ChangesUiOptions): ChangesUI {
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

  // ---------------------------------------------------------------- job branch
  /* A job that ran in its own branch: commit what it did, push the branch, open the pull request page, or throw the
     job away. Pushing and discarding need a second click; nothing is pushed or deleted by accident. */
  function branchBar(msg: ChangesMessage, rerender: () => void): HTMLElement {
    const tree = msg.changes?.worktree;
    const bar = document.createElement('div');
    bar.className = 'ch-branch';
    if (!tree) return bar;
    const dir = tree.path;
    const branch = tree.branch;
    const open = (msg.changes?.files || []).filter((f) => !f.reverted);
    /* Kept on the message: the card is drawn again after an Undo, and the steps already done must not be forgotten. */
    const job = (msg._job ||= { committed: false, pushed: false, prOpened: false, hasRemote: null, compareUrl: '' });
    bar.innerHTML = `
      <div class="ch-branch-line">
        <span class="ch-branch-name" title="${esc(branch)}">${esc(shortBranch(branch))}</span>
        <button type="button" class="ch-copy" aria-label="Copy branch name" title="Copy branch name">${iconSvg('copy', 14)}</button>
      </div>
      <ol class="ch-steps" aria-label="Steps for this job"></ol>
      <textarea class="ch-msg hidden" rows="2" maxlength="2000" aria-label="Commit message" placeholder="Commit message"></textarea>
      <div class="ch-actions">
        <button type="button" class="ch-review ch-primary"></button>
        <button type="button" class="ch-act ch-stop hidden">Stop</button>
      </div>
      <div class="ch-reason" role="status"></div>
      <div class="ch-branch-note" role="status"></div>
      <div class="ch-check-list"></div>
      <details class="ch-more">
        <summary>More</summary>
        <div class="ch-more-body">
          <button type="button" class="ch-act ch-install"></button>
          <label class="ch-scripts hidden" title="Packages may run their own install scripts. Off by default: they run code on this computer."><input type="checkbox" class="ch-allow-scripts" /> allow install scripts</label>
          <button type="button" class="ch-act ch-checks hidden"></button>
          <button type="button" class="ch-act ch-discard">Discard job</button>
        </div>
      </details>`;
    const stepsEl = required<HTMLElement>(bar, '.ch-steps');
    const note = required<HTMLElement>(bar, '.ch-branch-note');
    const reason = required<HTMLElement>(bar, '.ch-reason');
    const msgBox = required<HTMLTextAreaElement>(bar, '.ch-msg');
    const primary = required<HTMLButtonElement>(bar, '.ch-primary');
    const stopBtn = required<HTMLButtonElement>(bar, '.ch-stop');
    const actions = required<HTMLElement>(bar, '.ch-actions');
    const moreBody = required<HTMLElement>(bar, '.ch-more-body');
    const installBtn = required<HTMLButtonElement>(bar, '.ch-install');
    const scriptsBox = required<HTMLElement>(bar, '.ch-scripts');
    const allowScripts = required<HTMLInputElement>(bar, '.ch-allow-scripts');
    const checksBtn = required<HTMLButtonElement>(bar, '.ch-checks');
    const discardBtn = required<HTMLButtonElement>(bar, '.ch-discard');
    const checkList = required<HTMLElement>(bar, '.ch-check-list');
    const say = (text: string) => {
      note.textContent = text;
    };
    let info: JobFolderInfo | null = null;
    let busy = false;
    let needsReview: 'install' | 'checks' | null = null;
    let pushArmed = false;
    let discardArmed = false;

    const checkLine = (r: { name: string; status: string; ms: number; tail: string }): string => {
      const label: Record<string, string> = {
        pass: 'passed',
        fail: 'failed',
        timeout: 'timed out',
        cancelled: 'stopped',
        missing: 'missing',
        tampered: 'not trusted',
        notrun: 'not run'
      };
      const tail = r.status !== 'pass' && r.tail ? `<pre class="ch-tail">${esc(r.tail.slice(-1200))}</pre>` : '';
      return `<div class="ch-check ${r.status}"><span class="ch-check-name">${esc(r.name)}</span><span class="ch-check-state">${label[r.status] ?? r.status}${r.ms ? ` · ${(r.ms / 1000).toFixed(1)}s` : ''}</span>${tail}</div>`;
    };

    const input = (): StepInput => ({
      openFiles: open.length,
      requiredChecks: info?.required.length ?? 0,
      gateOk: info ? info.gate.ok : true,
      committed: job.committed,
      pushed: job.pushed,
      hasRemote: job.hasRemote,
      hasPullRequestPage: Boolean(job.compareUrl),
      prOpened: job.prOpened
    });

    /* The main button and everything around it follow the step the job is on. */
    let primaryAction: (() => Promise<void>) | null = null;
    function render(): void {
      /* Until the job folder has answered (are checks required?) nothing can be offered: a Commit button shown now
         could be taken back a moment later. */
      if (!info) {
        stepsEl.innerHTML = '';
        primary.textContent = 'Checking…';
        primary.disabled = true;
        primary.title = 'Reading the state of the job folder';
        primary.classList.remove('armed');
        primaryAction = null;
        return;
      }
      const now = input();
      const step = currentStep(now);
      stepsEl.innerHTML = stepList(now)
        .map(
          (s) =>
            `<li class="ch-step ${s.state}"${s.state === 'current' ? ' aria-current="step"' : ''}>${esc(s.label)}</li>`
        )
        .join('');
      msgBox.classList.toggle('hidden', step !== 'commit');
      const lastRun = info?.lastRun;
      const failed = Boolean(lastRun?.results.some((r) => r.status === 'fail'));
      /* An install is offered next to the main button when a check failed (a missing dependency is the usual cause). */
      const installUp = step === 'checks' && failed;
      (installUp ? actions : moreBody).prepend(installBtn);
      installBtn.after(scriptsBox);
      installBtn.disabled = busy || !info?.install.ok;
      installBtn.textContent = needsReview === 'install' ? 'Install anyway' : 'Install dependencies';
      installBtn.title = info
        ? info.install.ok
          ? `Runs: ${allowScripts.checked ? info.install.displayWithScripts : info.install.display} in the job folder`
          : `Cannot install: ${info.install.error}`
        : '';
      scriptsBox.classList.toggle('hidden', !info?.install.ok);
      checksBtn.classList.toggle('hidden', !info?.required.length || step === 'checks');
      checksBtn.disabled = busy;
      checksBtn.textContent = needsReview === 'checks' ? 'Run checks anyway' : 'Run checks again';
      stopBtn.classList.toggle('hidden', !busy);
      if (lastRun) checkList.innerHTML = lastRun.results.map(checkLine).join('');

      primary.classList.remove('armed');
      primary.disabled = busy;
      reason.textContent = '';
      primaryAction = null;
      if (step === 'review') {
        primary.textContent = job.committed ? 'Done' : 'Nothing to commit';
        primary.disabled = true;
        reason.textContent = 'All changes were undone, so there is nothing to commit.';
      } else if (step === 'checks') {
        primary.textContent =
          needsReview === 'checks'
            ? 'Run checks anyway'
            : lastRun
              ? 'Run checks again'
              : `Run checks (${info?.required.join(', ') ?? ''})`;
        primaryAction = runTheChecks;
        reason.textContent = lastRun
          ? 'A required check has not passed on these files. Fix it, or undo the change, then run the checks again.'
          : `The project requires checks before a commit. Run them first.`;
      } else if (step === 'commit') {
        primary.textContent = `Commit ${open.length} file${open.length === 1 ? '' : 's'}`;
        primaryAction = commit;
      } else if (step === 'push') {
        primary.textContent = pushArmed ? 'Push to origin?' : 'Push';
        primary.classList.toggle('armed', pushArmed);
        primaryAction = push;
      } else if (step === 'pr') {
        primary.textContent = 'Open PR page';
        primaryAction = async () => {
          job.prOpened = true;
          onOpenUrl?.(job.compareUrl);
          render();
        };
      } else {
        primary.textContent = job.committed && job.hasRemote === false ? 'Committed' : 'Done';
        primary.disabled = true;
      }
      primary.title = primary.disabled && reason.textContent ? reason.textContent : '';
      if (busy) primary.title = 'Working…';
    }

    /* Reads what can be done in this job folder, and whether there is a remote to push to (asked once). */
    async function refreshInfo(): Promise<void> {
      const got = await api.getJobFolderInfo({ path: dir });
      if (!('error' in got)) info = got;
      if (job.hasRemote === null) {
        const remote = await api.getJobRemote({ path: dir });
        if (remote.ok) {
          job.hasRemote = true;
          job.compareUrl = remote.compareUrl ?? '';
        } else if (/origin/.test(remote.error)) job.hasRemote = false;
      }
      render();
    }
    allowScripts.addEventListener('change', render);

    /* An install or a run of the checks can take minutes: show it is working and let the person stop it. */
    async function working<T>(label: string, work: () => Promise<T>): Promise<T> {
      busy = true;
      render();
      say(label);
      try {
        return await work();
      } finally {
        busy = false;
      }
    }
    stopBtn.addEventListener('click', () => void api.cancelJobOperation({ path: dir }));

    async function runTheChecks(): Promise<void> {
      const res = await working('Running the checks…', () =>
        api.runJobChecks({ path: dir, acceptChanged: needsReview === 'checks' })
      );
      needsReview = null;
      if (!res.ok) {
        say(`Could not run the checks: ${res.error}`);
      } else if (res.run.results.some((r) => r.status === 'tampered')) {
        needsReview = 'checks';
        say(
          `This job changed the scripts ${res.run.changedScripts.join(', ')}, so the checks were not run. Review them, then click "Run checks anyway".`
        );
      } else if (res.run.results.every((r) => r.status === 'pass')) {
        onSound?.();
        say('All required checks passed on the files as they are now.');
      } else {
        say('');
      }
      await refreshInfo();
    }

    async function commit(): Promise<void> {
      if (!msgBox.value.trim()) {
        say('Write a commit message first.');
        msgBox.focus();
        return;
      }
      primary.disabled = true;
      const res = await api.commitJobFiles({ path: dir, files: open.map((f) => f.path), message: msgBox.value });
      if (!res.ok) {
        say(`Could not commit: ${res.error}`);
        await refreshInfo();
        return;
      }
      onSound?.();
      job.committed = true;
      say(
        `Committed ${res.files} file${res.files === 1 ? '' : 's'} (${res.commit}) on ${branch}. Nothing is pushed yet.`
      );
      await refreshInfo();
    }

    async function push(): Promise<void> {
      if (!pushArmed) {
        pushArmed = true;
        const remote = await api.getJobRemote({ path: dir });
        say(remote.ok ? `Click again to push ${branch} to ${remote.display}.` : `Cannot push: ${remote.error}`);
        render();
        return;
      }
      pushArmed = false;
      const res = await working('Pushing…', () => api.pushJobBranch({ path: dir }));
      if (!res.ok) {
        say(`Push failed: ${res.error}`);
      } else {
        job.pushed = true;
        say(`Pushed ${res.branch}.`);
      }
      render();
    }

    primary.addEventListener('click', () => void primaryAction?.());
    installBtn.addEventListener('click', async () => {
      const res = await working('Installing dependencies… this can take a few minutes.', () =>
        api.installJobDependencies({
          path: dir,
          allowScripts: allowScripts.checked,
          acceptChanged: needsReview === 'install'
        })
      );
      needsReview = null;
      if (res.ok) {
        onSound?.();
        say(`Installed (${res.display}, ${(res.ms / 1000).toFixed(1)}s). Run the checks again.`);
      } else if (res.changed?.length) {
        needsReview = 'install';
        say(`${res.error} Review ${res.changed.join(' and ')} in the changed files, then click "Install anyway".`);
      } else {
        say(`Install failed: ${res.error}${res.tail ? `\n${res.tail.slice(-600)}` : ''}`);
      }
      await refreshInfo();
    });
    checksBtn.addEventListener('click', () => void runTheChecks());
    required<HTMLButtonElement>(bar, '.ch-copy').addEventListener('click', () => {
      void navigator.clipboard?.writeText(branch).then(
        () => say('Branch name copied.'),
        () => say('Could not copy the branch name.')
      );
    });

    discardBtn.addEventListener('click', async () => {
      if (!discardArmed) {
        discardArmed = true;
        discardBtn.classList.add('armed');
        discardBtn.textContent = 'Delete branch and folder?';
        say('The branch and the job folder are deleted. Your own folder is not touched.');
        return;
      }
      const res = await api.discardJobBranch({ path: dir });
      discardArmed = false;
      discardBtn.classList.remove('armed');
      discardBtn.textContent = 'Discard job';
      if (!res.ok) {
        say(`Could not discard: ${res.error}`);
        return;
      }
      onNotice?.(`Job branch ${branch} was deleted.`);
      if (msg.changes)
        msg.changes = {
          ...msg.changes,
          files: msg.changes.files.map((f) => ({ ...f, reverted: true })),
          worktree: undefined
        };
      msg._job = undefined;
      rerender();
    });

    render();
    void refreshInfo();
    return bar;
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
      if (msg.changes?.worktree) box.appendChild(branchBar(msg, render));
      for (const f of files) {
        const row = document.createElement('div');
        row.className = `ch-row ${f.status}${f.reverted ? ' reverted' : ''}`;
        row.title = `${f.path}\nClick to view the diff`;
        row.innerHTML = `
          <span class="ch-mark">${STATUS_MARK[f.status] || 'M'}</span>
          <span class="ch-path">${esc(f.path)}</span>
          ${f.blockedBy ? `<span class="ch-lock" title="Protected by the project policy (${esc(f.blockedBy)})">protected</span>` : ''}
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
