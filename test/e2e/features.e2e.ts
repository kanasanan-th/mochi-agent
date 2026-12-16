import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi, type Launched } from './helpers/app';

/* 1x1 PNG */
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let mochi: Launched;
test.before(async () => {
  mochi = await launchMochi();
});
test.after(async () => {
  await mochi?.close();
});

test('[happy] [sec:A08] an image on the clipboard is saved as a real file in the main process (Electron 45 async API)', async () => {
  await mochi.app.evaluate(async ({ clipboard, ClipboardItem }, b64) => {
    const bytes = Buffer.from(b64, 'base64');
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
  }, PNG_BASE64);
  const res = await mochi.page.evaluate(() => window.slimeAPI.captureClipboard());
  assert.equal(res.error, undefined);
  assert.equal(res.files?.length, 1);
  const file = res.files?.[0];
  assert.ok(file);
  assert.match(file.path, /\.png$/);
  assert.ok(fs.statSync(file.path).size > 0);
});

test('[error] [notfound] with no image on the clipboard the capture says so instead of throwing', async () => {
  await mochi.app.evaluate(({ clipboard }) => clipboard.writeText('just text'));
  const res = await mochi.page.evaluate(() => window.slimeAPI.captureClipboard());
  assert.ok(res.error, 'an error message is expected');
  assert.equal(res.files, undefined);
});

test('[llm:LLM02] the companion reads clipboard text only after the user opted in', async () => {
  const { page, app } = mochi;
  await app.evaluate(({ clipboard }) => clipboard.writeText('TypeError: x is undefined'));
  const before = await page.evaluate(() => window.slimeAPI.companionSnapshot());
  assert.equal(before.clipboardText, '');
  await page.evaluate(() =>
    window.slimeAPI.saveSettings({
      companion: {
        enabled: true,
        level: 'normal',
        clipboard: true,
        categories: { work: true, health: true, quest: true, mood: true, tip: true, clipboard: true }
      }
    })
  );
  const after = await page.evaluate(() => window.slimeAPI.companionSnapshot());
  assert.match(after.clipboardText, /TypeError/);
});

test('[happy] [sec:A01] Playbook scaffolds the project documents once and never overwrites them', async () => {
  const { page } = mochi;
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-proj-'));
  try {
    fs.writeFileSync(path.join(project, 'AGENTS.md'), 'mine');
    const res = await page.evaluate((p) => window.slimeAPI.playbookScaffoldDocs(p), project);
    assert.ok(JSON.stringify(res).length > 2);
    assert.equal(fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), 'mine', 'an existing file must be kept');
    for (const f of ['WORKFLOW.md', 'SECURITY.md', 'CODE_STYLE.md', 'CLAUDE.md']) {
      assert.ok(fs.existsSync(path.join(project, f)), `${f} should be created`);
    }
    assert.ok(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').includes('AGENTS.md'));
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('[perf] the app starts and shows a usable window quickly', async () => {
  const t0 = Date.now();
  const second = await launchMochi();
  const took = Date.now() - t0;
  await second.close();
  assert.ok(took < 45_000, `start took ${took} ms`);
});

test('[error] page errors never appeared during these flows', () => {
  assert.deepEqual(mochi.errors, []);
});
