import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPomodoro,
  formatClock,
  pausePomodoro,
  progressRatio,
  resetPomodoro,
  startPomodoro,
  switchPhase,
  tickPomodoro
} from '../../src/renderer/logic/pomodoro';

test('[happy] pomodoro ticks down, completes focus, and transitions to short break then back to focus', () => {
  let state = startPomodoro(createPomodoro('focus', 25));
  assert.equal(formatClock(state.remainingSec), '25:00');

  const mid = tickPomodoro(state, 60);
  assert.equal(mid.completedPhase, null);
  assert.equal(formatClock(mid.state.remainingSec), '24:00');
  assert.ok(progressRatio(mid.state) > 0);

  const done = tickPomodoro(mid.state, 24 * 60);
  assert.equal(done.completedPhase, 'focus');
  assert.equal(done.completedMinutes, 25);
  assert.equal(done.state.phase, 'short_break');
  assert.equal(done.state.running, false);
  assert.equal(done.state.completedFocusCount, 1);

  state = startPomodoro(done.state);
  const breakDone = tickPomodoro(state, 5 * 60);
  assert.equal(breakDone.completedPhase, 'short_break');
  assert.equal(breakDone.state.phase, 'focus');
});

test('[edge] every 4th completed focus session transitions to a 15m long break', () => {
  let state = createPomodoro('focus', 25);
  state.completedFocusCount = 3;
  state = startPomodoro(state);
  const done = tickPomodoro(state, 25 * 60);
  assert.equal(done.completedPhase, 'focus');
  assert.equal(done.state.phase, 'long_break');
  assert.equal(done.state.durationSec, 15 * 60);

  const paused = pausePomodoro(startPomodoro(done.state));
  assert.equal(paused.running, false);
  const reset = resetPomodoro(switchPhase(paused, 'focus', 10));
  assert.equal(reset.remainingSec, 600);
});

test('[error] invalid durations and non-positive tick steps are handled safely', () => {
  const fallback = createPomodoro('focus', -5);
  assert.equal(fallback.durationSec, 25 * 60);

  const running = startPomodoro(fallback);
  const zeroTick = tickPomodoro(running, 0);
  assert.equal(zeroTick.state.remainingSec, running.remainingSec);

  const nanTick = tickPomodoro(running, Number.NaN);
  assert.equal(nanTick.state.remainingSec, running.remainingSec);
  assert.equal(formatClock(-10), '00:00');
});

test('[perf] ticking 10,000 steps takes negligible time', () => {
  let state = startPomodoro(createPomodoro('focus', 25));
  const t0 = performance.now();
  for (let i = 0; i < 10_000; i += 1) {
    const res = tickPomodoro(state, 1);
    state = res.completedPhase ? startPomodoro(res.state) : res.state;
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 100, `10,000 ticks took ${elapsed.toFixed(1)}ms`);
});
