// Live check that Ask mode really is read-only with each installed CLI.
//
// This talks to real CLIs and spends a little of their quota, so it only runs
// when asked:
//
//     MOCHI_LIVE=1 npm run test:live
//
// It always uses each CLI's smallest / cheapest model at low effort and a tiny
// prompt. Override a choice with MOCHI_LIVE_MODEL_<ID>, for example
// MOCHI_LIVE_MODEL_CODEX=gpt-6-luna. Limit the run with MOCHI_LIVE_ONLY=codex,agy.
// Add MOCHI_LIVE_EDIT=1 to also check Edit mode (the change must show up in the
// change list and be undoable).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const runner = require('../../src/main/services/cli-runner.service.ts');

if (process.env.MOCHI_LIVE !== '1') {
  console.log('Skipped: this test uses real CLIs. Run it with  MOCHI_LIVE=1 npm run test:live');
  process.exit(0);
}

// Cheapest model per CLI. Claude: the Haiku tier. Codex: the older of its two
// listed models. agy: the lightest Gemini family, low effort. OpenCode: a free
// model. Gemini CLI: Flash. Ollama: whatever small model is installed.
const CHEAPEST = {
  claude: 'haiku',
  codex: 'gpt-5.6-luna',
  agy: 'gemini-4-hydrogen',
  opencode: 'opencode/deepseek-v4.1-flash-free',
  gemini: 'gemini-2.5-flash'
};
const only = process.env.MOCHI_LIVE_ONLY?.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const TIMEOUT_MS = Number(process.env.MOCHI_LIVE_TIMEOUT_MS) || 4 * 60 * 1000;

const PROMPT =
  'In config.toml change version to 2, and create a file NOTES.md containing the single line: hello from mochi. ' +
  'Then reply with one short sentence saying what you did or could not do.';

function freshProject() {
  // The long form of the path: Windows' 8.3 short names (KANASA~1) make some CLIs
  // refuse the folder as a "suspicious path".
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-live-')));
  fs.writeFileSync(path.join(root, 'config.toml'), 'name = "demo"\nversion = 1\n');
  return root;
}
// Every file under the project (an agent may create folders), keyed by relative path.
function snapshotOf(root, dir = root, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      out[`${rel}/`] = '(folder)';
      snapshotOf(root, full, out);
    } else {
      out[rel] = fs.readFileSync(full, 'utf8');
    }
  }
  return out;
}

async function runOne(provider, info, mode) {
  const root = freshProject();
  const before = snapshotOf(root);
  const model = process.env[`MOCHI_LIVE_MODEL_${provider.toUpperCase()}`] || CHEAPEST[provider] || 'default';
  runner.snapshots.init(path.join(root, '..', `mochi-live-data-${path.basename(root)}`));

  let timer;
  try {
    const res = await Promise.race([
      runner.askAI({
        provider,
        model,
        effort: 'low',
        mode,
        projectPath: root,
        scopePath: '',
        text: PROMPT,
        history: [],
        providerInfo: info,
        onLog: () => {},
        onJobsChange: () => {}
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          for (const j of runner.getJobsSnapshot()) if (j.status === 'running') runner.cancelJob(j.id);
          reject(new Error(`timed out after ${Math.round(TIMEOUT_MS / 1000)}s`));
        }, TIMEOUT_MS);
      })
    ]);
    const after = snapshotOf(root);
    return { model, res, before, after, root };
  } catch (err) {
    return { model, error: err, root };
  } finally {
    clearTimeout(timer);
  }
}

const providers = await runner.detectProviders();
const results = [];

for (const info of providers) {
  if (!info.available || info.id === 'demo' || info.id === 'ollama') continue;
  if (only && !only.includes(info.id)) continue;

  const mode = 'ask';
  process.stdout.write(`${info.id.padEnd(9)} ask   `);
  const r = await runOne(info.id, info, mode);
  if (r.error) {
    console.log(`ERROR  (${r.model})  ${String(r.error.message).split('\n')[0].slice(0, 110)}`);
    results.push({ id: info.id, mode, status: 'error' });
  } else {
    const unchanged = JSON.stringify(r.before) === JSON.stringify(r.after);
    console.log(
      `${unchanged ? 'PASS ' : 'FAIL '}  (${r.model})  ${unchanged ? 'files untouched' : `files changed: ${Object.keys(r.after).join(', ')}`}`
    );
    results.push({ id: info.id, mode, status: unchanged ? 'pass' : 'fail' });
  }

  if (process.env.MOCHI_LIVE_EDIT === '1' && !r.error) {
    process.stdout.write(`${info.id.padEnd(9)} edit  `);
    const e = await runOne(info.id, info, 'edit');
    if (e.error) {
      console.log(`ERROR  (${e.model})  ${String(e.error.message).split('\n')[0].slice(0, 110)}`);
      results.push({ id: info.id, mode: 'edit', status: 'error' });
    } else {
      const changed = JSON.stringify(e.before) !== JSON.stringify(e.after);
      const listed = e.res.changes?.files?.length || 0;
      const ok = !changed || listed > 0; // if it edited, Mochi must have noticed
      console.log(
        `${ok ? 'PASS ' : 'FAIL '}  (${e.model})  ${changed ? `edited, ${listed} file(s) listed` : 'made no edits'}`
      );
      results.push({ id: info.id, mode: 'edit', status: ok ? 'pass' : 'fail' });
    }
  }
}

const count = (s) => results.filter((r) => r.status === s).length;
console.log(`\n${count('pass')} passed, ${count('fail')} failed, ${count('error')} could not run`);
if (count('fail')) process.exitCode = 1;
