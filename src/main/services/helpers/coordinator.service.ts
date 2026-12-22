/* Runs a group of read-only helpers: find the paths, ask the user, run, check, retry once, report.
   Everything that touches a CLI, git or the window is passed in, so the flow can be tested on its own. */
import crypto from 'crypto';
import type { HelperAction, HelperAnswer, HelperBrief, HelperRunView, HelperView } from '../../../shared/types/helpers';
import { parseHelperResult } from '../../validation/helpers.validation';
import { errorMessage } from '../../libs/process';
import { extractJsonObjects } from '../chat/reply-parser.service';
import { checkResult, helperPrompt, locate, suggestPaths } from './brief.service';

export const HELPER_TIMES = {
  permissionMs: 120_000,
  questionMs: 300_000,
  workMs: 600_000,
  pollMs: 250
};

export interface HelperRunInput {
  sessionId: number | string | null;
  root: string;
  /* The folder the job may work in (the project, or the chosen sub-folder). */
  cwd: string;
  request: string;
  reason: string;
  briefs: HelperBrief[];
  provider: string;
  model: string;
}

export interface HelperRunDeps {
  publish(view: HelperRunView): void;
  /* Runs one helper once. `onStep` reports its latest tool call. */
  runOne(
    index: number,
    brief: HelperBrief,
    prompt: string,
    timeoutMs: number,
    onStep: (text: string) => void
  ): Promise<{ text: string; tokens: number }>;
  cancelOne(index: number): void;
  isCancelled(): boolean;
  /* Files that changed since the helpers started; empty when that cannot be told. */
  trackChanges(): Promise<() => Promise<string[]>>;
  times?: Partial<typeof HELPER_TIMES>;
}

export type HelperOutcome =
  | { kind: 'done'; helpers: HelperView[]; ms: number; changed: string[] }
  | { kind: 'none'; why: string; changed: string[] };

const handlers = new Map<string, (answer: HelperAnswer) => boolean>();

/* The user's answer from the card. False when nothing is waiting for it. */
export const answerHelperRun = (answer: HelperAnswer): boolean => handlers.get(answer.id)?.(answer) ?? false;

const newView = (brief: HelperBrief): HelperView => ({
  brief,
  status: 'waiting',
  last: '',
  attempts: 0,
  summary: '',
  findings: [],
  notChecked: [],
  problems: [],
  tokens: 0
});

/* The last JSON object in the text that has the agreed form (a CLI may print other text around it). */
function readResult(text: string) {
  for (const slice of extractJsonObjects(text).reverse()) {
    try {
      const result = parseHelperResult(JSON.parse(slice));
      if (result) return result;
    } catch {}
  }
  return null;
}

