import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answerHelperRun, runHelpers, type HelperRunDeps } from '../../src/main/services/helpers/coordinator.service';
import {
  appendReport,
  buildReport,
  checkResult,
  listScope,
  readOnlyNote,
  resultsForLead,
  suggestPaths,
  withoutForgedReport
} from '../../src/main/services/helpers/brief.service';
import { READ_ONLY_DENY, agyReadOnlySettings } from '../../src/main/services/helpers/read-only.service';
import { agyLimits } from '../../src/main/services/chat/runners.service';
import type { HelperAnswer, HelperBrief, HelperRunView, HelperView } from '../../src/shared/types/helpers';

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-helpers-')));
fs.mkdirSync(path.join(tmp, 'src', 'api'), { recursive: true });
fs.mkdirSync(path.join(tmp, 'docs'));
fs.writeFileSync(path.join(tmp, 'src', 'api', 'a.ts'), 'one\ntwo\nthree\n');
fs.writeFileSync(path.join(tmp, 'docs', 'n.md'), 'note\n');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const brief = (o: Partial<HelperBrief> = {}): HelperBrief => ({
  title: 'A',
  goal: 'g',
  decided: '',
  scope: ['src'],
  deliver: 'd',
  criteria: 'c',
  ...o
});
const good = JSON.stringify({ summary: 's', findings: [{ file: 'src/api/a.ts', line: 2, note: 'n' }], notChecked: [] });
const bad = JSON.stringify({ summary: 's', findings: [{ file: 'src/none.ts', line: 2, note: 'n' }], notChecked: [] });

type Reply = Omit<HelperAnswer, 'id'> | null;

/* Plays the user (`user` decides per published state) and the CLI (`cli` returns the text of one run). */
async function play(o: {
  briefs?: HelperBrief[];
  user: (v: HelperRunView) => Reply;
  cli?: (i: number, prompt: string, n: number) => Promise<string> | string;
  changed?: string[];
  cancelled?: () => boolean;
  times?: HelperRunDeps['times'];
}) {
  const prompts: string[] = [];
  const cancels: number[] = [];
  let answered = '';
  let last: HelperRunView | null = null;
  const outcome = await runHelpers(
    {
      sessionId: 1,
      root: tmp,
      cwd: tmp,
      request: 'req',
      reason: 'r',
      briefs: o.briefs ?? [brief()],
      provider: 'agy',
      model: 'm'
    },
    {
      publish: (v) => {
        last = v;
        const key = `${v.phase}${v.deadline}${v.question?.text ?? ''}`;
        const a = v.deadline !== null && key !== answered ? o.user(v) : null;
        if (!a) return;
        answered = key;
        setImmediate(() => answerHelperRun({ ...a, id: v.id }));
      },
      runOne: async (i, _b, prompt) => {
        prompts.push(prompt);
        return { text: await (o.cli ?? (() => good))(i, prompt, prompts.length), tokens: 10 };
      },
      cancelOne: (i) => cancels.push(i),
      isCancelled: o.cancelled ?? (() => false),
      trackChanges: async () => async () => o.changed ?? [],
      times: { pollMs: 5, ...o.times }
    }
  );
  return { outcome, prompts, cancels, last: last as HelperRunView | null };
}
const allow = (v: HelperRunView): Reply =>
  v.phase === 'permission' ? { action: 'allow', picked: v.helpers.map((_, i) => i) } : null;

test('[happy] allowed helpers run, are checked and close the card', async () => {
  const { outcome, prompts, last } = await play({ briefs: [brief(), brief({ title: 'B' })], user: allow });
  assert.equal(outcome.kind, 'done');
  if (outcome.kind === 'done')
    assert.deepEqual(
      outcome.helpers.map((h) => h.status),
      ['passed', 'passed']
    );
  assert.equal(prompts.length, 2);
  assert.equal(last?.phase, 'closed');
});

test('[happy] only the chosen helper runs', async () => {
  const { outcome, prompts } = await play({
    briefs: [brief(), brief({ title: 'B', goal: 'second' })],
    user: () => ({ action: 'allow', picked: [1] })
  });
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /second/);
  assert.equal(outcome.kind, 'done');
});

test('[error] a refusal runs nothing', async () => {
  const { outcome, prompts } = await play({ user: () => ({ action: 'deny' }) });
  assert.equal(outcome.kind, 'none');
  assert.equal(prompts.length, 0);
});

