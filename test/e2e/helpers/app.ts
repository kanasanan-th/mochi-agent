import { _electron as electron, type ElectronApplication, type Page } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');

export interface Launched {
  app: ElectronApplication;
  page: Page;
  dataDir: string;
  errors: string[];
  close(keepData?: boolean): Promise<void>;
}

/* Starts the built app (dist + dist-electron) with a throw-away data folder, and a fake `claude` CLI first on PATH
   so no real model is called. Run `npm run build` before the e2e tests. */
export async function launchMochi(options: { dataDir?: string } = {}): Promise<Launched> {
  for (const f of ['dist/index.html', 'dist-electron/main.cjs']) {
    if (!fs.existsSync(path.join(ROOT, f))) throw new Error(`${f} is missing: run "npm run build" first`);
  }
  const dataDir = options.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-'));
  const binDir = path.join(dataDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const fake = path.join(ROOT, 'test/e2e/helpers/fake-claude.cjs');
  if (process.platform === 'win32') {
    fs.writeFileSync(
      path.join(binDir, 'claude.cmd'),
      `@echo off\r\n"${process.execPath.replace(/electron\.exe$/i, 'node.exe')}" "${fake}"\r\n`
    );
  } else {
    fs.writeFileSync(path.join(binDir, 'claude'), `#!/bin/sh\nexec node "${fake}"\n`, { mode: 0o755 });
  }
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  env.MOCHI_USER_DATA = path.join(dataDir, 'data');
  env.PATH = `${binDir}${path.delimiter}${env.PATH ?? ''}`;
  env.Path = env.PATH;

  const app = await electron.launch({ args: [ROOT], env, timeout: 60_000 });
  const page = await app.firstWindow({ timeout: 60_000 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()} @ ${m.location().url}:${m.location().lineNumber}`);
  });
  await page.waitForSelector('#slime-canvas', { state: 'attached', timeout: 30_000 });
  /* The provider list is detected asynchronously; until it is shown, a message would go to the demo provider. */
  await page.waitForFunction(() => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'), null, {
    timeout: 60_000
  });
  return {
    app,
    page,
    dataDir,
    errors,
    async close(keepData = false) {
      await app.close().catch(() => undefined);
      if (!keepData) fs.rmSync(dataDir, { recursive: true, force: true });
    }
  };
}
