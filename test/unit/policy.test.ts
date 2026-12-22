import test from 'node:test';
import type { ChangedFile } from '../../src/main/types/snapshots.types';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePolicy, normalizePattern, POLICY_LIMITS } from '../../src/main/validation/policy.validation';
import {
  claudeDisallowedTools,
  enforceProtected,
  loadPolicy,
  compilePattern,
  policyPrompt,
  violations
} from '../../src/main/services/policy.service';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-policy-'));
const writePolicy = (root: string, text: string): void => {
  fs.mkdirSync(path.join(root, '.mochi'), { recursive: true });
  fs.writeFileSync(path.join(root, '.mochi', 'policy.json'), text);
};

test('[happy] a valid policy is read, cleaned and de-duplicated', () => {
  const r = parsePolicy(
    '{"version":1,"protectedPaths":["./infra/**",".env*",".env*"],"blockedCommands":["git  push"],"requireWorktree":true}'
  );
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.policy.protectedPaths, ['infra/**', '.env*']);
    assert.deepEqual(r.policy.blockedCommands, ['git push']);
    assert.equal(r.policy.requireWorktree, true);
  }
  const withChecks = parsePolicy('{"version":1,"requireChecks":["lint"," test:unit ","lint"]}');
  assert.deepEqual(withChecks.ok && withChecks.policy.requireChecks, ['lint', 'test:unit']);
  assert.equal(parsePolicy('{"version":1}').ok, true);
  assert.equal(parsePolicy('\uFEFF{"version":1}').ok, true, 'a byte order mark from an editor is fine');
});

test('[happy] patterns match like .gitignore: by name anywhere, by folder, with wildcards', () => {
  const hit = (pattern: string, file: string): boolean => compilePattern(pattern)(file);
  assert.equal(hit('.env*', 'api/.env.production'), true);
  assert.equal(hit('.env*', 'src/env.ts'), false);
  assert.equal(hit('infra/**', 'infra/main.tf'), true);
  assert.equal(hit('infra/**', 'src/infra/main.tf'), false, 'a slash anchors the pattern to the project root');
  assert.equal(hit('**/migrations/**', 'db/x/migrations/001.sql'), true);
  assert.equal(hit('docs/', 'docs/a/b.md'), true);
  assert.equal(hit('*.pem', 'keys/server.PEM'), true, 'case does not matter');
  assert.equal(hit('a?c.txt', 'abc.txt'), true);
  assert.equal(hit('src/*.ts', 'src/a/b.ts'), false);
  assert.equal(hit('a+b(1).txt', 'a+b(1).txt'), true, 'regex characters in a name are plain text');
});

test('[happy] only protected files are reported, and which pattern caught them', () => {
  const p = parsePolicy('{"version":1,"protectedPaths":["infra/**","*.pem"]}');
  assert.equal(p.ok, true);
  if (!p.ok) return;
  assert.deepEqual(violations(p.policy, ['src/a.ts', 'infra/x.tf', 'k/a.pem', 'ไทย/ไฟล์.ts']), [
    { path: 'infra/x.tf', pattern: 'infra/**' },
    { path: 'k/a.pem', pattern: '*.pem' }
  ]);
  assert.deepEqual(violations(p.policy, ['infra\\win.tf']).length, 1, 'Windows separators are accepted');
  assert.deepEqual(
    violations(
      parsePolicy('{"version":1}').ok
        ? { version: 1, protectedPaths: [], blockedCommands: [], requireWorktree: false, requireChecks: [] }
        : p.policy,
      ['a']
    ),
    []
  );
});

test('[happy] the prompt text and the Claude refusal patterns come from the same policy', () => {
  const r = parsePolicy('{"version":1,"protectedPaths":["infra/**"],"blockedCommands":["git push","rm -rf"]}');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.match(policyPrompt(r.policy), /infra\/\*\*[\s\S]*git push, rm -rf/);
  assert.deepEqual(claudeDisallowedTools(r.policy), ['Bash(git push:*)', 'Bash(rm -rf:*)']);
  assert.equal(
    policyPrompt({ version: 1, protectedPaths: [], blockedCommands: [], requireWorktree: false, requireChecks: [] }),
    ''
  );
});

test('[notfound] a project with no policy file, or no project, has no rules', () => {
  const root = tmp();
  assert.equal(loadPolicy(root).status, 'none');
  assert.equal(loadPolicy(null).status, 'none');
  assert.equal(loadPolicy(path.join(root, 'missing')).status, 'none');
  fs.rmSync(root, { recursive: true, force: true });
});

test('[happy] loadPolicy reads the file of the project', () => {
  const root = tmp();
  writePolicy(root, '{"version":1,"protectedPaths":["a/**"],"requireWorktree":true}');
  const s = loadPolicy(root);
  assert.equal(s.status, 'ok');
  assert.equal(s.policy.requireWorktree, true);
  fs.rmSync(root, { recursive: true, force: true });
});

