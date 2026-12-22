/* Mochi's Playbook: the six-step way of building a feature (see WORKFLOW.md),
   plus the three interactive blocks a reply can contain: */
//
/*   ```mochi-ask     questions with choices, checkboxes or free text
     ```mochi-plan    a plan with decisions the user ticks, then Approve
     ```mochi-canvas  mock-up pages shown in a locked-down preview */
//
/* Everything a model writes is untrusted, so each block is parsed as JSON and
   checked against a strict schema (counts, lengths, allowed values) before it
   is shown. This file is pure so the rules can be tested. */

import type {
  AdvancedPlaybookState,
  AskAnswers,
  AskBlock,
  AskQuestion,
  BlockOption,
  BlockType,
  CanvasBlock,
  CanvasDecisionInput,
  CanvasPage,
  ExtractedBlock,
  ParsedBlock,
  PhaseInfo,
  PlanBlock,
  PlanDecision,
  PlanDecisionInput,
  PlanDoc,
  PlaybookState,
  ValidationResult
} from '../types/playbook.types';

export const PHASES: PhaseInfo[] = [
  { id: 1, key: 'clarify', title: 'ถามให้เข้าใจ', short: 'ถาม', goal: 'ถามผู้ใช้จนเข้าใจจุดประสงค์และขอบเขต' },
  { id: 2, key: 'plan', title: 'ร่างแผนและรออนุมัติ', short: 'แผน', goal: 'ร่างแผนพร้อมตัวเลือกให้ผู้ใช้ตัดสินใจและอนุมัติ' },
  {
    id: 3,
    key: 'mockup',
    title: 'Mock-up หน้าจอ',
    short: 'Mock-up',
    goal: 'แสดงหน้าจอทุกหน้าและทุกสถานะบน canvas พร้อมแนะนำฟีเจอร์เพิ่ม'
  },
  { id: 4, key: 'docs', title: 'อัปเดตเอกสาร', short: 'เอกสาร', goal: 'อัปเดตไฟล์ .md ให้ตรงกับจุดประสงค์และวิสัยทัศน์' },
  {
    id: 5,
    key: 'build',
    title: 'Implement และทดสอบ',
    short: 'Implement',
    goal: 'ทำ server ก่อน เทสให้ครบ บันทึกการไหลของข้อมูล แล้วค่อยทำหน้าบ้าน'
  },
  { id: 6, key: 'report', title: 'สรุปรายงาน', short: 'สรุป', goal: 'สรุปฟีเจอร์ การไหลของข้อมูล และสิ่งที่ผู้ใช้ควรรู้' }
];

export const BLOCK_TYPES: BlockType[] = ['mochi-ask', 'mochi-plan', 'mochi-canvas'];

export const LIMITS = {
  questions: 4,
  options: 8,
  label: 160,
  text: 500,
  steps: 14,
  decisions: 6,
  docs: 12,
  risks: 8,
  pages: 8,
  pageHtml: 40_000,
  canvasHtml: 150_000,
  json: 200_000
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
// Untrusted value -> object to read fields from (empty when it is not an object).
const rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {});

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const ID = /^[a-z][a-z0-9_-]{0,31}$/i;

function cleanOptions(list: unknown): BlockOption[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: BlockOption[] = [];
  for (const o of list.slice(0, LIMITS.options) as unknown[]) {
    const label = str(typeof o === 'string' ? o : rec(o).label, LIMITS.label);
    if (!label) continue;
    let value = str(typeof o === 'string' ? o : rec(o).value, 40) || label.slice(0, 40);
    while (seen.has(value)) value += '_';
    seen.add(value);
    out.push({ value, label, recommended: rec(o).recommended === true });
  }
  return out;
}

// ---- schemas: each returns { ok: true, value } or { ok: false, error } ----

