import test from 'node:test';
import assert from 'node:assert/strict';
import type { CompanionContext, GitFacts, Insight } from '../../src/renderer/types/companion.types';
import {
  classifyClipboard,
  pickInsight,
  recordShown,
  emptyMemory,
  normalizePrefs,
  candidates,
  DEFAULT_PREFS
} from '../../src/renderer/logic/companion';

const NOW = new Date('2026-03-10T14:00:00').getTime();
const base = (over: CompanionContext = {}): CompanionContext => ({
  now: NOW,
  hour: 14,
  random: () => 0,
  activeMin: 0,
  ...over
});
const git = (over: Partial<GitFacts> = {}): GitFacts => ({
  isRepo: true,
  branch: 'main',
  changed: 0,
  ahead: 0,
  behind: 0,
  lastCommitAgeMin: 10,
  ...over
});

test('[edge] classifyClipboard recognises stack traces and ignores prose', () => {
  assert.equal(
    classifyClipboard('TypeError: Cannot read properties of undefined (reading "x")\n    at foo (a.js:1:2)').kind,
    'error'
  );
  assert.equal(classifyClipboard('Traceback (most recent call last):\n  File "x.py", line 1').kind, 'error');
  assert.equal(classifyClipboard('npm ERR! code ELIFECYCLE and more text here').kind, 'error');
  assert.equal(classifyClipboard('just a normal sentence that someone copied from a web page').kind, null);
  assert.equal(classifyClipboard('short').kind, null);
  assert.equal(classifyClipboard(undefined).kind, null);
});

test('[edge] [llm:LLM02] classifyClipboard returns a stable hash and trims the snippet', () => {
  const text = `Error: boom\n${'x'.repeat(5000)}`;
  const a = classifyClipboard(text);
  assert.equal(a.kind, 'error');
  assert.ok(a.snippet);
  assert.ok(a.snippet.length <= 1500);
  assert.equal(a.hash, classifyClipboard(text).hash);
});

test('[happy] a failed job outranks everything and names the job', () => {
  const ctx = base({
    git: git({ changed: 9 }),
    activeMin: 100,
    lastJob: { id: 'j1', title: 'Fix login', failed: true, finishedAgoMin: 3 }
  });
  const pick = pickInsight(ctx, emptyMemory());
  assert.ok(pick);
  assert.equal(pick.id, 'job-failed');
  assert.match(pick.text, /Fix login/);
  assert.ok(pick.actions.some((a) => a.type === 'tab' && a.value === 'jobs'));
});

test('[edge] an old failed job is not mentioned', () => {
  const ids = candidates(base({ lastJob: { id: 'j1', title: 't', failed: true, finishedAgoMin: 90 } })).map(
    (c) => c.id
  );
  assert.ok(!ids.includes('job-failed'));
});

test('[happy] uncommitted changes and unpushed commits give git suggestions', () => {
  const ids = candidates(base({ git: git({ changed: 8, ahead: 4, behind: 2, lastCommitAgeMin: 300 }) })).map(
    (c) => c.id
  );
  for (const id of ['git-dirty', 'git-stale', 'git-ahead', 'git-behind']) assert.ok(ids.includes(id), id);
  assert.ok(!candidates(base({ git: { isRepo: false } })).some((c) => c.id.startsWith('git-')));
});

test('[edge] break reminder needs long continuous use; water reminder is daytime only', () => {
  assert.ok(candidates(base({ activeMin: 80 })).some((c) => c.id === 'break'));
  assert.ok(candidates(base({ activeMin: 50 })).some((c) => c.id === 'water'));
  assert.ok(!candidates(base({ activeMin: 50, hour: 22 })).some((c) => c.id === 'water'));
  assert.ok(candidates(base({ hour: 3 })).some((c) => c.id === 'late-night'));
});

test('[edge] quest-close only when exactly one step remains and some progress exists', () => {
  const q = (progress: number, target = 3) => ({
    daily: { quests: [{ id: 'ask3', title: 'Ask 3', target, progress, reward: 30, claimed: false }] },
    streak: 0,
    xp: 0,
    xpNeeded: 100
  });
  assert.ok(candidates(base({ progression: q(2) })).some((c) => c.id === 'quest-close'));
  assert.ok(!candidates(base({ progression: q(1) })).some((c) => c.id === 'quest-close'));
  assert.ok(!candidates(base({ progression: q(0, 1) })).some((c) => c.id === 'quest-close'));
});

test('[happy] streak warning appears in the evening when today is not yet counted', () => {
  const progression = { streak: 4, lastActiveDay: '2026-03-09', daily: { quests: [] }, xp: 0, xpNeeded: 100 };
  assert.ok(candidates(base({ hour: 21, progression })).some((c) => c.id === 'streak-risk'));
  assert.ok(
    !candidates(base({ hour: 21, progression: { ...progression, lastActiveDay: '2026-03-10' } })).some(
      (c) => c.id === 'streak-risk'
    )
  );
  assert.ok(!candidates(base({ hour: 10, progression })).some((c) => c.id === 'streak-risk'));
});

test('[happy] welcome back reports finished jobs', () => {
  const c = candidates(base({ awayMin: 45, finishedWhileAway: 2 })).find((x) => x.id === 'welcome-back');
  assert.ok(c);
  assert.match(c.text, /2/);
  assert.equal(c.actions[0]?.value, 'jobs');
});

