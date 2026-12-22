/* The six steps and the instructions the agent gets for each, used by the Playbook (page) and by main. Pure. */
export interface PhaseInfo {
  id: number;
  key: string;
  title: string;
  short: string;
  goal: string;
}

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
  const extra = note ? `\nหมายเหตุจากผู้ใช้: ${note.replace(/\s+/g, ' ').trim().slice(0, 800)}` : '';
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