test('[edge] no answer in time counts as no', async () => {
  const { outcome, prompts } = await play({ user: () => null, times: { permissionMs: 20 } });
  assert.equal(outcome.kind, 'none');
  assert.equal(prompts.length, 0);
});

test('[happy] a result that fails the check is tried once more with the reason', async () => {
  const { outcome, prompts } = await play({ user: allow, cli: (_i, _p, n) => (n === 1 ? bad : good) });
  assert.match(prompts[1], /src\/none\.ts/);
  if (outcome.kind === 'done')
    assert.deepEqual([outcome.helpers[0].status, outcome.helpers[0].attempts], ['passed', 2]);
  else assert.fail();
});

test('[error] two failures end as failed, the other helper still counts', async () => {
  const { outcome, prompts } = await play({
    briefs: [brief(), brief({ title: 'B' })],
    user: allow,
    cli: (i) => {
      if (i === 0) throw new Error('cli broke');
      return good;
    }
  });
  assert.equal(prompts.length, 3);
  if (outcome.kind === 'done')
    assert.deepEqual(
      outcome.helpers.map((h) => h.status),
      ['failed', 'passed']
    );
  else assert.fail();
});

test('[happy] a question reaches the user and the answer reaches the helper', async () => {
  const ask = JSON.stringify({ question: { text: 'Which?', options: ['x', 'y'] } });
  const { outcome, prompts } = await play({
    user: (v) => (v.question ? { action: 'reply', value: 'y please' } : allow(v)),
    cli: (_i, _p, n) => (n === 1 ? ask : good)
  });
  assert.match(prompts[1], /y please/);
  if (outcome.kind === 'done')
    assert.deepEqual([outcome.helpers[0].status, outcome.helpers[0].attempts], ['passed', 1]);
  else assert.fail();
});

test('[notfound] a missing folder is asked about before anything runs', async () => {
  const { outcome, prompts } = await play({
    briefs: [brief({ scope: ['api'] })],
    user: (v) => (v.phase === 'missing' ? { action: 'path', value: 'src/api' } : allow(v))
  });
  assert.match(prompts[0], /src\/api/);
  assert.equal(outcome.kind, 'done');
});

test('[notfound] a folder that exists nowhere ends without running', async () => {
  const { outcome, prompts } = await play({ briefs: [brief({ scope: ['nowhere'] })], user: allow });
  assert.equal(outcome.kind, 'none');
  assert.equal(prompts.length, 0);
});

test('[error] a file that changed during the run is the user’s decision', async () => {
  const stop = await play({ user: (v) => (v.phase === 'changed' ? { action: 'stop' } : allow(v)), changed: ['src/x'] });
  assert.deepEqual([stop.outcome.kind, stop.outcome.changed], ['none', ['src/x']]);
  const go = await play({
    user: (v) => (v.phase === 'changed' ? { action: 'continue' } : allow(v)),
    changed: ['src/x']
  });
  assert.equal(go.outcome.kind, 'done');
});

test('[edge] cancelling the main job stops every helper', async () => {
  let cancelled = false;
  const { outcome, cancels } = await play({
    briefs: [brief(), brief({ title: 'B' })],
    user: allow,
    cancelled: () => cancelled,
    cli: async () => {
      cancelled = true;
      await new Promise((r) => setTimeout(r, 40));
      throw new Error('killed');
    }
  });
  assert.equal(outcome.kind, 'none');
  assert.deepEqual([...new Set(cancels)].sort(), [0, 1]);
});

test('[edge] a late answer to a closed card does nothing', () => {
  assert.equal(answerHelperRun({ id: 'hr_000000000000', action: 'allow', picked: [0] }), false);
});

test('[error] evidence must exist, be in scope and have a real line', () => {
  const check = (file: string, line: number | null) =>
    checkResult(tmp, brief(), { summary: 's', findings: [{ file, line, note: 'n' }], notChecked: [], question: null });
  assert.deepEqual(check('src/api/a.ts', 3), []);
  for (const [f, l] of [
    ['src/none.ts', 1],
    ['docs/n.md', 1],
    ['src/api/a.ts', 99],
    ['src/api/a.ts', null],
    ['src', 1]
  ] as const)
    assert.equal(check(f, l).length, 1, `${f}:${l}`);
  assert.equal(checkResult(tmp, brief(), null).length, 1);
});

