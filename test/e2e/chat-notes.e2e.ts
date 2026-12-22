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

const send = async (text: string, reply: string): Promise<void> => {
  const before = await mochi.page.locator('.bubble.assistant', { hasText: reply }).count();
  await mochi.page.fill('#chat-input', text);
  await mochi.page.press('#chat-input', 'Enter');
  await mochi.page.locator('.bubble.assistant', { hasText: reply }).nth(before).waitFor({ timeout: 30_000 });
  await mochi.page.waitForSelector('#btn-send:not([disabled])', { timeout: 30_000 });
};
const card = () => mochi.page.locator('#dd-usage-menu');

test('[happy] notes from a reply show in the Context card and an edited part is kept', async () => {
  const { page } = mochi;
  await send('notes-test please', 'noted');
  await page.click('#dd-usage > button');
  await card().getByText('3 เรื่อง').waitFor({ timeout: 10_000 });
  await card().getByRole('button', { name: 'ดูและแก้ไข' }).click();
  await card().getByText('Email only').waitFor();

  await card().getByRole('button', { name: 'แก้ไขตัดสินใจแล้ว' }).click();
  await page.fill('#cn-edit', 'Email only\nSeven days');
  await card().getByRole('button', { name: 'บันทึก', exact: true }).click();
  await card().getByText('คุณแก้เอง').waitFor();

  await send('notes-test again', 'noted');
  await page.click('#dd-usage > button');
  await card().getByText('Seven days').waitFor();
  assert.deepEqual(mochi.errors, []);
});

test('[edge] text being typed survives closing the card', async () => {
  const { page } = mochi;
  await card().getByRole('button', { name: 'แก้ไขเป้าหมาย' }).click();
  await page.fill('#cn-edit', 'half a sen');
  await page.click('#dd-usage > button');
  await page.click('#dd-usage > button');
  assert.equal(await page.inputValue('#cn-edit'), 'half a sen');
  await card().getByRole('button', { name: 'ยกเลิก' }).click();
});

test('[happy] clearing asks first, removes the notes and leaves the messages', async () => {
  const { page } = mochi;
  await card().getByRole('button', { name: 'ล้างบันทึก' }).click();
  await card().getByText('เรียกคืนไม่ได้').waitFor();
  await card().getByRole('button', { name: 'ล้างบันทึก' }).click();
  await card().getByText('เริ่มจดเมื่อมีงานในแชทนี้').waitFor();
  assert.ok((await page.locator('.bubble.assistant', { hasText: 'noted' }).count()) >= 2);
});
