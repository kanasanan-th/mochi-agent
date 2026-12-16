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

async function openChat(m: Launched): Promise<void> {
  await m.page.click('#slime-zone');
  await m.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
}

test('[happy] clicking the slime opens the chat and a message gets the CLI reply back', async () => {
  const { page } = mochi;
  await openChat(mochi);
  await page.fill('#chat-input', 'hello there');
  await page.press('#chat-input', 'Enter');
  await page.waitForFunction(
    () => document.getElementById('chat-messages')?.innerText.includes('fake claude says hello'),
    null,
    {
      timeout: 30_000
    }
  );
  const text = await page.innerText('#chat-messages');
  assert.match(text, /hello there/);
  assert.deepEqual(mochi.errors, []);
});

test('[happy] the finished task is saved in the database and counted for progression', async () => {
  const { page } = mochi;
  const snap = await page.evaluate(async () => {
    const sessions = await window.slimeAPI.listSessions();
    const jobs = await window.slimeAPI.listJobs();
    return { counts: sessions.map((s) => s.message_count), jobs: jobs.map((j) => `${j.provider}:${j.status}`) };
  });
  assert.ok(
    snap.counts.some((n) => n >= 2),
    `a session should hold the user and assistant messages, got ${snap.counts}`
  );
  assert.ok(snap.jobs.includes('claude:done'), `the job should have run on the fake claude, got ${snap.jobs}`);
});

test('[happy] [sec:LLM05] a Playbook ask block in a reply becomes a widget and the answer is sent back', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', 'ask-test please');
  await page.press('#chat-input', 'Enter');
  await page.waitForSelector('.mochi-widget.mw-ask', { timeout: 30_000 });
  assert.equal(
    await page.locator('#chat-messages >> text=```mochi-ask').count(),
    0,
    'raw block text must not be shown'
  );
  await page.locator('.mw-ask input[type=radio]').first().check();
  await page.click('.mw-ask >> text=ส่งคำตอบ');
  await page.waitForFunction(
    () =>
      document.querySelector('.mw-ask')?.classList.contains('locked') ||
      document.querySelector('.mw-ask input[disabled]') !== null,
    null,
    {
      timeout: 10_000
    }
  );
  assert.deepEqual(mochi.errors, []);
});
