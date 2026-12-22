import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { phasePrompt } from '../../src/renderer/logic/playbook';
import { SYSTEM_PROMPT } from '../../src/main/services/chat/prompt.service';

const ROOT = path.resolve(__dirname, '../..');
const SKILL_DIR = path.join(ROOT, '.agents/skills/requirements-clarify');
const SCRIPT = path.join(SKILL_DIR, 'scripts/check_brief.mjs');

interface Finding {
  level: string;
  section: string;
  message: string;
}
interface Mod {
  checkBrief(raw: string): Finding[];
  splitSections(raw: string): Array<{ heading: string; body: string }>;
}
const load = (): Promise<Mod> => import(pathToFileURL(SCRIPT).href) as unknown as Promise<Mod>;

const GOOD = `# Brief
## Goal
ผู้ใช้ส่งออกโน้ตเป็น Markdown ได้
## Scope
- ปุ่ม Export
## Non-goals
- ยังไม่ทำ PDF
## Constraints
- ไม่เพิ่ม dependency
## Acceptance criteria
1. Given มีโน้ต 1 รายการ When กดปุ่ม Export Then เห็นไฟล์ .md ดาวน์โหลด
## Risks
- ไม่มี
## Assumptions
- ใช้ UTF-8
## Open questions
- ไม่มี
`;

test('[happy] a complete brief has no findings', async () => {
  const { checkBrief } = await load();
  assert.deepEqual(checkBrief(GOOD), []);
});

test('[error] a brief with a missing or empty section is reported', async () => {
  const { checkBrief } = await load();
  const noRisks = GOOD.replace(/## Risks\n- ไม่มี\n/, '');
  assert.ok(checkBrief(noRisks).some((f) => f.level === 'error' && /risks/.test(f.message)));
  const emptyGoal = GOOD.replace('ผู้ใช้ส่งออกโน้ตเป็น Markdown ได้', '[ใครใช้ และแก้ปัญหาอะไร]');
  assert.ok(checkBrief(emptyGoal).some((f) => f.level === 'error' && /goal/.test(f.message)));
});

test('[edge] acceptance criteria that name a solution or cannot be checked get a warning, not an error', async () => {
  const { checkBrief } = await load();
  const weak = GOOD.replace(/1\. Given.*\n/, '1. Uses a modal library\n2. Make it nicer\n');
  const findings = checkBrief(weak);
  assert.ok(findings.some((f) => f.level === 'warn' && /names a solution/.test(f.message)));
  assert.ok(findings.some((f) => f.level === 'warn' && /not clearly checkable/.test(f.message)));
  assert.ok(!findings.some((f) => f.level === 'error'));
});

test('[edge] the HTML template is read, and its placeholders count as empty', async () => {
  const { checkBrief } = await load();
  const html = fs.readFileSync(path.join(SKILL_DIR, 'assets/requirements-brief.html'), 'utf8');
  const findings = checkBrief(html);
  assert.ok(
    findings.some((f) => f.level === 'error' && /goal/.test(f.message)),
    'an unfilled template is not ready'
  );
  assert.ok(!findings.some((f) => /missing section/.test(f.message)), 'but every section exists in it');
});

test('[notfound] the script explains itself and fails cleanly on a missing file', () => {
  const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage/);
  const missing = spawnSync(process.execPath, [SCRIPT, path.join(ROOT, 'no-such-brief.md')], { encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Cannot read/);
});

test('[happy] the trigger set has about as many should-trigger as should-not-trigger queries', () => {
  const evals = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'assets/trigger-evals.json'), 'utf8')) as Array<{
    query: string;
    should_trigger: boolean;
  }>;
  const yes = evals.filter((e) => e.should_trigger).length;
  const no = evals.length - yes;
  assert.ok(evals.length >= 16 && yes >= 8 && no >= 8, `${yes} yes, ${no} no`);
  assert.ok(evals.every((e) => e.query.trim().length > 10));
});

test('[happy] the Playbook step 1 prompt and the system prompt point at the skill and its limits', () => {
  assert.match(phasePrompt(1), /requirements-clarify/);
  assert.match(phasePrompt(1), /ไม่เกิน 4 ข้อต่อรอบและไม่เกิน 3 รอบ/);
  assert.match(SYSTEM_PROMPT, /ASK FIRST, BUT ONLY WHAT CHANGES THE WORK/);
  assert.match(SYSTEM_PROMPT, /requirements-clarify/);
});