test('[edge] [llm:LLM10] cooldowns, gaps and the hourly cap are respected', () => {
  const ctx = base({ git: git({ changed: 9 }) });
  const first = pickInsight(ctx, emptyMemory());
  assert.ok(first);
  assert.equal(first.id, 'git-dirty');
  let mem = recordShown(emptyMemory(), first, NOW);
  // too soon after the last message (normal gap is 12 min)
  assert.equal(pickInsight({ ...ctx, now: NOW + 5 * 60_000 }, mem), null);
  // after the gap, the same insight is still cooling down so something else (or nothing) is chosen
  const later = pickInsight({ ...ctx, now: NOW + 15 * 60_000 }, mem);
  assert.notEqual(later?.id, 'git-dirty');
  // after its cooldown it can return
  mem = { ...mem, lastAt: NOW };
  assert.equal(pickInsight({ ...ctx, now: NOW + 100 * 60_000 }, mem)?.id, 'git-dirty');
  // hourly cap
  const capped = { lastAt: 0, shown: {}, hours: [NOW - 1, NOW - 2, NOW - 3, NOW - 4] };
  assert.equal(pickInsight(ctx, capped), null);
});

test('[happy] busy, disabled and per-category switches silence Mochi', () => {
  const ctx = base({ git: git({ changed: 9 }) });
  assert.equal(pickInsight({ ...ctx, busy: true }, emptyMemory()), null);
  assert.equal(pickInsight(ctx, emptyMemory(), { enabled: false }), null);
  const noWork = pickInsight(ctx, emptyMemory(), { categories: { work: false } });
  assert.notEqual(noWork?.category, 'work');
});

test('[edge] quiet mode only speaks for important things', () => {
  assert.equal(pickInsight(base(), emptyMemory(), { level: 'quiet' }), null); // only a tip is available
  assert.equal(pickInsight(base({ activeMin: 90 }), emptyMemory(), { level: 'quiet' })?.id, 'break');
});

test('[happy] [llm:LLM02] [sec:A01] clipboard suggestions need the opt-in', () => {
  const ctx = base({ clipboard: { kind: 'error', snippet: 'TypeError: x', hash: 'abc' } });
  assert.notEqual(pickInsight(ctx, emptyMemory(), { clipboard: false })?.id, 'clip-error');
  const on = pickInsight(ctx, emptyMemory(), { clipboard: true });
  assert.ok(on);
  assert.equal(on.id, 'clip-error');
  assert.match(on.actions[0]?.value ?? '', /TypeError: x/);
  // the same copied text is not offered twice
  const mem = recordShown(emptyMemory(), on, NOW);
  assert.notEqual(pickInsight({ ...ctx, now: NOW + 60 * 60_000 }, mem, { clipboard: true })?.id, 'clip-error');
});

test('[happy] tips rotate with tipIndex', () => {
  const a = candidates(base({ tipIndex: 0 })).find((c) => c.category === 'tip')?.id;
  const b = candidates(base({ tipIndex: 1 })).find((c) => c.category === 'tip')?.id;
  assert.notEqual(a, b);
});

test('[error] normalizePrefs fills defaults and ignores junk', () => {
  assert.deepEqual(normalizePrefs(undefined), DEFAULT_PREFS);
  const p = normalizePrefs({ level: 'nope', enabled: false, categories: { tip: false, bogus: true } });
  assert.equal(p.level, 'normal');
  assert.equal(p.enabled, false);
  assert.equal(p.categories.tip, false);
  assert.equal(p.categories.work, true);
  assert.equal('bogus' in p.categories, false);
});

test('[happy] recordShown prunes old entries', () => {
  const old = { lastAt: 0, shown: { stale: NOW - 5 * 24 * 60 * 60_000, fresh: NOW - 1000 }, hours: [] };
  const m = recordShown(old, { key: 'x' } as Pick<Insight, 'key' | 'category'>, NOW);
  assert.ok(!('stale' in m.shown));
  assert.ok('fresh' in m.shown && 'x' in m.shown);
});

test('[happy] muted insights are never offered and tips advance tipIndex', async () => {
  const { muteInsight, previewInsight, unmuteAll } = await import('../../src/renderer/logic/companion.ts');
  const ctx = base({ git: git({ changed: 9 }) });
  const mem = muteInsight(emptyMemory(), 'git-dirty');
  assert.notEqual(pickInsight(ctx, mem)?.id, 'git-dirty');
  assert.equal(pickInsight(ctx, unmuteAll(mem))?.id, 'git-dirty');
  // preview ignores gaps and cooldowns but still respects the category switches
  const shown = recordShown(emptyMemory(), { key: 'git-dirty', category: 'work' }, NOW);
  assert.equal(previewInsight(ctx)?.id, 'git-dirty');
  assert.notEqual(previewInsight(ctx, { categories: { work: false } })?.category, 'work');
  assert.equal(shown.tipIndex, 0);
  assert.equal(recordShown(emptyMemory(), { key: 'tip-shot', category: 'tip' }, NOW).tipIndex, 1);
});

test('[perf] choosing what to say 5,000 times is fast', () => {
  const t0 = performance.now();
  for (let i = 0; i < 5000; i++) pickInsight(base({ git: git({ changed: 9 }), activeMin: i % 120 }), emptyMemory());
  assert.ok(performance.now() - t0 < 1500);
});