export function validateAsk(obj: unknown): ValidationResult<AskBlock> {
  if (!isRecord(obj) || !Array.isArray(obj.questions))
    return { ok: false, error: 'mochi-ask needs a "questions" list' };
  const questions: AskQuestion[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of (obj.questions.slice(0, LIMITS.questions) as unknown[]).entries()) {
    const q = rec(raw);
    const text = str(q.text, LIMITS.text);
    if (!text) continue;
    let id = typeof q.id === 'string' && ID.test(q.id) ? q.id : `q${i + 1}`;
    while (ids.has(id)) id += '_';
    ids.add(id);
    const type: AskQuestion['type'] =
      q.type === 'choice' || q.type === 'multi' || q.type === 'text'
        ? q.type
        : Array.isArray(q.options) && q.options.length
          ? 'choice'
          : 'text';
    const options = type === 'text' ? [] : cleanOptions(q.options);
    if (type !== 'text' && options.length < 2) {
      questions.push({ id, text, type: 'text', options: [], allowOther: false, required: q.required !== false });
      continue;
    }
    questions.push({
      id,
      text,
      type,
      options,
      allowOther: q.allowOther !== false && type !== 'text',
      required: q.required !== false
    });
  }
  if (!questions.length) return { ok: false, error: 'mochi-ask has no usable questions' };
  return { ok: true, value: { title: str(obj.title, 120), questions } };
}

export function validatePlan(obj: unknown): ValidationResult<PlanBlock> {
  if (!isRecord(obj) || !Array.isArray(obj.steps)) return { ok: false, error: 'mochi-plan needs a "steps" list' };
  const steps: string[] = (obj.steps.slice(0, LIMITS.steps) as unknown[])
    .map((s) => str(typeof s === 'string' ? s : rec(s).text, LIMITS.text))
    .filter(Boolean);
  if (!steps.length) return { ok: false, error: 'mochi-plan has no usable steps' };
  const decisions: PlanDecision[] = [];
  const ids = new Set<string>();
  const rawDecisions: unknown[] = Array.isArray(obj.decisions) ? obj.decisions : [];
  for (const [i, raw] of rawDecisions.slice(0, LIMITS.decisions).entries()) {
    const d = rec(raw);
    const text = str(d.text, LIMITS.text);
    const options = cleanOptions(d.options);
    if (!text || options.length < 2) continue;
    let id = typeof d.id === 'string' && ID.test(d.id) ? d.id : `d${i + 1}`;
    while (ids.has(id)) id += '_';
    ids.add(id);
    decisions.push({ id, text, type: d.type === 'checkbox' ? 'checkbox' : 'choice', options });
  }
  const rawDocs: unknown[] = Array.isArray(obj.docs) ? obj.docs : [];
  const docs: PlanDoc[] = rawDocs
    .slice(0, LIMITS.docs)
    .map((d) => ({ path: str(rec(d).path, 80), change: str(rec(d).change, LIMITS.label) }))
    .filter((d) => d.path && !/\.\.|^[/\\]|^[a-z]:/i.test(d.path));
  const rawRisks: unknown[] = Array.isArray(obj.risks) ? obj.risks : [];
  const risks: string[] = rawRisks
    .slice(0, LIMITS.risks)
    .map((r) => str(r, LIMITS.text))
    .filter(Boolean);
  return {
    ok: true,
    value: { title: str(obj.title, 120), summary: str(obj.summary, 800), steps, decisions, docs, risks }
  };
}

export function validateCanvas(obj: unknown): ValidationResult<CanvasBlock> {
  if (!isRecord(obj) || !Array.isArray(obj.pages)) return { ok: false, error: 'mochi-canvas needs a "pages" list' };
  let total = 0;
  const pages: CanvasPage[] = [];
  for (const raw of obj.pages.slice(0, LIMITS.pages) as unknown[]) {
    const p = rec(raw);
    const html = typeof p.html === 'string' ? p.html.slice(0, LIMITS.pageHtml) : '';
    total += html.length;
    if (!html.trim() || total > LIMITS.canvasHtml) continue;
    pages.push({ name: str(p.name, 60) || `หน้า ${pages.length + 1}`, state: str(p.state, 40), html });
  }
  if (!pages.length) return { ok: false, error: 'mochi-canvas has no usable pages' };
  return { ok: true, value: { title: str(obj.title, 120), pages, suggestions: cleanOptions(obj.suggestions) } };
}

const VALIDATORS: Record<BlockType, (obj: unknown) => ParsedBlock> = {
  'mochi-ask': validateAsk,
  'mochi-plan': validatePlan,
  'mochi-canvas': validateCanvas
};

const isBlockType = (t: string): t is BlockType => Object.hasOwn(VALIDATORS, t);

