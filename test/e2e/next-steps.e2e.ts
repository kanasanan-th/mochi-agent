import test from 'node:test';
import assert from 'node:assert/strict';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;
test.before(async () => {
  mochi = await launchMochi();
  await mochi.page.click('#slime-zone');
  await mochi.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
});
test.after(async () => {
  await mochi?.close();
});

test('[happy] a next-step button sends its label and the old buttons go away', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', 'next-test please');
  await page.press('#chat-input', 'Enter');
  const button = page.locator('.mw-next button', { hasText: 'Write the unit tests' });
  await button.waitFor({ timeout: 30_000 });
  await page.waitForSelector('#btn-send:not([disabled])', { timeout: 30_000 });
  await button.click();
  await page.locator('.bubble.user', { hasText: 'Write the unit tests' }).waitFor({ timeout: 10_000 });
  assert.equal(await button.isVisible(), false);
  assert.deepEqual(mochi.errors, []);
});
