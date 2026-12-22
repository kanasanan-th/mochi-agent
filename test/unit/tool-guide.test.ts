import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TOOL_GUIDE, formatToolGuide, guideInstructions, validateToolGuide } from '../../src/main/services/tool-guide';

test('[happy] only the tools that are on get a line, in the order of the registry', () => {
  const out = formatToolGuide(['mochi-web', 'mochi-playwright'], 'edit');
  assert.match(out, /^CHOOSING A TOOL/);
  assert.ok(out.indexOf('Web research') < out.indexOf('Built-in Browser'));
  assert.ok(out.indexOf('Built-in Browser') < out.indexOf('Testing'));
  assert.match(out, /Skills/);
});

test('[edge] MCP tools that are off are not mentioned, and Ask mode drops testing', () => {
  const none = formatToolGuide([], 'edit');
  assert.doesNotMatch(none, /mochi-web|mochi-playwright/);
  assert.match(none, /Built-in Browser/);
  assert.doesNotMatch(formatToolGuide(['mochi-playwright'], 'ask'), /Testing/);
});

test('[notfound] an unknown server name or guide id gives nothing extra', () => {
  assert.doesNotMatch(formatToolGuide(['something-else'], 'ask'), /something-else/);
  assert.equal(guideInstructions('nope'), '');
  assert.match(guideInstructions('web'), /web_fetch/);
});

test('[error] a registry with a duplicate id, an empty field or no modes is reported', () => {
  const bad = [TOOL_GUIDE[0], { ...TOOL_GUIDE[0] }, { ...TOOL_GUIDE[1], id: 'x', use: ' ', modes: [] }];
  const problems = validateToolGuide(bad);
  assert.equal(
    problems.some((p) => p.startsWith('duplicate id')),
    true
  );
  assert.equal(
    problems.some((p) => p.includes('empty use')),
    true
  );
  assert.equal(
    problems.some((p) => p.includes('no modes')),
    true
  );
  assert.deepEqual(validateToolGuide(), []);
});

test('[perf] the guide stays short and builds fast with every tool on', () => {
  const t = performance.now();
  let out = '';
  for (let i = 0; i < 2000; i++) out = formatToolGuide(['mochi-web', 'mochi-playwright'], 'edit');
  assert.ok(out.length <= 1900, `guide is ${out.length} characters`);
  assert.ok(performance.now() - t < 500);
});

test('[happy] docs/agent-tools.md has a row for every tool in the registry', () => {
  const doc = fs.readFileSync(path.resolve(__dirname, '../../docs/agent-tools.md'), 'utf8');
  for (const e of TOOL_GUIDE) assert.ok(doc.includes(`| \`${e.id}\` |`), `missing row for ${e.id}`);
});
