import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  CompanionMemory,
  CompanionPrefs,
  CompanionSnapshot,
  CompanionState,
  Insight
} from '../../src/renderer/types/companion.types';
import { createCompanion } from '../../src/renderer/logic/companion-runtime';

const T0 = new Date('2026-03-10T14:00:00').getTime();
const MIN = 60_000;

interface MakeOptions {
  state?: CompanionState;
  snapshot?: CompanionSnapshot;
  prefs?: unknown;
  memory?: Partial<CompanionMemory>;
}

function make({ state = {}, snapshot = {}, prefs, memory }: MakeOptions = {}) {
  let clock = T0;
  const shown: Insight[] = [];
  const saved: { prefs: CompanionPrefs; memory: CompanionMemory }[] = [];
  const deps = {
    now: () => clock,
    getState: () => ({ busy: false, cursorStillSec: 0, jobs: [], progression: undefined, ...state }),
    snapshot: async () => ({ git: { isRepo: false }, clipboardText: '', ...snapshot }),
    show: (i: Insight) => shown.push(i),
    save: (v: { prefs: CompanionPrefs; memory: CompanionMemory }) => saved.push(v),
    prefs,
    memory
  };
  const c = createCompanion(deps);
  return {
    c,
    shown,
    saved,
    advance: (m: number) => {
      clock += m * MIN;
    },
    state
  };
}

test('[happy] says nothing when there is nothing worth saying', async () => {
  const { c, shown } = make({ prefs: { level: 'quiet' } });
  assert.equal(await c.tick(), null);
  assert.equal(shown.length, 0);
});

test('[happy] suggests committing when the repo is dirty, then respects the gap', async () => {
  const { c, shown, saved, advance } = make({
    snapshot: { git: { isRepo: true, branch: 'main', changed: 9, ahead: 0, behind: 0, lastCommitAgeMin: 5 } }
  });
  const first = await c.tick();
  assert.ok(first);
  assert.equal(first.id, 'git-dirty');
  assert.equal(shown.length, 1);
  assert.equal(saved.length, 1);
  assert.ok(saved[0].memory.shown['git-dirty']);
  advance(3);
  assert.equal(await c.tick(), null); // too soon
});

test('[happy] stays quiet while the user is busy', async () => {
  const { c, shown } = make({
    state: { busy: true },
    snapshot: { git: { isRepo: true, branch: 'm', changed: 20, ahead: 0, behind: 0, lastCommitAgeMin: 5 } }
  });
  assert.equal(await c.tick(), null);
  assert.equal(shown.length, 0);
});

test('[happy] reports a failed job and names it', async () => {
  const jobs = [{ id: 'a', title: 'Refactor API', status: 'error', endedAt: T0 - 2 * MIN }];
  const { c } = make({ state: { jobs } });
  const pick = await c.tick();
  assert.ok(pick);
  assert.equal(pick.id, 'job-failed');
  assert.match(pick.text, /Refactor API/);
});

test('[happy] welcome back after a long absence counts finished jobs', async () => {
  const jobs = [
    { id: 'a', title: 'x', status: 'done', endedAt: T0 + 20 * MIN },
    { id: 'b', title: 'y', status: 'done', endedAt: T0 + 25 * MIN }
  ];
  const ctl = make({ state: { jobs, cursorStillSec: 0 } });
  await ctl.c.tick(); // marks the user active at T0
  ctl.advance(45);
  const pick = await ctl.c.tick();
  assert.ok(pick);
  assert.equal(pick.id, 'welcome-back');
  assert.match(pick.text, /2/);
});

test('[happy] long continuous activity leads to a break reminder; stillness resets it', async () => {
  const ctl = make({ prefs: { level: 'chatty' } });
  for (let i = 0; i < 20; i++) {
    ctl.advance(5);
    await ctl.c.tick();
  }
  assert.ok(
    ctl.shown.some((s) => s.id === 'break'),
    'break reminder after ~100 minutes of activity'
  );
});

test('[happy] [llm:LLM02] clipboard text is ignored unless the user opted in', async () => {
  const text = 'TypeError: x is not a function\n    at run (a.js:1:2)';
  const off = make({ snapshot: { clipboardText: text } });
  assert.notEqual((await off.c.tick())?.id, 'clip-error');
  const on = make({ snapshot: { clipboardText: text }, prefs: { clipboard: true } });
  assert.equal((await on.c.tick())?.id, 'clip-error');
});

test('[happy] mute and setPrefs change behaviour and are persisted', async () => {
  const ctl = make({
    snapshot: { git: { isRepo: true, branch: 'main', changed: 9, ahead: 0, behind: 0, lastCommitAgeMin: 5 } }
  });
  ctl.c.mute('git-dirty');
  assert.notEqual((await ctl.c.tick())?.id, 'git-dirty');
  ctl.c.setPrefs({ enabled: false });
  assert.equal(await ctl.c.tick(), null);
  assert.equal(ctl.saved.at(-1)?.prefs.enabled, false);
});

test('[happy] preview shows the best message regardless of cooldowns', async () => {
  const ctl = make({
    snapshot: { git: { isRepo: true, branch: 'main', changed: 9, ahead: 0, behind: 0, lastCommitAgeMin: 5 } }
  });
  await ctl.c.tick();
  const again = await ctl.c.preview();
  assert.ok(again);
  assert.equal(again.id, 'git-dirty');
  assert.equal(ctl.shown.length, 2);
});

test('[error] [sec:A10] a failing snapshot does not break the tick', async () => {
  const c = createCompanion({
    now: () => T0,
    getState: () => ({ jobs: [] }),
    snapshot: async () => {
      throw new Error('nope');
    },
    show() {},
    save() {}
  });
  assert.equal(await c.tick(), null);
});
