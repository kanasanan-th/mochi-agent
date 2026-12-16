// Runs Mochi's idle companion: gathers what is going on, asks the rules in
// companion.mjs what (if anything) to say, and tells the UI. Everything the
// outside world provides arrives through `deps`, so it can be tested.
import {
  classifyClipboard,
  emptyMemory,
  muteInsight,
  normalizePrefs,
  pickInsight,
  previewInsight,
  recordShown,
  unmuteAll
} from './companion.mjs';

const MIN = 60_000;

export function createCompanion(deps) {
  // deps: { getState(), snapshot(), show(insight), save({ prefs, memory }), now() }
  const now = deps.now || (() => Date.now());
  let prefs = normalizePrefs(deps.prefs);
  let memory = { ...emptyMemory(), ...(deps.memory || {}) };
  const t0 = now();
  let lastActive = t0;
  let sessionStart = t0;
  let pendingAway = null; // { min, since } for one tick after the user comes back
  let snap = { at: 0, git: { isRepo: false }, clipboardText: '' };
  let timer = null;

  const persist = () => deps.save?.({ prefs, memory });

  // Time bookkeeping: when did the user last do something, and for how long have they been at it.
  function trackActivity(stillSec, t) {
    if (stillSec >= 90) return;
    const gap = t - lastActive;
    if (gap >= 10 * MIN) sessionStart = t;
    if (gap >= 30 * MIN) pendingAway = { min: gap / MIN, since: lastActive };
    lastActive = t;
  }

  function jobFacts(jobs, t) {
    const finished = (jobs || []).filter((j) => j.status !== 'running' && j.endedAt);
    finished.sort((a, b) => b.endedAt - a.endedAt);
    const last = finished[0];
    return {
      lastJob: last
        ? {
            id: last.id,
            title: last.title,
            failed: last.status === 'error',
            finishedAgoMin: Math.max(0, (t - last.endedAt) / MIN)
          }
        : null,
      finishedWhileAway: pendingAway
        ? finished.filter((j) => j.status === 'done' && j.endedAt > pendingAway.since).length
        : 0
    };
  }

  async function gather(st, t, force) {
    // Git and clipboard are looked at at most every couple of minutes.
    if (force || t - snap.at > 2 * MIN) {
      try {
        const s = await deps.snapshot?.();
        snap = {
          at: t,
          git: s?.git || { isRepo: false },
          clipboardText: prefs.clipboard ? s?.clipboardText || '' : ''
        };
      } catch {
        snap = { ...snap, at: t };
      }
    }
    const clip = prefs.clipboard ? classifyClipboard(snap.clipboardText) : { kind: null };
    const jf = jobFacts(st.jobs, t);
    return {
      now: t,
      hour: new Date(t).getHours(),
      busy: Boolean(st.busy),
      activeMin: (t - sessionStart) / MIN,
      awayMin: pendingAway ? pendingAway.min : 0,
      finishedWhileAway: jf.finishedWhileAway,
      lastJob: jf.lastJob,
      git: snap.git,
      progression: st.progression,
      clipboard: clip.kind ? clip : null,
      tipIndex: memory.tipIndex || 0
    };
  }

  // One look around. Resolves to the insight shown, or null.
  async function tick({ force = false } = {}) {
    const t = now();
    const st = deps.getState();
    trackActivity(st.cursorStillSec ?? 0, t);
    if (!prefs.enabled && !force) return null;
    const ctx = await gather(st, t, force);
    pendingAway = null;
    const pick = pickInsight(ctx, memory, prefs);
    if (!pick) return null;
    memory = recordShown(memory, pick, t);
    persist();
    deps.show(pick);
    return pick;
  }

  return {
    get prefs() {
      return prefs;
    },
    get memory() {
      return memory;
    },
    tick,
    start(everyMs = 45_000, firstMs = 25_000) {
      this.stop();
      const run = () => tick().catch(() => {});
      timer = setTimeout(function loop() {
        run();
        timer = setTimeout(loop, everyMs);
      }, firstMs);
    },
    stop() {
      clearTimeout(timer);
      timer = null;
    },
    setPrefs(patch) {
      prefs = normalizePrefs({ ...prefs, ...patch, categories: { ...prefs.categories, ...(patch?.categories || {}) } });
      persist();
      return prefs;
    },
    mute(id) {
      memory = muteInsight(memory, id);
      persist();
    },
    unmuteAll() {
      memory = unmuteAll(memory);
      persist();
    },
    // Shows the best message right now, ignoring cooldowns (for a "try it" button).
    async preview() {
      const t = now();
      const st = deps.getState();
      const ctx = await gather({ ...st, busy: false }, t, true);
      const pick = previewInsight(ctx, prefs);
      if (pick) deps.show(pick);
      return pick;
    }
  };
}
