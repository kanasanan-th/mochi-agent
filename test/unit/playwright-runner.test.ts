import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PlaywrightAuthStore } from '../../src/main/services/playwright/auth-store.service';
import {
  PlaywrightRunnerService,
  parseNodeTestOutput,
  parsePlaywrightJsonReport
} from '../../src/main/services/playwright/runner.service';
import { detectPlaywrightRuntime, syncProjectTests } from '../../src/main/services/playwright/runtime.service';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-pw-runner-test-'));
}

test('[happy] syncProjectTests detects package.json e2e script, playwright config, and test files', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'demo', scripts: { 'test:e2e': 'playwright test' } }),
      'utf8'
    );
    fs.writeFileSync(path.join(dir, 'playwright.config.ts'), 'export default {};', 'utf8');
    fs.mkdirSync(path.join(dir, 'test', 'e2e'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'test', 'e2e', 'checkout.spec.ts'), '', 'utf8');
    fs.writeFileSync(path.join(dir, 'test', 'e2e', 'app.e2e.ts'), '', 'utf8');

    const sync = syncProjectTests(dir);
    assert.equal(sync.ok, true);
    assert.equal(sync.hasPlaywrightConfig, true);
    assert.equal(sync.configFile, 'playwright.config.ts');
    assert.equal(sync.e2eScript, 'test:e2e');
    assert.equal(sync.files.length, 2);
    assert.ok(sync.files.some((f) => f.relativePath === 'test/e2e/checkout.spec.ts' && f.source === 'spec'));
    assert.ok(sync.files.some((f) => f.relativePath === 'test/e2e/app.e2e.ts' && f.source === 'e2e'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[notfound] syncProjectTests and runner handle missing project folder and missing test file cleanly', async () => {
  const missing = path.join(os.tmpdir(), 'mochi-does-not-exist-pw-99999');
  const sync = syncProjectTests(missing);
  assert.equal(sync.ok, false);
  assert.equal(sync.files.length, 0);

  const dir = makeTempDir();
  try {
    const authStore = new PlaywrightAuthStore({ baseDir: path.join(dir, 'auth') });
    const runner = new PlaywrightRunnerService({ artifactsDir: path.join(dir, 'art'), authStore });
    const res = await runner.run({ projectPath: dir, testFile: 'test/e2e/missing.spec.ts' });
    assert.equal(res.ok, false);
    assert.equal(res.status, 'error');
    assert.match(res.error || '', /not found/i);

    const vid = runner.readVideoArtifact('run_missing', 'vid_missing');
    assert.equal(vid.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[happy] parsePlaywrightJsonReport extracts pass/fail cases, redacted errors, and .webm video attachments', () => {
  const raw = JSON.stringify({
    suites: [
      {
        title: 'checkout.spec.ts',
        file: 'test/e2e/checkout.spec.ts',
        specs: [
          {
            title: 'loads dashboard',
            ok: true,
            tests: [{ results: [{ status: 'passed', duration: 920 }] }]
          },
          {
            title: 'submits order',
            ok: false,
            tests: [
              {
                results: [
                  {
                    status: 'failed',
                    duration: 2100,
                    error: { message: 'Expected receipt visible; Authorization: Bearer secret-xyz-99999' },
                    attachments: [{ name: 'video', contentType: 'video/webm', path: '/tmp/video.webm' }]
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  });

  const parsed = parsePlaywrightJsonReport(raw);
  assert.ok(parsed);
  assert.equal(parsed.cases.length, 2);
  assert.equal(parsed.cases[0].status, 'passed');
  assert.equal(parsed.cases[1].status, 'failed');
  assert.equal(parsed.cases[1].error?.includes('secret-xyz-99999'), false);
  assert.equal(parsed.videoPaths.length, 1);
  assert.equal(parsed.videoPaths[0].filePath, '/tmp/video.webm');
});

test('[edge] parseNodeTestOutput parses node:test pass/fail lines and detectPlaywrightRuntime returns structured status', () => {
  const output = ['✔ opens main window (120.4ms)', '✖ fails on missing element (45.2ms)'].join('\n');
  const cases = parseNodeTestOutput(output, 'test/e2e/app.e2e.ts');
  assert.equal(cases.length, 2);
  assert.equal(cases[0].status, 'passed');
  assert.equal(cases[1].status, 'failed');

  const rt = detectPlaywrightRuntime(process.cwd());
  assert.ok(Array.isArray(rt.availableChannels));
  assert.equal(typeof rt.hasPlaywrightPkg, 'boolean');
});

test('[error] runner rejects invalid payloads and stop returns false when idle', async () => {
  const dir = makeTempDir();
  try {
    const authStore = new PlaywrightAuthStore({ baseDir: path.join(dir, 'auth') });
    const runner = new PlaywrightRunnerService({ artifactsDir: path.join(dir, 'art'), authStore });
    assert.equal(runner.stop().ok, false);
    const bad = await runner.run({ projectPath: '' });
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 'error');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[happy] runner executes useProjectScript via resolved npm binary without spawn EINVAL', async () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo-pw-script',
        scripts: { 'test:e2e': 'node -e "console.log(\'ok 1 - project script ran\')"' }
      }),
      'utf8'
    );
    const authStore = new PlaywrightAuthStore({ baseDir: path.join(dir, 'auth') });
    const runner = new PlaywrightRunnerService({ artifactsDir: path.join(dir, 'art'), authStore });
    const res = await runner.run({ projectPath: dir, useProjectScript: true, videoMode: 'off' });
    assert.equal(res.ok, true, `Expected ok=true, got error=${res.error} output=${res.output}`);
    assert.equal(res.status, 'passed');
    assert.equal(res.passed, 1);
    assert.equal(res.failed, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[perf] parsePlaywrightJsonReport parses 500 specs well under 200ms', () => {
  const specs = Array.from({ length: 500 }, (_, i) => ({
    title: `case-${i}`,
    ok: i % 10 !== 0,
    tests: [{ results: [{ status: i % 10 === 0 ? 'failed' : 'passed', duration: 15 }] }]
  }));
  const raw = JSON.stringify({ suites: [{ file: 'big.spec.ts', specs }] });
  const t0 = performance.now();
  const parsed = parsePlaywrightJsonReport(raw);
  const dt = performance.now() - t0;
  assert.ok(parsed);
  assert.equal(parsed.cases.length, 500);
  assert.ok(dt < 200, `Expected parse under 200ms, got ${dt}ms`);
});
