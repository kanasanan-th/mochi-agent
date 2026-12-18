import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  isAllowedBrowserUrl,
  parseLineAnchor,
  readProjectFilePreview,
  resolveProjectFileLink
} from '../../src/main/ipc/window.ipc';
import { extractToolOutput, parseClaudeStream } from '../../src/main/services/chat/stream-parser.service';
import { parseAgyStream } from '../../src/main/services/chat/agy-stream-parser.service';
import { sanitizeActivity } from '../../src/main/validation/activity';
import * as tools from '../../src/main/services/tools.service';
import { isSafeHref } from '../../src/renderer/libs/markdown';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-ux-fixes-'));
const projDir = path.join(tmpRoot, 'proj');
const outsideFile = path.join(tmpRoot, 'secret.txt');
const insideFile = path.join(projDir, 'config', 'sass.json');

fs.mkdirSync(path.dirname(insideFile), { recursive: true });
fs.writeFileSync(insideFile, '{}', 'utf8');
fs.writeFileSync(outsideFile, 'nope', 'utf8');

test.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

test('[happy] resolveProjectFileLink opens relative paths, file:// URLs, and line anchors inside project', () => {
  const rel = resolveProjectFileLink('config/sass.json#L1-L5', projDir);
  assert.equal(rel.ok, true);
  assert.equal(rel.filePath, fs.realpathSync(insideFile));

  /* Bare filename links from older chats (e.g. [sass.json](sass.json)) resolve inside nested project folders. */
  const bare = resolveProjectFileLink('sass.json', projDir);
  assert.equal(bare.ok, true);
  assert.equal(bare.filePath, fs.realpathSync(insideFile));

  const fileUrl = resolveProjectFileLink(`${pathToFileURL(insideFile).toString()}#L10`, projDir);
  assert.equal(fileUrl.ok, true);
  assert.equal(fileUrl.filePath, fs.realpathSync(insideFile));
});

test('[error] [notfound] resolveProjectFileLink blocks traversal, outside paths, missing files, and empty project', () => {
  const noProj = resolveProjectFileLink('config/sass.json', '');
  assert.equal(noProj.ok, false);

  const traversal = resolveProjectFileLink('../secret.txt', projDir);
  assert.equal(traversal.ok, false);

  const outsideUrl = resolveProjectFileLink(pathToFileURL(outsideFile).toString(), projDir);
  assert.equal(outsideUrl.ok, false);

  const missing = resolveProjectFileLink('config/missing.json', projDir);
  assert.equal(missing.ok, false);
});

test('[happy] [edge] tool output extraction captures redacted CLI output in Agy, Claude, and sanitizeActivity', () => {
  const agyOut = parseAgyStream(
    [
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 1,
          state: 'ACTIVE',
          step_type: 'tool',
          tool_name: 'run_command',
          tool_info: { parameters: { CommandLine: 'npm test' } }
        }
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 1,
          state: 'DONE',
          step_type: 'tool',
          tool_name: 'run_command',
          duration_seconds: 1.2,
          output: 'PASS 12 tests (token=sk-secret1234567890abcdef)'
        }
      })
    ].join('\n')
  );
  assert.equal(agyOut.items.length, 1);
  assert.match(agyOut.items[0].output || '', /PASS 12 tests/);
  assert.doesNotMatch(agyOut.items[0].output || '', /sk-secret1234567890abcdef/);

  const claudeOut = parseClaudeStream(
    [
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node -v' } }] }
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'v22.12.0' }] }
      })
    ].join('\n')
  );
  assert.equal(claudeOut.items[0].output, 'v22.12.0');

  const sanitized = sanitizeActivity({ items: claudeOut.items, truncated: 0, log: [], ms: 100 });
  assert.equal(sanitized?.items[0].output, 'v22.12.0');
});

