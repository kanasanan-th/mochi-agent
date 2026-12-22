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
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-hints-'));
  fs.mkdirSync(path.join(project, 'src'));
  fs.writeFileSync(path.join(project, 'src', 'old-store.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(project, 'ARCHITECTURE.md'), 'Data lives in `src/old-store.ts`.\n');
  await mochi.page.evaluate((p) => window.slimeAPI.setProjectFolder(p), project);
  await mochi.page.reload();
  await mochi.page.waitForFunction(
    () => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'),
    null,
    { timeout: 60_000 }
  );
  await mochi.page.click('#slime-zone');
  await mochi.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
});
test.after(async () => {
  await mochi?.close();
  fs.rmSync(project, { recursive: true, force: true });
});

test('[happy] a document that names a deleted file is shown and the button asks for the update', async () => {
  const { page } = mochi;
  await page.fill('#chat-input', 'delete-test');
  await page.press('#chat-input', 'Enter');
  const card = page.locator('.mw-docs-hint');
  await card.waitFor({ timeout: 30_000 });
  assert.match(await card.innerText(), /ARCHITECTURE\.md[\s\S]*src\/old-store\.ts/);
  await page.waitForSelector('#btn-send:not([disabled])', { timeout: 30_000 });
  await card.getByRole('button', { name: 'ให้ Agent อัปเดตเอกสาร' }).click();
  await page.locator('.bubble.user', { hasText: 'ARCHITECTURE.md' }).waitFor({ timeout: 10_000 });
  assert.equal(await card.locator('.mw-bar').isVisible(), false);
  assert.deepEqual(mochi.errors, []);
});