export async function runHelpers(input: HelperRunInput, deps: HelperRunDeps): Promise<HelperOutcome> {
  const times = { ...HELPER_TIMES, ...deps.times };
  const view: HelperRunView = {
    id: `hr_${crypto.randomBytes(6).toString('hex')}`,
    sessionId: input.sessionId,
    phase: 'permission',
    reason: input.reason,
    provider: input.provider,
    model: input.model,
    minutes: Math.round(times.workMs / 60_000),
    startedAt: Date.now(),
    deadline: null,
    helpers: input.briefs.map((b) => newView({ ...b, scope: [...b.scope] })),
    missing: null,
    question: null,
    changed: []
  };
  const publish = (): void => deps.publish(structuredClone(view));

  let stopped = false;
  let pending: { accepts: HelperAction[]; resolve: (a: HelperAnswer | null) => void } | null = null;
  const stoppedOnes = new Set<number>();
  const questionWaiters = new Map<number, () => void>();

  const stopOne = (i: number): void => {
    const h = view.helpers[i];
    if (!h || !['running', 'question', 'waiting'].includes(h.status)) return;
    stoppedOnes.add(i);
    deps.cancelOne(i);
    questionWaiters.get(i)?.();
  };
  const stopAll = (): void => {
    if (stopped) return;
    stopped = true;
    pending?.resolve(null);
    view.helpers.forEach((_, i) => stopOne(i));
  };
  /* Waits for one of the given answers; no answer in time counts as null. */
  const wait = (accepts: HelperAction[], ms: number): Promise<HelperAnswer | null> => {
    if (stopped) return Promise.resolve(null);
    view.deadline = Date.now() + ms;
    publish();
    return new Promise((resolve) => {
      const done = (a: HelperAnswer | null): void => {
        clearTimeout(timer);
        pending = null;
        view.deadline = null;
        resolve(a);
      };
      const timer = setTimeout(() => done(null), ms);
      pending = { accepts, resolve: done };
    });
  };

  handlers.set(view.id, (a) => {
    if (a.action === 'stop' && !pending?.accepts.includes('stop')) {
      stopAll();
      return true;
    }
    if (a.action === 'stopOne') {
      if (view.phase !== 'running' || a.helper === undefined) return false;
      stopOne(a.helper);
      return true;
    }
    if (!pending?.accepts.includes(a.action)) return false;
    pending.resolve(a);
    return true;
  });
  const poll = setInterval(() => {
    if (deps.isCancelled()) stopAll();
  }, times.pollMs);

  /* One question at a time on the card; the other helpers keep working. */
  let questionTurn: Promise<unknown> = Promise.resolve();
  const askUser = (i: number, q: { text: string; options: string[] }): Promise<string> => {
    const turn = questionTurn.then(async () => {
      if (stopped || stoppedOnes.has(i)) return '';
      view.question = { helper: i, ...q };
      view.helpers[i].status = 'question';
      const answer = wait(['reply'], times.questionMs);
      questionWaiters.set(i, () => pending?.resolve(null));
      const got = await answer;
      questionWaiters.delete(i);
      view.question = null;
      publish();
      return got?.value ?? '';
    });
    questionTurn = turn;
    return turn;
  };

  const work = async (i: number): Promise<void> => {
    const h = view.helpers[i];
    const extra: { problems?: string[]; question?: string; answer?: string } = {};
    let left = times.workMs;
    let asked = false;
    for (;;) {
      if (stopped || stoppedOnes.has(i)) break;
      h.status = 'running';
      h.attempts++;
      publish();
      const began = Date.now();
      let text = '';
      try {
        const ran = await deps.runOne(
          i,
          h.brief,
          helperPrompt(input.root, h.brief, input.request, extra),
          left,
          (s) => {
            h.last = s;
            publish();
          }
        );
        text = ran.text;
        h.tokens += ran.tokens;
        h.problems = [];
      } catch (err) {
        h.problems = [errorMessage(err).slice(0, 200)];
      }
      left -= Date.now() - began;
      if (stopped || stoppedOnes.has(i)) break;
      if (!h.problems.length) {
        const result = readResult(text);
        if (result?.question && !asked) {
          asked = true;
          h.attempts--; /* a question is not a failed try */
          extra.question = result.question.text;
          extra.answer = await askUser(i, result.question);
          if (extra.answer) continue;
          if (stopped || stoppedOnes.has(i)) break;
          h.problems = ['ไม่ได้รับคำตอบของคำถาม'];
          h.status = 'failed';
          return publish();
        }
        h.problems = checkResult(input.root, h.brief, result);
        if (result && !h.problems.length) {
          h.summary = result.summary;
          h.findings = result.findings;
          h.notChecked = result.notChecked ?? [];
          h.status = 'passed';
          return publish();
        }
      }
      if (h.attempts >= 2 || left < 5_000) {
        h.status = 'failed';
        return publish();
      }
      extra.problems = h.problems;
    }
    h.status = 'stopped';
    h.problems = [];
    publish();
  };

  try {
    for (const [i, h] of view.helpers.entries()) {
      for (const [k, rel] of h.brief.scope.entries()) {
        if (locate(input.root, input.cwd, rel)) continue;
        const options = suggestPaths(input.root, input.cwd, rel);
        if (!options.length) return { kind: 'none', why: `ไม่พบ ${rel} ในโปรเจกต์`, changed: [] };
        view.phase = 'missing';
        view.missing = { helper: i, path: rel, options };
        const a = await wait(['path', 'deny'], times.permissionMs);
        view.missing = null;
        if (a?.action !== 'path' || !a.value || !options.includes(a.value))
          return { kind: 'none', why: 'ไม่ได้เลือกโฟลเดอร์ที่จะให้ดู', changed: [] };
        h.brief.scope[k] = a.value;
      }
    }

    view.phase = 'permission';
    const permission = await wait(['allow', 'deny'], times.permissionMs);
    const picked = permission?.action === 'allow' ? (permission.picked ?? []) : [];
    const chosen = view.helpers.filter((_, i) => picked.includes(i));
    if (stopped || !chosen.length)
      return { kind: 'none', why: permission ? 'คุณเลือกไม่แบ่งงาน' : 'ไม่ได้รับอนุญาต', changed: [] };
    view.helpers = chosen;

    view.phase = 'running';
    view.startedAt = Date.now();
    publish();
    const changedFiles = await deps.trackChanges();
    await Promise.all(view.helpers.map((_, i) => work(i)));
    const ms = Date.now() - view.startedAt;
    view.changed = await changedFiles();
    if (stopped) return { kind: 'none', why: 'คุณหยุดผู้ช่วย', changed: view.changed };
    if (view.changed.length) {
      view.phase = 'changed';
      const a = await wait(['continue', 'stop'], times.questionMs);
      if (a?.action !== 'continue')
        return { kind: 'none', why: 'มีไฟล์เปลี่ยนระหว่างที่ผู้ช่วยทำงาน จึงไม่ใช้ผล', changed: view.changed };
    }
    return { kind: 'done', helpers: view.helpers, ms, changed: [] };
  } finally {
    clearInterval(poll);
    handlers.delete(view.id);
    view.phase = 'closed';
    publish();
  }
}