// Parses one block body. Never throws.
export function parseBlock(type: 'mochi-ask', body: unknown): ValidationResult<AskBlock>;
export function parseBlock(type: 'mochi-plan', body: unknown): ValidationResult<PlanBlock>;
export function parseBlock(type: 'mochi-canvas', body: unknown): ValidationResult<CanvasBlock>;
export function parseBlock(type: string, body: unknown): ParsedBlock;
export function parseBlock(type: string, body: unknown): ParsedBlock {
  if (!isBlockType(type)) return { ok: false, error: `unknown block type ${type}` };
  if (typeof body !== 'string' || body.length > LIMITS.json) return { ok: false, error: 'block is too large' };
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (e) {
    return { ok: false, error: `invalid JSON: ${String(e instanceof Error ? e.message : e).slice(0, 80)}` };
  }
  return VALIDATORS[type](json);
}

// Finds the blocks in a Markdown reply (for tests and for deciding the next step).
export function extractBlocks(markdown: unknown): ExtractedBlock[] {
  const out: ExtractedBlock[] = [];
  const re = /```(mochi-(?:ask|plan|canvas))[ \t]*\r?\n([\s\S]*?)\r?\n```/g;
  for (const m of String(markdown ?? '').matchAll(re)) {
    const type = m[1] as BlockType; // the regex only matches the three block names
    out.push({ type, ...parseBlock(type, m[2]) });
  }
  return out;
}

/* The reply without the next-step buttons, for places that show or copy only text. */
export const withoutNext = (markdown: unknown): string =>
  String(markdown ?? '').replace(/\s*```mochi-next[ \t]*\r?\n[\s\S]*?\r?\n```/g, '');

// For the small floating bubble: blocks become a short pointer instead of raw JSON.
export function stripBlocks(markdown: unknown): string {
  const labels: Record<string, string> = {
    'mochi-ask': 'มีคำถามให้ตอบ',
    'mochi-plan': 'มีแผนให้อนุมัติ',
    'mochi-canvas': 'มี mock-up ให้ดู'
  };
  return withoutNext(markdown)
    .replace(
      /```(mochi-(?:ask|plan|canvas))[ \t]*\r?\n[\s\S]*?\r?\n```/g,
      (_: string, t: string) => `\n_(${labels[t]} — เปิดแชทเพื่อดูและตอบ)_\n`
    )
    .replace(/```mochi-helpers[ \t]*\r?\n[\s\S]*?\r?\n```/g, '')
    .trim();
}

// ---- turning the user's choices back into a message ----

export function formatAnswers(ask: AskBlock, answers: AskAnswers): string {
  const lines = ['คำตอบของฉัน:'];
  for (const q of ask.questions) {
    const a = answers[q.id];
    const picked: string[] = Array.isArray(a?.values) ? a.values : [];
    const labels = picked.map((v) => q.options.find((o) => o.value === v)?.label || v);
    const other = str(a?.other, LIMITS.text);
    const parts = [...labels, ...(other ? [other] : [])];
    lines.push(`- ${q.text} → ${parts.length ? parts.join(', ') : '(ไม่ตอบ)'}`);
  }
  return lines.join('\n');
}

export function missingRequired(ask: AskBlock, answers: AskAnswers): AskQuestion[] {
  return ask.questions.filter((q) => {
    if (!q.required) return false;
    const a = answers[q.id];
    return !(a?.values?.length || str(a?.other, 1));
  });
}

export function formatPlanDecision(plan: PlanBlock, { approved, choices = {}, note = '' }: PlanDecisionInput): string {
  const lines = [approved ? 'อนุมัติแผน ✓' : 'ขอแก้แผน'];
  for (const d of plan.decisions) {
    const picked = choices[d.id] || [];
    const labels = picked.map((v) => d.options.find((o) => o.value === v)?.label || v);
    lines.push(`- ${d.text} → ${labels.length ? labels.join(', ') : '(ไม่เลือก)'}`);
  }
  const n = str(note, 800);
  if (n) lines.push(`หมายเหตุ: ${n}`);
  if (approved) lines.push('ไปขั้นถัดไปได้');
  return lines.join('\n');
}

export function formatCanvasDecision(
  canvas: CanvasBlock,
  { approved, picked = [], note = '' }: CanvasDecisionInput
): string {
  const lines = [approved ? 'Mock-up ใช้ได้ ✓' : 'ขอแก้ mock-up'];
  if (picked.length)
    lines.push(
      `ฟีเจอร์ที่ขอเพิ่ม: ${picked.map((v) => canvas.suggestions.find((s) => s.value === v)?.label || v).join(', ')}`
    );
  const n = str(note, 800);
  if (n) lines.push(`หมายเหตุ: ${n}`);
  return lines.join('\n');
}

// ---- the prompts that drive each phase ----

