/* Where a job in its own branch stands: review, checks, commit, push, pull request. The card shows the steps and makes
   the next one the main button. This only decides what to show; the gates themselves are checked in the main process. */

export type JobStepId = 'review' | 'checks' | 'commit' | 'push' | 'pr' | 'done';

export interface StepInput {
  /* Changed files that were not undone. */
  openFiles: number;
  /* How many checks the project requires before a commit. */
  requiredChecks: number;
  /* The commit gate is open (required checks passed on these files). */
  gateOk: boolean;
  committed: boolean;
  pushed: boolean;
  /* Whether origin exists: unknown until it has been asked. */
  hasRemote: boolean | null;
  /* The remote has a pull request page Mochi can open. */
  hasPullRequestPage: boolean;
  prOpened: boolean;
}

export function currentStep(i: StepInput): JobStepId {
  if (!i.committed) {
    if (i.openFiles === 0) return 'review';
    if (i.requiredChecks > 0 && !i.gateOk) return 'checks';
    return 'commit';
  }
  if (i.hasRemote === false) return 'done';
  if (!i.pushed) return 'push';
  if (i.hasPullRequestPage && !i.prOpened) return 'pr';
  return 'done';
}

export interface StepItem {
  id: Exclude<JobStepId, 'done'>;
  label: string;
  state: 'done' | 'current' | 'todo';
}

const LABELS: Record<Exclude<JobStepId, 'done'>, string> = {
  review: 'Review',
  checks: 'Checks',
  commit: 'Commit',
  push: 'Push',
  pr: 'PR'
};

/* The steps to draw. Checks only appear when the project requires them; Push and PR only when there is somewhere to push. */
export function stepList(i: StepInput): StepItem[] {
  const now = currentStep(i);
  const ids: Array<Exclude<JobStepId, 'done'>> = ['review'];
  if (i.requiredChecks > 0) ids.push('checks');
  ids.push('commit');
  if (i.hasRemote !== false) ids.push('push');
  if (i.hasPullRequestPage) ids.push('pr');
  const order: JobStepId[] = ['review', 'checks', 'commit', 'push', 'pr', 'done'];
  const at = order.indexOf(now);
  return ids.map((id) => {
    const idx = order.indexOf(id);
    return { id, label: LABELS[id], state: now === 'done' || idx < at ? 'done' : idx === at ? 'current' : 'todo' };
  });
}

/* A long branch name keeps its start (what it is) and its end (what makes it unique). */
export function shortBranch(name: string, max = 34): string {
  if (name.length <= max) return name;
  const tail = 9;
  const head = Math.max(8, max - tail - 1);
  return `${name.slice(0, head)}…${name.slice(-tail)}`;
}
