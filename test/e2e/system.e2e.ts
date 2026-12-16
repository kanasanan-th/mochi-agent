import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi } from './helpers/app';
import { send } from './helpers/api';

test('[happy] chats, memories and progression survive closing and reopening the app', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-keep-'));
  try {
    const first = await launchMochi({ dataDir });
    await send(first.page, 'remember-test');
    const xpBefore = (await first.page.evaluate(() => window.slimeAPI.getInitialState())).progression.xp;
    await first.close(true);

    const second = await launchMochi({ dataDir });
    const state = await second.page.evaluate(() => window.slimeAPI.getInitialState());
    assert.ok(
      state.messages.some((m) => m.content.includes('Noted.')),
      'the reply is still there'
    );
    const memories = await second.page.evaluate(() => window.slimeAPI.listMemories());
    assert.ok(memories.items.some((m) => m.text.includes('green tea')));
    assert.ok(xpBefore > 0 && state.progression.xp >= xpBefore, 'xp was kept');
    await second.close();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('[edge] a second copy with the same data folder does not start', async () => {
  const first = await launchMochi();
  try {
    const second = await launchMochi({ dataDir: first.dataDir }).then(
      (m) => ({ ok: true as const, m }),
      () => ({ ok: false as const })
    );
    if (second.ok) await second.m.close(true);
    assert.equal(second.ok, false, 'the single-instance lock should stop the second copy');
  } finally {
    await first.close();
  }
});

test('[happy] the window, global hotkey and animation loop are alive', async () => {
  const m = await launchMochi();
  try {
    const win = await m.app.evaluate(({ BrowserWindow, globalShortcut }) => {
      const w = BrowserWindow.getAllWindows()[0];
      const b = w.getBounds();
      return {
        onTop: w.isAlwaysOnTop(),
        width: b.width,
        height: b.height,
        hotkey: globalShortcut.isRegistered('CommandOrControl+Alt+M')
      };
    });
    assert.equal(win.onTop, true);
    assert.ok(win.width >= 400 && win.height >= 300, `window ${win.width}x${win.height}`);
    assert.equal(win.hotkey, true, 'Ctrl+Alt+M should be registered');

    /* A string, not a function: the test loader would add a helper (__name) that does not exist in the page. */
    const frames = await m.page.evaluate<number>(`new Promise((resolve) => {
      let n = 0;
      const t0 = performance.now();
      const tick = () => {
        n++;
        if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
        else resolve(n);
      };
      requestAnimationFrame(tick);
    })`);
    assert.ok(frames >= 10, `only ${frames} frames in a second`);

    const shot = await m.page.locator('#slime-canvas').screenshot();
    assert.ok(shot.length > 2000, `the scene should draw something (screenshot ${shot.length} bytes)`);
    assert.deepEqual(m.errors, []);
  } finally {
    await m.close();
  }
});

test('[happy] the Achievements view lists the 46 achievements and the bestiary', async () => {
  const m = await launchMochi();
  try {
    await m.page.click('#slime-zone');
    await m.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
    await m.page.fill('#chat-input', '/achievements');
    await m.page.press('#chat-input', 'Enter');
    await m.page.waitForSelector('#view-achievements:not(.hidden) .ach-row', { timeout: 10_000 });
    assert.equal(await m.page.locator('#ach-root .ach-row').count(), 46);
    assert.ok((await m.page.locator('#ach-root .ach-mon').count()) >= 5, 'monster bestiary entries');
    assert.deepEqual(m.errors, []);
  } finally {
    await m.close();
  }
});

test('[perf] the 3D battle scene (monster, forest, skills) keeps rendering while a job runs', async () => {
  const m = await launchMochi();
  try {
    await m.page.click('#slime-zone');
    await m.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
    const idle = await m.page.locator('#slime-canvas').screenshot();
    const pending = send(m.page, 'slow-test');
    await m.page.waitForTimeout(5000); /* the arena and the monster grow in first */
    const fps = await m.page.evaluate<number>(`new Promise((resolve) => {
      let n = 0;
      const t0 = performance.now();
      const tick = () => {
        n++;
        if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
        else resolve(n / 2);
      };
      requestAnimationFrame(tick);
    })`);
    const battle = await m.page.locator('#slime-canvas').screenshot();
    const running = (await m.page.evaluate(() => window.slimeAPI.listJobs())).find((j) => j.status === 'running');
    assert.ok(running, 'the slow job is still running during the check');
    assert.ok(fps >= 10, `only ${fps} fps during the battle`);
    assert.ok(
      battle.length > idle.length * 1.2,
      `the battle scene should draw more than idle (${battle.length} vs ${idle.length} bytes)`
    );
    await m.page.evaluate((id) => window.slimeAPI.cancelJob(id), running.id);
    await pending;
    assert.deepEqual(m.errors, []);
  } finally {
    await m.close();
  }
});
