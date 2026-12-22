import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;
let project: string;
const ready = () =>
  mochi.page.waitForFunction(() => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'), null, {
    timeout: 60_000
  });
test.before(async () => {
  mochi = await launchMochi();
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-steps-'));
  await mochi.page.evaluate((p) => window.slimeAPI.setProjectFolder(p), project);
  await mochi.page.reload();
  await ready();
  await mochi.page.click('#slime-zone');
  await mochi.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
});
test.after(async () => {
  await mochi?.close();
  fs.rmSync(project, { recursive: true, force: true });
});

let replies = 0;
const answered = async (): Promise<void> => {
  replies++;
  await mochi.page.waitForFunction(
    (n) =>
      document.querySelectorAll('#chat-messages .bubble.assistant:not(.typing)').length >= n &&
      !document.querySelector<HTMLButtonElement>('#btn-send')?.disabled,
    replies,
    { timeout: 30_000 }
  );
};
const click = (name: string) => mochi.page.getByRole('button', { name, exact: true }).click({ timeout: 10_000 });
const send = async (text: string): Promise<void> => {
  await mochi.page.fill('#chat-input', text);
  await mochi.page.press('#chat-input', 'Enter');
  await answered();
};
const step = () => mochi.page.locator('.pb-step.now').innerText();
const note = () => path.join(project, 'e2e-note.txt');

test('[notfound] missing start-up documents are listed and created before the task starts read-only', async () => {
  const { page } = mochi;
  await page.click('#btn-mode');
  await page.click('#mode-menu >> text=ทำตามขั้นตอน: ปิด');
  await page.fill('#chat-input', 'mode-test login');
  await page.press('#chat-input', 'Enter');
  await click('สร้าง 14 ไฟล์');
  await answered();
  assert.ok(fs.existsSync(path.join(project, 'WORKFLOW.md')));
  assert.match(await page.locator('.bubble.assistant').first().innerText(), /mode=ask/);
  assert.match(await step(), /1 ถาม/);
});

test('[happy] approving the plan moves on, the mock-up can be left out', async () => {
  await click('ยืนยัน ไปขั้นแผน');
  await answered();
  await send('plan-test');
  await mochi.page.locator('.mw-plan:not(.locked) .mw-btn.primary').click();
  await answered();
  assert.match(await step(), /3 Mock-up/);
  await click('งานนี้ไม่มีหน้าจอ');
  await answered();
  assert.match(await step(), /4 เอกสาร/);
});

test('[edge] a file outside the documents is put back until the implement step', async () => {
  await send('edit-test');
  await mochi.page.locator('#step-card', { hasText: 'e2e-note.txt' }).waitFor({ timeout: 10_000 });
  assert.equal(fs.existsSync(note()), false);
  await click('ไปขั้น Implement');
  await answered();
  await send('edit-test');
  assert.equal(fs.existsSync(note()), true);
});

test('[edge] the step survives a restart of the page, and closing ends the task', async () => {
  const { page } = mochi;
  await page.reload();
  await ready();
  await page.locator('.pb-step.now', { hasText: '5 Implement' }).waitFor({ timeout: 10_000 });
  await click('ไปขั้นสรุป');
  await click('ปิดงาน');
  await page.locator('#playbook-bar.hidden').waitFor({ state: 'attached', timeout: 10_000 });
  assert.deepEqual(mochi.errors, []);
});
