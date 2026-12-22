import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;
const projects: string[] = [];
const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });

function makeProject(testPasses: boolean): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-ui-')));
  projects.push(dir);
  sh(dir, 'init', '-q', '-b', 'main');
  sh(dir, 'config', 'user.email', 'e2e@example.com');
  sh(dir, 'config', 'user.name', 'E2E');
  const scripts = { lint: 'node -e "process.exit(0)"', test: `node -e "process.exit(${testPasses ? 0 : 1})"` };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'e2e-app', version: '1.0.0', scripts }));
  fs.writeFileSync(
    path.join(dir, 'package-lock.json'),
    JSON.stringify({
      name: 'e2e-app',
      version: '1.0.0',
      lockfileVersion: 3,
      requires: true,
      packages: { '': { name: 'e2e-app', version: '1.0.0' } }
    })
  );
  fs.mkdirSync(path.join(dir, '.mochi'));
  fs.writeFileSync(path.join(dir, '.mochi', 'policy.json'), '{"version":1,"requireChecks":["lint","test"]}');
  sh(dir, 'add', '.');
  sh(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

async function openProject(dir: string): Promise<void> {
  const { page } = mochi;
  await page.evaluate(async (p) => {
    await window.slimeAPI.setProjectFolder(p);
    await window.slimeAPI.saveSettings({ use_worktree: true });
  }, dir);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'), null, {
    timeout: 60_000
  });
  if (await page.locator('#chat-panel.hidden').count()) await page.click('#slime-zone');
  await page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
}

/* The chat draws the reply again for a moment after it arrives, so a click made at once can land on a card that is
   replaced a moment later. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 2000));

async function runJob(): Promise<void> {
  const { page } = mochi;
  await page.fill('#chat-input', 'edit-test please');
  await page.press('#chat-input', 'Enter');
  await page.waitForSelector('.changes-card .ch-branch .ch-primary', { timeout: 60_000 });
  await page.waitForFunction(
    () => Array.from(document.querySelectorAll('.changes-card .ch-primary')).pop()?.textContent !== 'Checking…',
    null,
    { timeout: 30_000 }
  );
}

const card = () => mochi.page.locator('.changes-card').last();
const primary = () => card().locator('.ch-primary');
const steps = () =>
  card()
    .locator('.ch-step')
    .evaluateAll((els) => els.map((e) => `${e.textContent}:${e.className.replace('ch-step ', '')}`));

test.before(async () => {
  mochi = await launchMochi();
});
test.after(async () => {
  await mochi?.close();
  for (const p of projects) fs.rmSync(p, { recursive: true, force: true });
});

test('[happy] the branch chip shows the shield and the menu switch is a real checkbox', async () => {
  const { page } = mochi;
  await openProject(makeProject(true));
  const badge = page.locator('#dd-branch-btn .dd-badge');
  await badge.waitFor({ state: 'attached' });
  assert.equal(await badge.evaluate((e) => e.classList.contains('hidden')), false);
  await page.click('#dd-branch-btn');
  const box = page.locator('#dd-branch-menu .dd-check');
  assert.equal(await box.getAttribute('role'), 'menuitemcheckbox');
  assert.equal(await box.getAttribute('aria-checked'), 'true');
  assert.match(await page.innerText('#dd-branch-menu .dd-note'), /2 required checks/);
  await page.keyboard.press('Escape');
});

test('[error] with checks required, the main button is "Run checks" and a failing check keeps the job on that step', async () => {
  const { page } = mochi;
  await openProject(makeProject(false));
  await runJob();
  assert.match((await primary().textContent()) ?? '', /^Run checks/);
  assert.equal(await primary().isDisabled(), false);
  assert.deepEqual(await steps(), ['Review:done', 'Checks:current', 'Commit:todo']);
  assert.equal(
    await card()
      .locator('.ch-msg')
      .evaluate((e) => e.classList.contains('hidden')),
    true,
    'no commit box before the checks pass'
  );
  assert.match(await card().locator('.ch-reason').innerText(), /Run them first/);

  await settle();
  await primary().click();
  await card().locator('.ch-check.fail').waitFor({ timeout: 60_000 });
  assert.match((await primary().textContent()) ?? '', /^Run checks again/);
  assert.deepEqual(await steps(), ['Review:done', 'Checks:current', 'Commit:todo']);
  assert.equal(
    await card().locator('.ch-actions .ch-install').count(),
    1,
    'an install is offered next to the main button after a failure'
  );
  assert.equal(await page.locator('#dd-branch-btn .dd-badge.bad').count(), 0);
});

test('[happy] after the checks pass the main button is Commit; it needs a message, and then the job is done', async () => {
  await openProject(makeProject(true));
  await runJob();
  await settle();
  await primary().click();
  await mochi.page.waitForFunction(
    () => /^Commit/.test(Array.from(document.querySelectorAll('.changes-card .ch-primary')).pop()?.textContent ?? ''),
    null,
    { timeout: 60_000 }
  );
  assert.deepEqual(await steps(), ['Review:done', 'Checks:done', 'Commit:current']);
  assert.equal(await card().locator('.ch-msg').isVisible(), true);

  await primary().click();
  assert.match(await card().locator('.ch-branch-note').innerText(), /Write a commit message first/);

  await card().locator('.ch-msg').fill('Add the note');
  await primary().click();
  await mochi.page.waitForFunction(
    () => Array.from(document.querySelectorAll('.changes-card .ch-primary')).pop()?.textContent === 'Committed',
    null,
    { timeout: 30_000 }
  );
  assert.equal(await primary().isDisabled(), true);
  assert.deepEqual(await steps(), ['Review:done', 'Checks:done', 'Commit:done']);
  const style = await primary().evaluate((e) => {
    const c = getComputedStyle(e);
    return { cursor: c.cursor, bg: c.backgroundColor };
  });
  assert.equal(style.cursor, 'not-allowed', 'a disabled main button behaves disabled');
  assert.notEqual(style.bg, 'rgb(124, 196, 242)', 'and does not keep the bright colour of an active button');
});

test('[error] no page errors happened', () => {
  assert.deepEqual(mochi.errors, []);
});
