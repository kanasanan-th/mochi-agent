import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PlaywrightAuthStore } from '../../src/main/services/playwright/auth-store.service';
import {
  PlaywrightRunnerService,
  parseNodeTestLine,
  parseNodeTestOutput,
  parsePlaywrightJsonReport,
  pruneOldArtifacts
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

test('[edge] parsePlaywrightJsonReport keeps every project run and matches videos by case, not by title', () => {
  const video = (p: string) => [{ name: 'video', contentType: 'video/webm', path: p }];
  const raw = JSON.stringify({
    suites: [
      {
        file: 'a.spec.ts',
        specs: [
          {
            title: 'opens home',
            file: 'a.spec.ts',
            tests: [
              {
                projectName: 'chromium',
                results: [{ status: 'passed', duration: 5, attachments: video('/v/a-chromium.webm') }]
              },
              { projectName: 'firefox', results: [{ status: 'failed', duration: 7, error: { message: 'boom' } }] }
            ]
          }
        ]
      },
      {
        file: 'b.spec.ts',
        specs: [
          {
            title: 'opens home',
            file: 'b.spec.ts',
            tests: [{ results: [{ status: 'passed', duration: 3, attachments: video('/v/b.webm') }] }]
          }
        ]
      }
    ]
  });
  const parsed = parsePlaywrightJsonReport(raw);
  assert.ok(parsed);
  assert.deepEqual(
    parsed.cases.map((c) => [c.title, c.file, c.status]),
    [
      ['opens home [chromium]', 'a.spec.ts', 'passed'],
      ['opens home [firefox]', 'a.spec.ts', 'failed'],
      ['opens home', 'b.spec.ts', 'passed']
    ]
  );
  assert.deepEqual(
    parsed.videoPaths.map((v) => [v.caseIndex, v.filePath]),
    [
      [0, '/v/a-chromium.webm'],
      [2, '/v/b.webm']
    ]
  );
});

test('[happy] pruneOldArtifacts removes only old run folders', () => {
  const dir = makeTempDir();
  const now = Date.now();
  const old = path.join(dir, 'run_aaaa11');
  const fresh = path.join(dir, 'run_bbbb22');
  const other = path.join(dir, 'keep-me');
  for (const d of [old, fresh, other]) fs.mkdirSync(d);
  const longAgo = new Date(now - 10 * 24 * 3600 * 1000);
  fs.utimesSync(old, longAgo, longAgo);
  fs.utimesSync(other, longAgo, longAgo);
  assert.equal(pruneOldArtifacts(dir, 7 * 24 * 3600 * 1000, now), 1);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(other), true, 'folders that are not run folders are never touched');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('[notfound] pruneOldArtifacts and dispose are safe when there is nothing to clean or stop', () => {
  assert.equal(pruneOldArtifacts(path.join(os.tmpdir(), 'mochi-no-such-dir-xyz')), 0);
  const dir = makeTempDir();
  const runner = new PlaywrightRunnerService({
    artifactsDir: path.join(dir, 'art'),
    authStore: new PlaywrightAuthStore({ baseDir: path.join(dir, 'profiles') })
  });
  assert.doesNotThrow(() => runner.dispose());
  assert.equal(runner.stop().ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('[happy] parseNodeTestLine reads one result line and ignores everything else', () => {
  assert.deepEqual(parseNodeTestLine('  ✔ opens the app (12.4ms)', 'a.e2e.ts'), {
    title: 'opens the app',
    file: 'a.e2e.ts',
    status: 'passed',
    durationMs: 12,
    error: null,
    videoId: null,
    steps: []
  });
  assert.equal(parseNodeTestLine('not ok 3 - breaks', 'a.e2e.ts')?.status, 'failed');
  assert.equal(parseNodeTestLine('⚡ Done in 86ms', 'a.e2e.ts'), null);
  assert.equal(parseNodeTestLine('', 'a.e2e.ts'), null);
});