test('[happy] listTools includes Mochi bundled skills when working on an external project folder', () => {
  const listing = tools.listTools('claude', projDir);
  const names = listing.skills.map((s) => s.name);
  assert.ok(
    names.includes('ace') || names.includes('project-map'),
    `expected bundled skills, got: ${names.join(', ')}`
  );
});

test('[perf] extractToolOutput handles large output quickly', () => {
  const big = 'ok line '.repeat(500);
  const t0 = performance.now();
  for (let i = 0; i < 2000; i += 1) {
    extractToolOutput(big);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 250, `2,000 extractToolOutput calls took ${elapsed.toFixed(1)}ms`);
});

test('[happy] [error] isSafeHref allows web, mailto, local file:///, and relative links while rejecting unsafe schemes', () => {
  assert.equal(isSafeHref('https://example.com/docs'), true);
  assert.equal(isSafeHref('http://localhost:3000'), true);
  assert.equal(isSafeHref('mailto:dev@example.com'), true);
  assert.equal(isSafeHref('file:///C:/Project/app/sass.json#L10'), true);
  assert.equal(isSafeHref('C:/Project/app/config/sass.json'), true);
  assert.equal(isSafeHref('C:\\Project\\app\\sass.json'), true);
  assert.equal(isSafeHref('config/sass.json'), true);
  assert.equal(isSafeHref('./gulpfile.js'), true);

  assert.equal(isSafeHref('javascript:alert(1)'), false);
  assert.equal(isSafeHref('vbscript:msgbox(1)'), false);
  assert.equal(isSafeHref('data:text/html,<b>hi</b>'), false);
  assert.equal(isSafeHref('//evil.example/a.js'), false);
  assert.equal(isSafeHref('file://remote-host/share/x'), false);
  assert.equal(isSafeHref(''), false);
});

test('[happy] [error] [notfound] readProjectFilePreview reads project files with line anchors and blocks secrets/binaries/traversal', () => {
  assert.deepEqual(parseLineAnchor('config/sass.json#L3-L6'), { startLine: 3, endLine: 6 });
  assert.deepEqual(parseLineAnchor('config/sass.json#L12'), { startLine: 12, endLine: 12 });
  assert.deepEqual(parseLineAnchor('config/sass.json'), { startLine: null, endLine: null });

  const envFile = path.join(projDir, '.env');
  const binFile = path.join(projDir, 'logo.bin');
  fs.writeFileSync(envFile, 'SECRET=123', 'utf8');
  fs.writeFileSync(binFile, Buffer.from([0x89, 0x50, 0x4e, 0x00, 0x0d]));

  const ok = readProjectFilePreview('config/sass.json#L1-L2', projDir);
  assert.equal(ok.ok, true);
  assert.equal(ok.fileName, 'sass.json');
  assert.equal(ok.relativePath, 'config/sass.json');
  assert.equal(ok.startLine, 1);
  assert.equal(ok.endLine, 2);

  const secretBlocked = readProjectFilePreview('.env', projDir);
  assert.equal(secretBlocked.ok, false);

  const binBlocked = readProjectFilePreview('logo.bin', projDir);
  assert.equal(binBlocked.ok, false);

  const outsideBlocked = readProjectFilePreview('../secret.txt', projDir);
  assert.equal(outsideBlocked.ok, false);

  const missing = readProjectFilePreview('nope.ts', projDir);
  assert.equal(missing.ok, false);
});

test('[happy] [error] isAllowedBrowserUrl allows only http and https origins', () => {
  assert.equal(isAllowedBrowserUrl('http://localhost:3000/preview'), true);
  assert.equal(isAllowedBrowserUrl('https://antigravity.google/docs'), true);
  assert.equal(isAllowedBrowserUrl('file:///C:/Windows/win.ini'), false);
  assert.equal(isAllowedBrowserUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedBrowserUrl('data:text/html,hi'), false);
  assert.equal(isAllowedBrowserUrl('not-a-url'), false);
});
