import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;
let project: string;
test.before(async () => {
  mochi = await launchMochi();
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-pb-'));
  await mochi.page.evaluate((p) => window.slimeAPI.setProjectFolder(p), project);
  await mochi.page.reload();
  await mochi.page.waitForFunction(
    () => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'),
    null,
    {
      timeout: 60_000
    }
  );
  await mochi.page.click('#slime-zone');
  await mochi.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
});
test.after(async () => {
  await mochi?.close();
  fs.rmSync(project, { recursive: true, force: true });
});

test('[sec:LLM05] [sec:A05] a mock-up page is shown in an empty sandbox with scripts, handlers and links removed', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', 'canvas-test');
  await page.press('#chat-input', 'Enter');
  await page.waitForSelector('.mochi-widget.mw-canvas iframe', { timeout: 30_000 });
  const frame = await page.evaluate(() => {
    const f = document.querySelector<HTMLIFrameElement>('.mw-canvas iframe');
    return { sandbox: f?.getAttribute('sandbox'), doc: f?.srcdoc ?? '' };
  });
  assert.equal(frame.sandbox, '', 'sandbox must have no allow-* flags');
  assert.match(frame.doc, /Hello/);
  assert.doesNotMatch(frame.doc, /<script/i);
  assert.doesNotMatch(frame.doc, /onerror/i);
  assert.doesNotMatch(frame.doc, /evil\.example/);
  assert.match(frame.doc, /Content-Security-Policy/i);
  assert.equal(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned), undefined);
});

test('[edge] the slash menu lists commands and filters as the user types', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', '/');
  await page.waitForSelector('#slash-menu:not(.hidden)', { timeout: 5000 });
  const all = await page.locator('#slash-menu > *').count();
  await page.fill('#chat-input', '/achiev');
  const some = await page.locator('#slash-menu > *').count();
  assert.ok(all > 0 && some > 0 && some <= all);
  await page.fill('#chat-input', '');
});

test('[happy] starting Playbook with an idea shows a plan widget; approving it moves to the next step', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', 'plan-test export notes');
  await page.click('#btn-playbook');
  await page.click('#playbook-menu >> text=เริ่ม Playbook ใหม่');
  await page.waitForSelector('.mochi-widget.mw-plan', { timeout: 30_000 });
  assert.match(await page.innerText('.mw-plan'), /Export notes as Markdown/);
  assert.match(await page.innerText('#btn-playbook'), /Playbook · 1\/6/);

  /* Approving moves the Playbook on only at step 2, so go there from the menu and get the plan for that step. */
  await page.click('#btn-playbook');
  await page.click('#playbook-menu >> text=2. ร่างแผนและรออนุมัติ');
  await page.waitForFunction(
    async () => !(await window.slimeAPI.listJobs()).some((j) => j.status === 'running'),
    null,
    {
      timeout: 30_000
    }
  );
  await page.waitForTimeout(1500); /* the reply is typed out before the widget can be used */
  assert.match(await page.innerText('#btn-playbook'), /Playbook · 2\/6/);

  await page.locator('.mw-plan >> text=อนุมัติแผน').last().click();
  await page.waitForFunction(
    () => /Playbook · 3\/6/.test(document.getElementById('btn-playbook')?.textContent ?? ''),
    null,
    {
      timeout: 30_000
    }
  );
  /* the approved widget is locked so it cannot be answered twice */
  await page.waitForSelector('.mw-plan.locked, .mw-plan button[disabled]', { timeout: 10_000 });
});

test('[error] no page errors happened, except the CSP refusing the hostile mock-up handler', () => {
  /* The mock-up test feeds an <img onerror> on purpose: the browser's CSP reports that it refused to run it. */
  const unexpected = mochi.errors.filter((e) => !/Executing inline event handler violates/.test(e));
  assert.deepEqual(unexpected, []);
});
