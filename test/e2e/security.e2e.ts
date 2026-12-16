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

test('[sec:A02] the page has no Node access: no require, process or module, and a strict CSP', async () => {
  const info = await mochi.page.evaluate(() => ({
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
    module: typeof (window as unknown as { module?: unknown }).module,
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? ''
  }));
  assert.deepEqual([info.require, info.process, info.module], ['undefined', 'undefined', 'undefined']);
  assert.match(info.csp, /script-src 'self'/);
  assert.doesNotMatch(info.csp, /script-src[^;]*unsafe-inline/);
});

test('[sec:A02] the bridge exposes only functions and no raw ipcRenderer', async () => {
  const kinds = await mochi.page.evaluate(() => {
    const api = window.slimeAPI as unknown as Record<string, unknown>;
    return { types: [...new Set(Object.values(api).map((v) => typeof v))], keys: Object.keys(api) };
  });
  assert.deepEqual(kinds.types, ['function']);
  for (const bad of ['ipcRenderer', 'send', 'invoke', 'on', 'removeAllListeners']) {
    assert.ok(!kinds.keys.includes(bad), `${bad} must not be exposed`);
  }
});

test('[sec:A01] openExternal only opens http(s) links', async () => {
  for (const url of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-msdt:/id', '']) {
    const ok = await mochi.page.evaluate((u) => window.slimeAPI.openExternal(u), url);
    assert.equal(ok, false, `${url} should be refused`);
  }
});

test('[error] [notfound] bad input to IPC handlers is refused or ignored, never a crash', async () => {
  const { page, app } = mochi;
  const out = await page.evaluate(async () => {
    const api = window.slimeAPI as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const results: Record<string, string> = {};
    const attempts: [string, unknown[]][] = [
      ['setProjectFolder', ['C:\\this\\folder\\does\\not\\exist']],
      ['setProjectFolder', [42]],
      ['selectSession', ['not-a-number']],
      ['deleteSession', [-5]],
      ['revertChanges', [9999, ['..\\..\\x']]],
      ['diffFile', [9999, '..\\..\\x']],
      ['sendMessage', [{}]],
      ['saveImage', ['not bytes']],
      ['playbookScaffoldDocs', ['C:\\this\\folder\\does\\not\\exist']]
    ];
    for (const [name, args] of attempts) {
      const key = `${name}(${JSON.stringify(args).slice(0, 30)})`;
      try {
        const r = await api[name](...args);
        results[key] = JSON.stringify(r)?.slice(0, 80) ?? 'undefined';
      } catch (e) {
        results[key] = `threw: ${(e as Error).message.slice(0, 60)}`;
      }
    }
    return results;
  });
  assert.ok(Object.keys(out).length > 0);
  /* the main process is still alive and answers */
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  assert.equal(windows, 1);
  const state = await page.evaluate(() => window.slimeAPI.getInitialState());
  assert.ok(state.providers.length > 0);
});

test('[sec:A05] new windows opened by the page are blocked and the page stays on the app', async () => {
  const { page, app } = mochi;
  const before = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  await page.evaluate(() => {
    window.open('https://example.invalid/', '_blank');
  });
  await page.waitForTimeout(800);
  const after = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  assert.equal(after, before, 'window.open must not create a window');
  assert.match(page.url(), /^file:/);
});

test('[error] no page errors during the security checks', () => {
  assert.deepEqual(mochi.errors, []);
});
