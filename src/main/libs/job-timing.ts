/* Where the time of one agent job goes, so a slow reply can be traced to a step instead of guessed at. Each step
   is stamped once (the first time it happens); the job writes one summary line when it ends. */

export type TimingKey =
  'start' | 'snapshotBefore' | 'promptReady' | 'spawn' | 'firstOutput' | 'close' | 'cliDone' | 'changes' | 'end';

export type JobTimings = Partial<Record<TimingKey, number>>;

const timings = new Map<number, JobTimings>();
const MAX_JOBS = 50;

export function markTiming(jobId: number, key: TimingKey, now: number = Date.now()): void {
  let t = timings.get(jobId);
  if (!t) {
    if (timings.size >= MAX_JOBS) {
      const oldest = timings.keys().next().value;
      if (oldest !== undefined) timings.delete(oldest);
    }
    t = {};
    timings.set(jobId, t);
  }
  if (t[key] === undefined) t[key] = now;
}

/* Returns the stamps of a job and forgets them. */
export function takeTimings(jobId: number): JobTimings {
  const t = timings.get(jobId) ?? {};
  timings.delete(jobId);
  return t;
}

const fmt = (ms: number): string => (ms < 1000 ? `${Math.max(0, Math.round(ms))}ms` : `${(ms / 1000).toFixed(1)}s`);

/* "timing · snapshot 0.7s · ... · total 18.1s": only the steps that were stamped. The first-output wait is mostly the
   CLI starting up (loading its config, tools and login), which Mochi cannot see inside. */
export function formatTimings(t: JobTimings): string {
  if (t.start === undefined) return '';
  const parts: string[] = [];
  const span = (label: string, from: number | undefined, to: number | undefined): void => {
    if (from !== undefined && to !== undefined && to >= from) parts.push(`${label} ${fmt(to - from)}`);
  };
  span('snapshot before', t.start, t.snapshotBefore);
  span('prepare prompt', t.snapshotBefore ?? t.start, t.promptReady);
  span('find and start CLI', t.promptReady, t.spawn);
  span('CLI startup (to first output)', t.spawn, t.firstOutput);
  span('CLI run', t.firstOutput, t.close);
  span('snapshot after', t.cliDone, t.changes);
  span('total', t.start, t.end);
  return parts.length ? `timing · ${parts.join(' · ')}` : '';
}
