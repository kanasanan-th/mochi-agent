import { state } from '../store/state';
import { $ } from '../utils/dom';
import { els } from '../store/elements';
import { api } from '../libs/api';
import { setChatOpen, switchTab } from '../pages/shell';
import { focusPillText } from '../pages/productivity';

// ---------------------------------------------------------------------------
/* Slime behaviours tied to the work: a small copy per running job, a status
   pill while the chat is minimised, and feeding files by dropping them on it. */
// ---------------------------------------------------------------------------
export const wpText = $('wp-text');
export const wpJobs = $('wp-jobs');
export function updateWorkPill() {
  const running = state.jobs.filter((j) => j.status === 'running');
  const focusText = running.length === 0 ? focusPillText() : null;
  const show =
    (running.length > 0 || Boolean(focusText)) &&
    !state.settings.chat_open &&
    els.speechToast.classList.contains('hidden');
  els.workPill.classList.toggle('hidden', !show);
  if (!show) return;
  const stopBtn = $('wp-stop');
  if (running.length > 0) {
    stopBtn.classList.remove('hidden');
    const oldest = Math.min(...running.map((j) => j.startedAt || Date.now()));
    const secs = Math.max(0, Math.round((Date.now() - oldest) / 1000));
    wpText.textContent = `Working · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    wpJobs.textContent = running.length > 1 ? `${running.length} jobs` : '';
  } else if (focusText) {
    stopBtn.classList.add('hidden');
    wpText.textContent = focusText;
    wpJobs.textContent = '';
  }
}
export const MAX_MINIS = 4;
export const miniEls = new Map<number, { el: HTMLButtonElement; leaving: boolean }>(); // job id -> { el, leaving }

export function layoutMinis() {
  let i = 0;
  for (const m of miniEls.values()) {
    if (m.leaving) continue;
    const side = i % 2 === 0 ? -1 : 1;
    m.el.style.setProperty('--dx', `${side * (84 + Math.floor(i / 2) * 38)}px`);
    i++;
  }
}
export function syncMinis() {
  const live = state.jobs.filter((j) => j.status === 'running');
  const liveIds = new Set(live.map((j) => j.id));

  for (const j of live) {
    if (miniEls.has(j.id) || [...miniEls.values()].filter((m) => !m.leaving).length >= MAX_MINIS) continue;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `jobcopy effort-${j.effort || 'medium'}`;
    el.title = `#${j.id} ${j.title || ''} (click to open jobs)`;
    el.setAttribute('aria-label', `Job ${j.id}: ${j.title || ''}`);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      setChatOpen(true);
      switchTab('jobs');
    });
    els.minis.appendChild(el);
    miniEls.set(j.id, { el, leaving: false });
  }

  for (const [id, m] of miniEls) {
    if (liveIds.has(id) || m.leaving) continue;
    m.leaving = true;
    const job = state.jobs.find((x) => x.id === id);
    const failed = job && (job.status === 'error' || job.status === 'cancelled');
    // A finished copy hops back into the main slime; a failed one goes flat.
    m.el.classList.add(failed ? 'flat' : 'merge');
    setTimeout(
      () => {
        m.el.remove();
        miniEls.delete(id);
        layoutMinis();
      },
      failed ? 1800 : 650
    );
  }
  layoutMinis();
}
export function bindPill(): void {
  $('wp-stop').addEventListener('click', (e) => {
    e.stopPropagation();
    for (const j of state.jobs.filter((x) => x.status === 'running')) api.cancelJob(j.id);
  });
}
