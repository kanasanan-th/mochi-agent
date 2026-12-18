import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  isAllowedWebUrl,
  isLocalhostUrl,
  isSafeRelativePath,
  normalizeDomain,
  redactPlaywrightLog,
  resolveInsideProject,
  validateArtifactId,
  validateProfileId,
  validateProfileInput,
  validateRunRequest
} from '../../src/main/validation/playwright.validation';

test('[happy] validateProfileInput accepts valid web and electron profiles', () => {
  const web = validateProfileInput({
    name: 'Staging Admin',
    targetType: 'web',
    targetUrl: 'https://staging.example.com/dashboard',
    loginUrl: 'https://staging.example.com/login',
    authMode: 'session',
    browserChannel: 'msedge'
  });
  assert.equal(web.ok, true);
  if (web.ok) {
    assert.equal(web.value.targetType, 'web');
    assert.deepEqual(web.value.allowedDomains, ['staging.example.com']);
    assert.equal(web.value.loginUrl, 'https://staging.example.com/login');
  }

  const electron = validateProfileInput({
    name: 'Mochi Desktop',
    targetType: 'electron',
    targetUrl: 'dist-electron/main.cjs',
    authMode: 'none'
  });
  assert.equal(electron.ok, true);
  if (electron.ok) {
    assert.equal(electron.value.targetType, 'electron');
    assert.equal(electron.value.targetUrl, 'dist-electron/main.cjs');
  }
});

test('[edge] isLocalhostUrl and normalizeDomain handle ports, casing, and default loginUrl', () => {
  assert.equal(isLocalhostUrl('http://localhost:3000/app'), true);
  assert.equal(isLocalhostUrl('http://127.0.0.1:8080'), true);
  assert.equal(isLocalhostUrl('https://staging.example.com'), false);
  assert.equal(normalizeDomain('HTTPS://Example.COM:8443/path'), 'example.com:8443');
  assert.equal(normalizeDomain('staging.example.com'), 'staging.example.com');
  assert.equal(normalizeDomain('not a domain!'), null);

  const webDefault = validateProfileInput({
    name: 'Local',
    targetType: 'web',
    targetUrl: 'http://localhost:5173'
  });
  assert.equal(webDefault.ok, true);
  if (webDefault.ok) {
    assert.equal(webDefault.value.loginUrl, 'http://localhost:5173');
    assert.equal(webDefault.value.browserChannel, 'msedge');
  }
});

test('[error] validateProfileInput and validateRunRequest reject invalid URLs, paths, and IDs', () => {
  assert.equal(isAllowedWebUrl('ftp://example.com'), false);
  assert.equal(isAllowedWebUrl('file:///etc/hosts'), false);
  assert.equal(isSafeRelativePath('../outside.ts'), false);
  assert.equal(isSafeRelativePath('C:\\Windows\\system32'), false);
  assert.equal(resolveInsideProject('C:\\proj', '../other.ts'), null);
  assert.equal(
    resolveInsideProject('C:\\proj', 'test/e2e/app.spec.ts'),
    path.resolve('C:\\proj', 'test/e2e/app.spec.ts')
  );

  assert.equal(validateProfileId('Bad ID!').ok, false);
  assert.equal(validateArtifactId('../bad').ok, false);
  assert.equal(validateProfileInput({ name: '', targetType: 'web', targetUrl: 'http://localhost:3000' }).ok, false);
  assert.equal(
    validateProfileInput({ name: 'Bad', targetType: 'electron', targetUrl: 'https://example.com' }).ok,
    false
  );
  assert.equal(validateRunRequest({ projectPath: '' }).ok, false);
  assert.equal(validateRunRequest({ projectPath: 'C:\\proj', testFile: '../bad.spec.ts' }).ok, false);
});

test('[edge] validateRunRequest clamps timeout bounds and normalizes slashes', () => {
  const low = validateRunRequest({ projectPath: 'C:\\proj', testFile: 'test\\e2e\\a.spec.ts', timeoutSec: 1 });
  assert.equal(low.ok, true);
  if (low.ok) {
    assert.equal(low.value.timeoutSec, 10);
    assert.equal(low.value.testFile, 'test/e2e/a.spec.ts');
  }

  const high = validateRunRequest({ projectPath: 'C:\\proj', timeoutSec: 9999 });
  assert.equal(high.ok, true);
  if (high.ok) {
    assert.equal(high.value.timeoutSec, 300);
  }
});

test('[perf] redactPlaywrightLog masks credentials and truncates large logs quickly', () => {
  const sample = [
    'Authorization: Bearer my-secret-token-1234567890',
    'Cookie: session=abcdef123456',
    'password="superSecretValue"',
    'normal test line ok'
  ].join('\n');
  const redacted = redactPlaywrightLog(sample);
  assert.equal(redacted.includes('my-secret-token'), false);
  assert.equal(redacted.includes('abcdef123456'), false);
  assert.equal(redacted.includes('superSecretValue'), false);
  assert.equal(redacted.includes('normal test line ok'), true);

  const big = 'line with ok output\n'.repeat(3000);
  const t0 = performance.now();
  const out = redactPlaywrightLog(big, 4000);
  const dt = performance.now() - t0;
  assert.ok(out.length <= 4050);
  assert.ok(dt < 250, `Expected redaction under 250ms, got ${dt}ms`);
});
