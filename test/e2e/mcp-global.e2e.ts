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

test('[happy] the MCP tab shows the exact command for an agent before anything runs, and a changed field switches the confirm off', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', '/plugins');
  await page.press('#chat-input', 'Enter');
  await page.waitForSelector('#plugins-root .plug-tabs', { timeout: 15_000 });
  await page.click('#plugins-root .plug-tabs >> text=MCP');
  await page.waitForSelector('text=MCP ของ Agent (Global)', { timeout: 10_000 });

  /* The first agent in the list is chosen by the form: pick Claude Code (the fake CLI of the e2e run). */
  const card = page.locator('.plug-card', { hasText: 'MCP ของ Agent (Global)' });
  await card.locator('select').first().selectOption('claude');
  await card.locator('input[placeholder="filesystem"]').fill('e2e-server');
  await card.locator('input[placeholder="npx"]').fill('node');
  await card.locator('button', { hasText: 'ดูคำสั่งก่อนเพิ่ม' }).click();

  const shown = await page.innerText('.plug-cmd');
  assert.equal(shown.trim(), 'claude mcp add --scope user --transport stdio e2e-server -- node');
  assert.equal(await page.locator('text=ยืนยันและเพิ่ม').count(), 1);

  /* Changing a field switches the confirm button off: what runs is always what was shown. */
  await card.locator('input[placeholder="filesystem"]').fill('other-name');
  assert.equal(await page.locator('button[data-confirm]').isDisabled(), true);
  await card.locator('button', { hasText: 'ยกเลิก' }).click();
  assert.equal(await page.locator('.plug-cmd').count(), 0);
});

test('[error] a secret in an environment value is refused before any command is shown', async () => {
  const { page } = mochi;
  const card = page.locator('.plug-card', { hasText: 'MCP ของ Agent (Global)' });
  await card.locator('input[placeholder="filesystem"]').fill('with-secret');
  await card.locator('textarea').first().fill('TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123');
  await card.locator('button', { hasText: 'ดูคำสั่งก่อนเพิ่ม' }).click();
  /* The message is inside the card: a chat notice would be hidden while Plugin Studio is open. */
  await card.locator('.plug-alert.warn', { hasText: 'Blocked: env variable' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.plug-cmd').count(), 0);
});

test('[happy] confirming runs the agent CLI with exactly the command that was shown', async () => {
  const { page } = mochi;
  const card = page.locator('.plug-card', { hasText: 'MCP ของ Agent (Global)' });
  await card.locator('input[placeholder="filesystem"]').fill('e2e-confirm');
  await card.locator('textarea').first().fill('');
  await card.locator('button', { hasText: 'ดูคำสั่งก่อนเพิ่ม' }).click();
  assert.equal(
    (await page.innerText('.plug-cmd')).trim(),
    'claude mcp add --scope user --transport stdio e2e-confirm -- node'
  );
  /* The e2e run puts a fake claude first on PATH, so no real configuration is touched. */
  await card.locator('button', { hasText: 'ยืนยันและเพิ่ม' }).click();
  await card.locator('.plug-alert.ok', { hasText: 'เพิ่ม "e2e-confirm"' }).waitFor({ timeout: 15_000 });
});

test('[happy] the mochi-web button fills the form with the bundled server, and the command is shown before it runs', async () => {
  const { page } = mochi;
  const card = page.locator('.plug-card', { hasText: 'MCP ของ Agent (Global)' });
  await card.locator('text=ติดตั้ง mochi-web').click();
  await card.locator('.plug-alert', { hasText: 'mochi-web' }).waitFor({ timeout: 5000 });
  await card.locator('button', { hasText: 'ดูคำสั่งก่อนเพิ่ม' }).click();
  const shown = (await page.innerText('.plug-cmd')).trim();
  assert.match(shown, /^claude mcp add --scope user --transport stdio mochi-web -- node .*mochi-web-mcp\.cjs"?$/);
  await card.locator('button', { hasText: 'ยกเลิก' }).click();
});

test('[error] no page errors happened', () => {
  assert.deepEqual(mochi.errors, []);
});
