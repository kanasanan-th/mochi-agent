import test from 'node:test';
import assert from 'node:assert/strict';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;
test.before(async () => {
  mochi = await launchMochi();
});
test.after(async () => {
  await mochi?.close();
});

test('[happy] the real app boots, draws the slime and loads its state without page errors', async () => {
  const { page } = mochi;
  await page.waitForTimeout(1500);
  assert.deepEqual(mochi.errors, []);
  const state = await page.evaluate(async () => {
    const s = await window.slimeAPI.getInitialState();
    return { providers: s.providers.map((p) => `${p.id}:${p.available}`), level: s.progression.level };
  });
  assert.ok(state.providers.includes('claude:true'), `fake claude should be detected, got ${state.providers}`);
  assert.ok(state.providers.includes('demo:true'));
  assert.equal(state.level, 1);
});
