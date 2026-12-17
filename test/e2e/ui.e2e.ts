import test from 'node:test';
import assert from 'node:assert/strict';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;

/* A new message is ignored while the previous reply is still being typed out, so wait for the app to be idle. */
async function idle(): Promise<void> {
  await mochi.page.waitForFunction(
    async () => !(await window.slimeAPI.listJobs()).some((j) => j.status === 'running'),
    null,
    {
      timeout: 30_000
    }
  );
  await mochi.page.waitForTimeout(2500);
}
test.before(async () => {
  mochi = await launchMochi();
  await mochi.page.click('#slime-zone');
  await mochi.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
});
test.after(async () => {
  await mochi?.close();
});

test('[happy] code blocks wrap long lines instead of scrolling sideways', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', 'code-test');
  await page.press('#chat-input', 'Enter');
  await page.waitForFunction(() => document.querySelectorAll('.md pre').length >= 2, null, { timeout: 30_000 });
  await page.waitForTimeout(500);
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.md pre')].map((p) => ({
      scroll: p.scrollWidth,
      client: p.clientWidth,
      overflowX: getComputedStyle(p).overflowX,
      code: p.querySelector('code')?.scrollWidth ?? 0,
      codeClient: p.querySelector('code')?.clientWidth ?? 0
    }))
  );
  assert.ok(sizes.length >= 2, 'both code blocks are shown');
  for (const s of sizes) {
    assert.ok(s.scroll <= s.client + 1, `block scrolls sideways: ${JSON.stringify(s)}`);
    assert.notEqual(s.overflowX, 'scroll');
    assert.ok(s.code <= s.codeClient + 1, `code is wider than its box: ${JSON.stringify(s)}`);
  }
  const bubbles = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#chat-messages .bubble')].map((b) => b.scrollWidth - b.clientWidth)
  );
  assert.ok(
    bubbles.every((d) => d <= 1),
    `a message bubble overflows sideways: ${bubbles}`
  );
});

test('[happy] single-choice questions allow exactly one radio, multi-choice allows several, and "other" excludes the radio', async () => {
  const { page } = mochi;
  await idle();
  await page.fill('#chat-input', 'choices-test');
  await page.press('#chat-input', 'Enter');
  await page.waitForSelector('.mw-ask:has-text("Single choice")', { timeout: 30_000 });
  const w = page.locator('.mw-ask:has-text("Single choice")').last();
  const radios = w.locator('input[type=radio]');
  assert.equal(await radios.count(), 3);
  const names = await radios.evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLInputElement).name))]);
  assert.equal(names.length, 1, 'all radios of a question share one name');

  await radios.nth(0).check();
  await radios.nth(1).check();
  await radios.nth(2).check();
  const checked = await radios.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked));
  assert.deepEqual(checked, [false, false, true], 'only the last radio stays selected');

  const boxes = w.locator('input[type=checkbox]');
  assert.equal(await boxes.count(), 3);
  await boxes.nth(0).check();
  await boxes.nth(2).check();
  assert.deepEqual(await boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked)), [
    true,
    false,
    true
  ]);
  await boxes.nth(0).uncheck();
  assert.deepEqual(await boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked)), [
    false,
    false,
    true
  ]);

  /* typing an "other" answer clears the radio; picking a radio again clears the typed text */
  const other = w.locator('textarea').first();
  await other.fill('something else');
  assert.deepEqual(await radios.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked)), [
    false,
    false,
    false
  ]);
  await radios.nth(1).check();
  assert.equal(await other.inputValue(), '');

  /* what is sent matches what is shown: one choice, the checked boxes, no stale "other" */
  await w.locator('textarea').last().fill('free text answer');
  await w.locator('text=ส่งคำตอบ').click();
  await page.waitForFunction(
    () => document.querySelector('#chat-messages')?.textContent?.includes('free text answer'),
    null,
    {
      timeout: 10_000
    }
  );
  const sent = await page.evaluate(() => {
    const users = [...document.querySelectorAll('#chat-messages .bubble.user')];
    return users[users.length - 1]?.textContent ?? '';
  });
  assert.match(sent, /Single choice/);
  assert.match(sent, /B/);
  assert.doesNotMatch(sent, /something else/);
  assert.match(sent, /Z/);
  assert.doesNotMatch(sent, /\bX\b/);
});