const ASK_EXAMPLE =
  '```mochi-ask\n{"title":"ขอถามก่อนเริ่ม","questions":[{"id":"goal","text":"เป้าหมายหลักคืออะไร","type":"choice","options":[{"value":"a","label":"..."},{"value":"b","label":"..."}]},{"id":"extra","text":"มีข้อจำกัดอื่นไหม","type":"text","required":false}]}\n```';
const PLAN_EXAMPLE =
  '```mochi-plan\n{"title":"แผน","summary":"...","steps":["ขั้นที่ 1 ...","ขั้นที่ 2 ..."],"decisions":[{"id":"lib","text":"เลือกไลบรารี","type":"choice","options":[{"value":"x","label":"X (แนะนำ)","recommended":true},{"value":"y","label":"Y"}]},{"id":"extra","text":"ฟีเจอร์เสริม","type":"checkbox","options":[{"value":"e1","label":"..."}]}],"docs":[{"path":"FEATURE.md","change":"เพิ่มฟีเจอร์"}],"risks":["..."]}\n```';
const CANVAS_EXAMPLE =
  '```mochi-canvas\n{"title":"Mock-up","pages":[{"name":"หน้าหลัก","state":"ปกติ","html":"<div>...HTML+CSS ล้วน ไม่มี script ไม่มีรูปจากเว็บ...</div>"},{"name":"หน้าหลัก","state":"ว่าง","html":"<div>...</div>"}],"suggestions":[{"value":"s1","label":"ฟีเจอร์ที่แนะนำเพิ่ม"}]}\n```';

const HEAD = 'อ่าน AGENTS.md, WORKFLOW.md และ SECURITY.md ในโปรเจกต์ก่อน (ถ้ามี) ตอบเป็นภาษาไทย';