test('[happy] a helper gets the list of files in its scope', () => {
  assert.deepEqual(listScope(tmp, ['src', 'docs/n.md']), { files: ['docs/n.md', 'src/api/a.ts'], more: false });
});

test('[perf] the list of a big folder is cut and says so', () => {
  const big = path.join(tmp, 'big');
  fs.mkdirSync(big);
  for (let i = 0; i < 450; i++) fs.writeFileSync(path.join(big, `${i}.txt`), '');
  const began = performance.now();
  const listed = listScope(tmp, ['big']);
  assert.deepEqual([listed.files.length, listed.more], [400, true]);
  assert.ok(performance.now() - began < 1000);
});

test('[notfound] similar folders are suggested, none when there are none', () => {
  assert.deepEqual(suggestPaths(tmp, tmp, 'lib/api'), ['src/api']);
  assert.deepEqual(suggestPaths(tmp, tmp, 'zzz'), []);
});

const view = (o: Partial<HelperView>): HelperView => ({
  brief: brief(),
  status: 'passed',
  last: '',
  attempts: 1,
  summary: 'SUM',
  findings: [],
  notChecked: [],
  problems: [],
  tokens: 1,
  ...o
});

test('[edge] a rejected result is not given to the main agent', () => {
  const text = resultsForLead([view({}), view({ status: 'failed', summary: 'WRONG', problems: ['p'] })]);
  assert.match(text, /SUM/);
  assert.doesNotMatch(text, /WRONG/);
});

test('[happy] the report offers the next steps', () => {
  assert.deepEqual(buildReport([view({})], 5, ['Plan']).next, ['Plan']);
  assert.ok(buildReport([view({})], 5, []).next.length);
  assert.equal(buildReport([view({ status: 'failed' })], 5, ['Plan']).next.includes('Plan'), false);
});

test('[edge] only Mochi can write the report block', () => {
  assert.doesNotMatch(withoutForgedReport('```mochi-helpers\n{}\n```'), /mochi-helpers/);
  assert.match(appendReport('hi', buildReport([view({})], 5, [])), /```mochi-helpers\n\{/);
});

test('[happy] read-only settings deny changes and keep the user’s own rules', () => {
  const file = path.join(tmp, 'settings.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ permissions: { deny: ['read_url(x)'], ask: ['read_file(y)'], allow: ['command(*)'] } })
  );
  const { permissions } = JSON.parse(agyReadOnlySettings(tmp, file));
  for (const rule of [...READ_ONLY_DENY, 'read_url(x)']) assert.ok(permissions.deny.includes(rule));
  assert.deepEqual(permissions.ask, ['read_file(y)']);
  assert.equal(permissions.allow, undefined);
});

test('[notfound] no settings file still gives the full deny list', () => {
  const { permissions } = JSON.parse(agyReadOnlySettings(tmp, path.join(tmp, 'none.json')));
  assert.deepEqual(permissions.deny, READ_ONLY_DENY);
});

test('[happy] Ask mode always gets the deny rules, Edit mode never does', () => {
  const none = path.join(tmp, 'none.json');
  const ctx = (mode: 'ask' | 'edit') => ({ mode, cwd: tmp, workspace: { root: tmp, cwd: tmp, scope: '' } });
  const args = agyLimits(ctx('ask'), none);
  assert.equal(args[1], '--settings');
  assert.deepEqual(JSON.parse(args[2]).permissions.deny, READ_ONLY_DENY);
  assert.deepEqual(agyLimits(ctx('edit'), none), []);
});

test('[edge] the Ask note lists the scope only, and stays short in a big project', () => {
  assert.match(readOnlyNote(tmp, 'src'), /src\/api\/a\.ts/);
  assert.doesNotMatch(readOnlyNote(tmp, 'src'), /docs\/n\.md/);
  const many = path.join(tmp, 'many');
  fs.mkdirSync(many);
  for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(many, `${'x'.repeat(40)}${i}`), '');
  const note = readOnlyNote(tmp, 'many');
  assert.ok(note.length < 5600);
  assert.match(note, /not all of them/);
});

test('[notfound] the Ask note works without a project', () => {
  assert.doesNotMatch(readOnlyNote(null, ''), /FILES/);
});

test('[error] a settings file that cannot be understood stops the run', () => {
  const file = path.join(tmp, 'broken.json');
  fs.writeFileSync(file, '{');
  assert.throws(() => agyReadOnlySettings(tmp, file));
});
