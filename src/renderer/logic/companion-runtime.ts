/* Runs Mochi's idle companion: gathers what is going on, asks the rules in
   companion.mjs what (if anything) to say, and tells the UI. Everything the
   outside world provides arrives through `deps`, so it can be tested. */
import {
  classifyClipboard,
  emptyMemory,
  muteInsight,
  normalizePrefs,
  pickInsight,
  previewInsight,
  recordShown,
  unmuteAll
} from './companion';
import type {
  Companion,
  CompanionContext,
  CompanionDeps,
  CompanionJob,
  CompanionMemory,
  CompanionPrefs,
  CompanionPrefsPatch,
  CompanionSnapshot,
  CompanionState,
  Insight,
  JobFact
} from '../types/companion.types';

const MIN = 60_000;

export function createCompanion(deps: CompanionDeps): Companion {
  // deps: { getState(), snapshot(), show(insight), save({ prefs, memory }), now() }
  const now = deps.now || (() => Date.now());
  let prefs: CompanionPrefs = normalizePrefs(deps.prefs);
  let memory: CompanionMemory = { ...emptyMemory(), ...(deps.memory || {}) };
  const t0 = now();
  let lastActive = t0;
  let sessionStart = t0;
  let pendingAway: { min: number; since: number } | null = null; // for one tick after the user comes back
  let snap: Required<CompanionSnapshot> & { at: number } = {
    at: 0,
    git: { isRepo: false },
    clipboardText: '',
    inMeeting: false
  };
  let timer: ReturnType<typeof setTimeout> | null = null;

  const persist = () => deps.save?.({ prefs, memory });

  // Time bookkeeping: when did the user last do something, and for how long have they been at it.
  function trackActivity(stillSec: number, t: number) {
    if (stillSec >= 90) return;
    const gap = t - lastActive;
    if (gap >= 10 * MIN) sessionStart = t;
    if (gap >= 30 * MIN) pendingAway = { min: gap / MIN, since: lastActive };
    lastActive = t;
  }

  function jobFacts(
    jobs: CompanionJob[] | undefined,
    t: number
  ): { lastJob: JobFact | null; finishedWhileAway: number } {
    const finished = (jobs || []).filter(
      (j): j is CompanionJob & { endedAt: number } => j.status !== 'running' && !!j.endedAt
    );
    finished.sort((a, b) => b.endedAt - a.endedAt);
    const last = finished[0];
    const away = pendingAway;
    return {
      lastJob: last
        ? {
            id: last.id,
            title: last.title,
            failed: last.status === 'error',
            finishedAgoMin: Math.max(0, (t - last.endedAt) / MIN)
          }
        : null,
      finishedWhileAway: away ? finished.filter((j) => j.status === 'done' && j.endedAt > away.since).length : 0
    };
  }

  async function gather(st: CompanionState, t: number, force: boolean): Promise<CompanionContext> {
    // Git and clipboard are looked at at most every couple of minutes.
    if (force || t - snap.at > 2 * MIN) {
      try {
        const s = await deps.snapshot?.();
        snap = {
          at: t,
          git: s?.git || { isRepo: false },
          clipboardText: prefs.clipboard ? s?.clipboardText || '' : '',
          inMeeting: prefs.meetingWatch ? Boolean(s?.inMeeting) : false
        };
      } catch {
        snap = { ...snap, at: t };
      }
    }
    const clip = prefs.clipboard ? classifyClipboard(snap.clipboardText) : { kind: null as null };
    const jf = jobFacts(st.jobs, t);
    return {
      now: t,
      hour: new Date(t).getHours(),
      busy: Boolean(st.busy || (prefs.meetingWatch && snap.inMeeting)),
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
  async function tick({ force = false }: { force?: boolean } = {}): Promise<Insight | null> {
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
    start(everyMs = 45_000, firstMs = 25_000): void {
      this.stop();
      const run = () => tick().catch(() => {});
      timer = setTimeout(function loop(): void {
        run();
        timer = setTimeout(loop, everyMs);
      }, firstMs);
    },
    stop(): void {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    setPrefs(patch?: CompanionPrefsPatch): CompanionPrefs {
      prefs = normalizePrefs({ ...prefs, ...patch, categories: { ...prefs.categories, ...(patch?.categories || {}) } });
      persist();
      return prefs;
    },
    mute(id: string): void {
      memory = muteInsight(memory, id);
      persist();
    },
    unmuteAll(): void {
      memory = unmuteAll(memory);
      persist();
    },
    // Shows the best message right now, ignoring cooldowns (for a "try it" button).
    async preview(): Promise<Insight | null> {
      const t = now();
      const st = deps.getState();
      const ctx = await gather({ ...st, busy: false }, t, true);
      const pick = previewInsight(ctx, prefs);
      if (pick) deps.show(pick);
      return pick;
    }
  };
}