export function phasePrompt(phase: number, { title = '', note = '' }: { title?: string; note?: string } = {}): string {
  const p = PHASES.find((x) => x.id === phase) || PHASES[0];
  const head = `[Playbook ขั้นที่ ${p.id}/6 · ${p.title}]${title ? `\nฟีเจอร์: ${title}` : ''}\n${HEAD}\nเป้าหมายของขั้นนี้: ${p.goal}`;
  const extra = note ? `\nหมายเหตุจากผู้ใช้: ${str(note, 800)}` : '';
  switch (p.id) {
    case 1:
      return `${head}${extra}\nทำตาม WORKFLOW.md ขั้นที่ 1: อ่านเอกสารโปรเจกต์ก่อนถาม ห้ามถามสิ่งที่เอกสารตอบแล้ว แล้วถามผู้ใช้ด้วยบล็อก mochi-ask ไม่เกิน 4 ข้อต่อรอบและไม่เกิน 3 รอบ เฉพาะสิ่งที่เปลี่ยนผลงานจริง เน้นตัวเลือก (type choice/multi) พร้อมข้อแนะนำ ทำตาม skill requirements-clarify (ใช้ use_skill ถ้ามีในรายการเครื่องมือ) เมื่อพอแล้วให้สรุปเป็น brief (เป้าหมาย ขอบเขต non-goals ข้อจำกัด เกณฑ์สำเร็จแบบ Given/When/Then ความเสี่ยง สมมติฐาน) ให้ผู้ใช้ยืนยัน แล้วบอกให้กดไปขั้นถัดไป ห้ามแก้ไฟล์\nรูปแบบบล็อก:\n${ASK_EXAMPLE}`;
    case 2:
      return `${head}${extra}\nทำตาม WORKFLOW.md ขั้นที่ 2: ร่างแผนด้วยบล็อก mochi-plan (ขั้นตอนเรียง server ก่อนหน้าบ้าน โครงโฟลเดอร์ตาม CODE_STYLE.md เอกสารที่จะอัปเดต ความเสี่ยง แผนเทสครบ: ปกติ ผิดพลาด error/not found speed&performance security) การตัดสินใจของผู้ใช้ให้เป็น decisions แบบ choice หรือ checkbox ห้ามแก้ไฟล์จนกว่าผู้ใช้กดอนุมัติ\nรูปแบบบล็อก:\n${PLAN_EXAMPLE}`;
    case 3:
      return `${head}${extra}\nทำตาม WORKFLOW.md ขั้นที่ 3 และ DESIGN.md: ทำ mock-up ด้วยบล็อก mochi-canvas ให้ครบทุกหน้าและทุกสถานะ (ปกติ ว่าง โหลด ผิดพลาด ไม่พบข้อมูล) เริ่มจากโครงขาวดำสะอาดตา ใช้ HTML+CSS ล้วน (ไม่มี script ไม่มี form ไม่ดึงรูปหรือฟอนต์จากเว็บ) ใส่ suggestions เป็นฟีเจอร์ที่แนะนำเพิ่มพร้อมเหตุผลใน label ห้ามแก้ไฟล์โปรเจกต์\nรูปแบบบล็อก:\n${CANVAS_EXAMPLE}`;
    case 4:
      return `${head}${extra}\nทำตาม WORKFLOW.md ขั้นที่ 4: อัปเดตเฉพาะไฟล์ .md ที่เกี่ยวข้อง (FEATURE, ROADMAP, ARCHITECTURE ส่วนที่จะเปลี่ยน, DESIGN, AGENTS ถ้าโครงหรือกฎเปลี่ยน, CHANGELOG ใน Unreleased) ให้ตรงกับแผนและ mock-up ที่อนุมัติแล้ว ถ้าไฟล์ใดไม่มีให้สร้างจากแม่แบบ แล้วสรุปว่าแก้ไฟล์ไหนบ้าง ห้ามแตะโค้ด`;
    case 5:
      return `${head}${extra}\nทำตาม WORKFLOW.md ขั้นที่ 5 และ SECURITY.md: (1) server ก่อน ตามลำดับ types → validation → repositories → services → ชั้นเชื่อมต่อ (2) เขียน unit/e2e ให้ครบ: ปกติ ผิดพลาด error/not found speed&performance security ติดแท็กในชื่อเทส จนผ่าน (3) บันทึก business data flow ลง ARCHITECTURE.md (ยาวให้แยกไป docs/) (4) จัดระเบียบ feature/โฟลเดอร์ (5) แล้วจึงทำหน้าบ้าน components → pages → context/store ตาม CODE_STYLE.md (ไม่ใช้ any, comment ด้วย /* */ เฉพาะ logic ซับซ้อน) (6) format ด้วย Prettier, รัน lint/typecheck/test ให้ผ่านทุกขั้นย่อย รายงานความคืบหน้าเป็นช่วงๆ`;
    default:
      return `${head}${extra}\nทำตาม WORKFLOW.md ขั้นที่ 6: สรุปรายงานท้ายงาน ได้แก่ ฟีเจอร์ที่ทำ การไหลของข้อมูลทางธุรกิจ (ลิงก์ ARCHITECTURE.md/docs) ผลของ gate และจำนวนเทสต่อกลุ่ม สิ่งที่ยังไม่ได้ทำหรือความเสี่ยง การตัดสินใจที่ผู้ใช้ควรรู้ และขั้นถัดไป แล้วอัปเดต CHANGELOG.md และ ROADMAP.md`;
  }
}

// ---- Playbook state per chat (plain data so it can be saved in settings) ----

export function startPlaybook(title: unknown, now = Date.now()): PlaybookState {
  return { phase: 1, title: str(title, 120), startedAt: now, done: [] };
}

export function normalizePlaybook(raw: unknown): PlaybookState | null {
  if (!isRecord(raw)) return null;
  const phase = Number(raw.phase);
  if (!Number.isInteger(phase) || phase < 1 || phase > 6) return null;
  return {
    phase,
    title: str(raw.title, 120),
    startedAt: Number(raw.startedAt) || 0,
    done: (Array.isArray(raw.done) ? (raw.done as unknown[]) : []).filter(
      (n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 6
    )
  };
}

export function advance(pb: PlaybookState): AdvancedPlaybookState {
  const done = [...new Set([...pb.done, pb.phase])].sort((a, b) => a - b);
  return { ...pb, done, phase: Math.min(6, pb.phase + 1), finished: pb.phase >= 6 };
}

export function goTo(pb: PlaybookState, phase: number): PlaybookState {
  return PHASES.some((p) => p.id === phase) ? { ...pb, phase } : pb;
}

// The Playbook map is stored per chat; keep it small.
export function normalizePlaybookMap(raw: unknown): Record<string, PlaybookState> {
  const out: Record<string, PlaybookState> = {};
  if (!isRecord(raw)) return out;
  for (const [id, v] of Object.entries(raw).slice(0, 200)) {
    const pb = normalizePlaybook(v);
    if (pb && /^[\w-]{1,64}$/.test(id)) out[id] = pb;
  }
  return out;
}
