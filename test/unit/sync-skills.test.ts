import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SCRIPT = path.resolve(__dirname, '../../scripts/sync-skills.mjs');

interface Problem {
  target: string;
  skill: string;
  kind: string;
  detail: string;
}
interface Mod {
  checkSkills(opts: { root: string; to?: string[] }): Problem[];
  syncSkills(opts: { root: string; to?: string[] }): string[];
}
const load = (): Promise<Mod> => import(pathToFileURL(SCRIPT).href) as unknown as Promise<Mod>;

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-sync-skills-'));
  const put = (rel: string, text: string): void => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  };
  put('.agents/skills/alpha/SKILL.md', '---\nname: alpha\n---\nbody\n');
  put('.agents/skills/alpha/scripts/run.mjs', 'console.log(1);\n');
  put('.agents/skills/beta/SKILL.md', '---\nname: beta\n---\nbody\n');
  return root;
}

test('[happy] after a sync every target skill matches the source', async () => {
  const { checkSkills, syncSkills } = await load();
  const root = makeRoot();
  try {
    syncSkills({ root, to: ['claude'] });
    assert.deepEqual(checkSkills({ root, to: ['claude'] }), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('[error] a missing skill, a changed file and a skill that is only in the target are all reported', async () => {
  const { checkSkills, syncSkills } = await load();
  const root = makeRoot();
  try {
    syncSkills({ root, to: ['claude'] });
    fs.rmSync(path.join(root, '.claude/skills/beta'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/alpha/scripts/run.mjs'), 'console.log(2);\n');
    fs.mkdirSync(path.join(root, '.claude/skills/gamma'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/gamma/SKILL.md'), '---\nname: gamma\n---\n');
    const found = checkSkills({ root, to: ['claude'] }).map((p) => `${p.kind}:${p.skill}:${p.detail}`);
    assert.deepEqual(found.sort(), [
      'different:alpha:scripts/run.mjs',
      'extra:gamma:not in .agents/skills',
      'missing:beta:not copied yet'
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('[edge] line endings alone are not a difference', async () => {
  const { checkSkills, syncSkills } = await load();
  const root = makeRoot();
  try {
    syncSkills({ root, to: ['claude'] });
    const f = path.join(root, '.claude/skills/beta/SKILL.md');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'));
    assert.deepEqual(checkSkills({ root, to: ['claude'] }), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('[notfound] a target folder that does not exist, and an unknown target, are handled', async () => {
  const { checkSkills } = await load();
  const root = makeRoot();
  try {
    assert.equal(checkSkills({ root, to: ['gemini'] })[0].kind, 'no-folder');
    assert.throws(() => checkSkills({ root, to: ['nope'] }), /unknown target/);
    assert.throws(() => checkSkills({ root: path.join(root, 'missing'), to: ['claude'] }), /source folder not found/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