test('[error] a broken, unknown or oversized policy is invalid with a reason, never half applied', () => {
  const bad = (text: string): string => {
    const r = parsePolicy(text);
    assert.equal(r.ok, false, text.slice(0, 50));
    return r.ok ? '' : r.error;
  };
  assert.match(bad('{nope'), /not valid JSON/);
  assert.match(bad('[]'), /must be an object/);
  assert.match(bad('{"version":2}'), /version must be 1/);
  assert.match(bad('{"version":1,"protectedPath":[]}'), /unknown field/);
  assert.match(bad('{"version":1,"protectedPaths":"infra"}'), /must be a list/);
  assert.match(bad('{"version":1,"protectedPaths":["../secret"]}'), /not allowed/);
  assert.match(bad('{"version":1,"protectedPaths":["/etc/x"]}'), /not allowed/);
  assert.match(bad('{"version":1,"protectedPaths":[5]}'), /not allowed/);
  assert.match(bad('{"version":1,"blockedCommands":["rm -rf; echo"]}'), /not allowed/);
  assert.match(bad('{"version":1,"requireWorktree":"yes"}'), /true or false/);
  assert.match(bad('{"version":1,"requireChecks":["lint; rm -rf x"]}'), /not allowed/);
  assert.match(bad('{"version":1,"requireChecks":"lint"}'), /must be a list/);
  assert.match(
    bad(JSON.stringify({ version: 1, requireChecks: Array.from({ length: 11 }, (_, i) => `c${i}`) })),
    /at most 10/
  );
  assert.match(
    bad(JSON.stringify({ version: 1, protectedPaths: Array.from({ length: 101 }, (_, i) => `a${i}`) })),
    /at most/
  );
  assert.match(bad(`{"version":1,"x":"${'a'.repeat(POLICY_LIMITS.fileBytes)}"}`), /too large/);
  assert.equal(normalizePattern(''), null);
  assert.equal(normalizePattern('a'.repeat(300)), null);
  const root = tmp();
  writePolicy(root, '{"version":1,"protectedPaths":["../x"]}');
  const s = loadPolicy(root);
  assert.equal(s.status, 'invalid');
  assert.equal(s.status === 'invalid' && /not allowed/.test(s.error), true);
  fs.rmSync(root, { recursive: true, force: true });
});

test('[perf] 5,000 changed files against 100 patterns are checked in well under a second', () => {
  const r = parsePolicy(
    JSON.stringify({ version: 1, protectedPaths: Array.from({ length: 100 }, (_, i) => `dir${i}/**/*.key`) })
  );
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const files = Array.from({ length: 5000 }, (_, i) => `src/module${i % 50}/deep/path/file${i}.ts`);
  const t = performance.now();
  assert.equal(violations(r.policy, files).length, 0);
  assert.ok(performance.now() - t < 1000);
  const evil = ['a'.repeat(900) + '!'];
  const t2 = performance.now();
  violations({ ...r.policy, protectedPaths: ['**/**/**/*a*a*a*a*a*b'] }, evil);
  assert.ok(performance.now() - t2 < 1000, 'a pattern made of many wildcards does not hang');
});

test('[happy] protected files are put back and marked; the others are left alone', async () => {
  const r = parsePolicy('{"version":1,"protectedPaths":["infra/**"]}');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const files: ChangedFile[] = [
    { status: 'modified', path: 'infra/a.tf', revertible: true },
    { status: 'modified', path: 'src/a.ts', revertible: true }
  ];
  const reverted: string[] = [];
  const notes: string[] = [];
  const n = await enforceProtected(
    r.policy,
    files,
    async (f) => (reverted.push(f), { reverted: true }),
    (t) => notes.push(t)
  );
  assert.equal(n, 1);
  assert.deepEqual(reverted, ['infra/a.tf']);
  assert.equal(files[0].reverted, true);
  assert.equal(files[0].blockedBy, 'infra/**');
  assert.equal(files[1].blockedBy, undefined);
  assert.match(notes[0], /the change was undone/);
});

test('[edge] a protected file that changed again, or cannot be restored, is reported and never forced', async () => {
  const r = parsePolicy('{"version":1,"protectedPaths":["*.pem","big.bin"]}');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const files: ChangedFile[] = [
    { status: 'modified', path: 'a.pem', revertible: true },
    { status: 'added', path: 'big.bin', revertible: false }
  ];
  const notes: string[] = [];
  const n = await enforceProtected(
    r.policy,
    files,
    async (f) => {
      if (f === 'a.pem') return { conflict: true };
      throw new Error('This file was too large to snapshot');
    },
    (t) => notes.push(t)
  );
  assert.equal(n, 0);
  assert.equal(files[0].reverted, false);
  assert.equal(files[1].reverted, undefined);
  assert.match(notes[0], /changed again/);
  assert.match(notes[1], /could not be undone: This file was too large/);
});