test('[happy] the chat springs out of the slime and is swallowed again when closed', async () => {
  const { page } = mochi;
  await page.waitForFunction(
    async () => !(await window.slimeAPI.listJobs()).some((j) => j.status === 'running'),
    null,
    {
      timeout: 30_000
    }
  );
  await page.waitForTimeout(1200);
  /* close: right after the click the panel is still there (animating), then it is hidden */
  await page.click('#btn-close');
  const midway = await page.evaluate(() => ({
    hidden: document.getElementById('chat-panel')?.classList.contains('hidden'),
    animating: (document.getElementById('chat-panel')?.getAnimations().length ?? 0) > 0
  }));
  assert.equal(midway.hidden, false, 'the panel is not hidden instantly');
  assert.equal(midway.animating, true, 'a close animation is running');
  await page.waitForSelector('#chat-panel.hidden', { state: 'attached', timeout: 3000 });
  assert.equal(await page.evaluate(() => document.getElementById('chat-panel')?.style.transformOrigin), '');

  /* open again: it is visible at once, animates, and ends at normal size */
  await page.click('#slime-zone');
  await page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 3000 });
  const opening = await page.evaluate(() => (document.getElementById('chat-panel')?.getAnimations().length ?? 0) > 0);
  assert.equal(opening, true, 'an open animation is running');
  await page.waitForTimeout(1200);
  const settled = await page.evaluate(() => {
    const p = document.getElementById('chat-panel');
    return { transform: p ? getComputedStyle(p).transform : '', animations: p?.getAnimations().length ?? 0 };
  });
  assert.ok(settled.transform === 'none' || settled.transform === 'matrix(1, 0, 0, 1, 0, 0)', settled.transform);
  assert.equal(settled.animations, 0);
});

test('[edge] toggling the chat quickly never leaves it stuck hidden or half-shrunk', async () => {
  const { page } = mochi;
  for (let i = 0; i < 6; i++) {
    await page.click('#slime-zone');
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(1500);
  const state = await page.evaluate(() => {
    const p = document.getElementById('chat-panel');
    return { hidden: p?.classList.contains('hidden'), transform: p ? getComputedStyle(p).transform : '' };
  });
  /* an even number of toggles: back to where it started (open) and upright */
  assert.equal(state.hidden, false);
  assert.ok(state.transform === 'none' || state.transform === 'matrix(1, 0, 0, 1, 0, 0)', state.transform);
});

test('[happy] [llm:LLM05] a reply that used tools has a folded Activity: tool calls, secrets removed, markup shown as text', async () => {
  const { page } = mochi;
  await idle();
  await page.fill('#chat-input', 'tools-test');
  await page.press('#chat-input', 'Enter');
  /* earlier replies already have a log-only Activity, so wait for the one with the six tool calls */
  await page.waitForFunction(
    () => [...document.querySelectorAll('.act-toggle')].some((t) => /6 ขั้น/.test(t.textContent ?? '')),
    null,
    { timeout: 30_000 }
  );
  const toggle = page.locator('.act-toggle', { hasText: '6 ขั้น' }).last();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('.act-panel').count(), 0, 'nothing is built until it is opened');

  await toggle.click();
  const panel = page.locator('.act-panel').last();
  await panel.waitFor({ timeout: 5000 });
  const rows = await panel
    .locator('.act-row')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ')));
  assert.match(rows[0], /skill swarm/);
  assert.match(rows[1], /cmd Bash/);
  assert.match(rows[2], /✕/, 'a failed call is marked');
  assert.match(rows[3], /mcp github\.search_code/);
  assert.match(rows[4], /web WebSearch/);
  const text = await panel.innerText();
  assert.doesNotMatch(text, /abcdefghijklmnop1234567890/, 'the token is not shown');
  assert.match(text, /\[secret\]/);
  assert.match(text, /<img src=x onerror=alert\(1\)>/, 'markup from a tool is shown as characters');
  assert.equal(await panel.locator('img').count(), 0, 'and is never turned into an element');
  assert.match(text, /log ของงาน/);

  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await panel.isHidden(), true);
});

test('[happy] the Activity is saved with the reply and is still there after the page reloads', async () => {
  const { page } = mochi;
  await page.reload();
  await page.waitForFunction(() => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'), null, {
    timeout: 60_000
  });
  /* the saved state reopens the chat by itself; only click the slime when it is closed */
  if (await page.locator('#chat-panel.hidden').count()) await page.click('#slime-zone');
  await page.waitForSelector('.act-toggle', { timeout: 15_000 });
  assert.ok(await page.locator('.act-toggle', { hasText: '6 ขั้น' }).count(), 'the saved tool calls are still shown');
});

test('[happy] a plain reply with no tool calls still shows the job log in an Activity', async () => {
  const { page } = mochi;
  await idle();
  const before = await page.locator('.act-toggle').count();
  await page.fill('#chat-input', 'just talk');
  await page.press('#chat-input', 'Enter');
  await page.waitForFunction((n) => document.querySelectorAll('.act-toggle').length > n, before, { timeout: 30_000 });
  const label = await page.locator('.act-toggle').last().innerText();
  assert.match(label, /Activity · log/);
});

test('[error] no page errors happened during the UI checks', () => {
  assert.deepEqual(mochi.errors, []);
});
