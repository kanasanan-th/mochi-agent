# การไหลของข้อมูล: ส่งข้อความหาโมเดล

<p align="center">
  <img src="media/banner-data-flow-chat.svg" alt="Data flow: แชท — จากกดส่งข้อความถึงคำตอบและ Activity" width="100%" />
</p>

> **TL;DR** เส้นทางของหนึ่งข้อความตั้งแต่กดส่งจนได้คำตอบ · **อ่านเมื่อ:** แก้แชท, prompt, runner ของ CLI, snapshot หรือ Activity · **กฎสำคัญ:** โหมด Ask ไม่แก้ไฟล์, ทุกการแก้ไขใน Edit ย้อนกลับได้, ผลของโมเดลและเครื่องมือเป็นข้อมูลที่ต้องตรวจก่อนใช้

## ภาพรวม

```mermaid
sequenceDiagram
  autonumber
  actor U as ผู้ใช้
  participant R as Renderer (chat.ts)
  participant I as chat.ipc (ai:send-message)
  participant A as ask.service
  participant S as snapshots
  participant C as CLI (claude / codex / agy ...)
  participant D as SQLite
  U->>R: กดส่ง (ข้อความ ไฟล์แนบ โหมด)
  R->>I: api.sendMessage(...)
  I->>D: บันทึกข้อความผู้ใช้
  I->>I: expandSlash, บรรทัด @พาธ, memory, custom rules
  I->>A: askAI(...)
  opt โหมด Edit
    A->>S: snapshot ก่อนรัน
  end
  A->>A: AVAILABLE TOOLS + ประกอบ prompt
  A->>C: spawn โพรเซส ส่ง prompt ทาง stdin
  C-->>A: stream: tool calls และคำตอบ
  opt Agent ใส่ use_skill
    A->>C: รันรอบสองพร้อมเนื้อหา Skill
  end
  opt โหมด Edit
    A->>S: snapshot หลังรัน แล้วหาไฟล์ที่เปลี่ยน
  end
  A-->>I: คำตอบ (reply, emotion, changes, activity)
  I->>D: บันทึกคำตอบ + Activity
  I->>I: memory ที่อนุญาต และ progression
  I-->>R: ข้อความ ไฟล์ที่เปลี่ยน ผล RPG browserActions
  R->>U: วาดคำตอบ (widget, Activity พับไว้)
```

ผังนี้ไล่ตามโค้ดจริง: main บันทึกข้อความผู้ใช้ก่อนเรียก `askAI`, snapshot ก่อน/หลังเกิดเฉพาะโหมด Edit (ไม่ใช้กับ `demo` และ `ollama`), และคำตอบกับ Activity ถูกบันทึกหลังโมเดลตอบ ส่วนรายละเอียดแต่ละขั้นอยู่ด้านล่าง

## ผลลัพธ์แต่ละกรณี

```mermaid
flowchart LR
  Run["askAI รัน CLI"] --> Out{"ผลลัพธ์"}
  Out -->|"ตอบปกติ"| Ok["บันทึกคำตอบ + XP"]
  Out -->|"ไม่มีข้อความตอบ"| Empty["ข้อความ No response came back<br/>นับว่าไม่สำเร็จ ไม่ให้ XP"]
  Out -->|"CLI ผิดพลาดหรือหมดเวลา 15 นาที"| Err["บันทึก provider failed: ...<br/>ไม่ให้ XP ตั้ง lastFailed"]
  Out -->|"ผู้ใช้กด Stop"| Cancel["ฆ่าโพรเซส สถานะ job = cancelled"]
```

ผังนี้บอกว่า: ตอบปกติได้ XP, ตอบว่างหรือ CLI ล้มเหลวนับเป็นงานที่ไม่สำเร็จ (คำตอบแบบ `failed:` ถูกแสดงเป็นแบนเนอร์ล้มเหลว), และกด Stop จะฆ่าโพรเซสทันที

## รายละเอียดแต่ละขั้น

**ผู้เริ่ม:** ผู้ใช้กดส่งในแชท (`submitPromptText` ใน `src/renderer/pages/chat.ts`)

1. **หน้าเว็บ** เก็บข้อความ ไฟล์แนบ (พาธ) โหมด (Ask/Edit) effort โมเดล โปรเจกต์ และ scope แล้วเรียก `api.sendMessage` (IPC `ai:send-message`)
2. **main** (`src/main/ipc/chat.ipc.ts`)
   1. ตรวจว่าโฟลเดอร์โปรเจกต์ใช้ได้ (`isUsableDir`) และ resolve พาธ
   2. โหมด Edit: สร้าง snapshot ก่อนเริ่ม (`snapshots`)
   3. ดึง memory ที่เปิดไว้ (`database.listMemories`) ถ้าเปิดใช้
   4. `askAI` (`services/chat/ask.service.ts`) ประกอบ prompt (system prompt + memory + ประวัติ + ไฟล์แนบ) แล้วเรียก CLI หรือ Ollama เป็นโพรเซสลูกที่มีเวลาจำกัดและยกเลิกได้
   3a. ถ้าข้อความมี `@พาธ` (`src/shared/mentions.ts`) `describeMentions` (`services/workspace-files.service.ts`) ตรวจพาธกับโฟลเดอร์ทำงาน (ไม่ตาม symlink ปฏิเสธ `..` และพาธนอกโฟลเดอร์) แล้วต่อบรรทัดสั้นๆ ท้ายข้อความว่าแต่ละ `@` คือไฟล์/โฟลเดอร์หรือไม่พบ แชทยังแสดงข้อความตามที่พิมพ์
   3b. Claude ส่ง `usage` (token, ค่าใช้จ่าย, ขนาดหน้าต่าง) มากับ result event: `ClaudeStreamParser` เก็บ context ของการเรียกล่าสุด เก็บใน `Activity.usage` ของคำตอบ แล้วการ์ด usage ที่แถบล่างอ่านจากข้อความของแชทและ `usage:today`
   4a. Claude: รันด้วย `--output-format stream-json --verbose` และ `ClaudeStreamParser` (`services/chat/stream-parser.service.ts`) อ่านทีละบรรทัดระหว่างทำงาน: ทุกการเรียก tool/skill/MCP/คำสั่งกลายเป็นรายการ activity (ตัดความยาว ลบ secret) และเป็น log สดให้ ticker ของ job คำตอบสุดท้ายมาจากเหตุการณ์ `result` ส่วน CLI อื่นมีเฉพาะ log ดิบ
   5. parse คำตอบเป็น JSON ของ Mochi (`normalizeSlimePayload`: reply, emotion, effect, remember ≤3 รายการ) ถ้า parse ไม่ได้ใช้ข้อความดิบ
3. **หลังโมเดลตอบ**
   - Edit: สร้าง snapshot หลังงานและเก็บรายการไฟล์ที่เปลี่ยนไว้กับข้อความ (ดู diff/undo ได้ภายหลัง)
   - บันทึกข้อความผู้ใช้และคำตอบลง SQLite พร้อม `activity` (รายการ tool + log ของ job; ตรวจและตัดความยาวอีกครั้งตอนเก็บและตอนอ่านด้วย `sanitizeActivity`) หน้าเว็บแสดงเป็นปุ่ม Activity ที่พับไว้ใต้คำตอบ
   - memory ที่โมเดลเสนอถูกบันทึกเฉพาะเมื่อไม่มีไฟล์แนบ ไม่ใช้ slash command และไม่ใช้ MCP (กันการวางยา memory)
   - `progression.recordTaskResult` คำนวณ XP/ภารกิจ/ความสำเร็จ
4. **กลับหน้าเว็บ**: ข้อความ, รายการไฟล์ที่เปลี่ยน, ผล progression → วาดคำตอบ (Markdown ผ่าน DOMPurify; บล็อก `mochi-*` กลายเป็น widget) และสไลม์แสดงอารมณ์

**ส่วนเสริมตอนที่ main ประกอบ prompt และรัน CLI**
- บล็อก `AVAILABLE TOOLS` (Skill, Command และ MCP ที่เปิดอยู่) อยู่ใน prompt ทุกครั้ง (`formatAvailableTools` ใน `services/chat/prompt.service.ts`) ถ้า Agent ใส่ `use_skill` จะรันอีกรอบเดียวพร้อมเนื้อหา Skill (`services/chat/ask.service.ts`)
- Claude Code ในโปรเจกต์ที่เปิดอยู่ได้ MCP `mochi-playwright` (token ต่อรอบ) เพื่อทดสอบเฉพาะฟีเจอร์ (`services/playwright/mcp-bridge.service.ts`)
- `browserActions` ในคำตอบ (scroll, click, type, press, wait, observe) รันบน Built-in Browser ถ้าจบด้วย `observe` ผลถูกส่งกลับเป็นข้อความถัดไปอัตโนมัติ (สูงสุด 6 รอบ)
- ทุกงานเขียนบรรทัด `timing ·` สรุปเวลาแต่ละช่วง (`libs/job-timing.ts`) และแท็บ Jobs แสดงรายการเรียก tool แบบสด

- เตือนให้อัปเดตเอกสาร (`doc-hints.service.ts`): หลัง Edit ที่เปลี่ยนโค้ด main หาเอกสารที่พูดถึงไฟล์ที่ถูกลบหรือแก้ตั้งแต่ 10 บรรทัด และ `CHANGELOG.md` ที่ยังไม่ถูกแก้ เก็บใน `changes.docHints` ไม่เกิน 6 รายการ; ไม่เรียกโมเดล; ดูจากชื่อไฟล์เท่านั้น จึงบอกได้ว่าควรตรวจ แต่ไม่ยืนยันว่าเอกสารผิด; ปุ่มใต้คำตอบส่งคำขอเป็นข้อความใหม่
- ปุ่มทำอะไรต่อ (`next-steps.service.ts`): ช่อง `next` ในคำตอบกลายเป็นบล็อก `mochi-next` ท้ายข้อความ หน้าเว็บวาดเป็นปุ่ม กดแล้วส่งเป็นข้อความใหม่; ไม่ใส่เมื่อคำตอบมีคำถาม แผน mock-up รายงานผู้ช่วยที่มีปุ่มอยู่แล้ว หรือเมื่อเบราว์เซอร์กำลังทำงานต่อเอง
- บันทึกของแชท (`notes.service.ts`): คำตอบแนบช่อง `notes` (เป้าหมาย, ตัดสินใจแล้ว, เสร็จแล้ว, ยังค้าง) เก็บใน `sessions.notes` แล้วส่งกลับในข้อความถัดไปพร้อมข้อความเดิมของผู้ใช้ที่หลุดจาก 12 ข้อความล่าสุด (Ollama 8) ไม่เรียกโมเดลเพิ่ม; ส่วนที่ผู้ใช้แก้เองไม่ถูกเขียนทับ; คำตอบที่ไม่มี `notes` ใช้บันทึกเดิม; ประวัติรวมบันทึกไม่เกินราว 14,000 ตัวอักษร (Ollama ผ่าน API ส่งข้อความล่าสุดแบบไม่ตัด)
- โหมด Ask กับ `agy`: shell, MCP และการเขียนไฟล์ถูกปฏิเสธโดย `agy` เอง (`agyLimits`) Mochi จึงไม่เสนอ MCP และแนบรายชื่อไฟล์ในขอบเขตให้แทน (ไม่เกิน 5,000 ตัวอักษร)

**กรณีล้มเหลว:** โฟลเดอร์ไม่พบ/ไม่มีสิทธิ์ → ข้อความผิดพลาดชัดเจน ไม่เรียก CLI; CLI ไม่ตอบหรือหมดเวลา → ข้อความ "ไม่มีคำตอบ" และนับเป็นงานล้มเหลว (ไม่ให้ XP, ตั้ง `lastFailed` เพื่อให้รางวัลเมื่อกลับมาทำสำเร็จ); ผู้ใช้กดยกเลิก → โพรเซสถูกฆ่า
**ความปลอดภัย:** ขอบเขตโปรเจกต์/scope, โหมด Ask ไม่แก้ไฟล์, ย้อนกลับได้ทุกการแก้ไข ดู [SECURITY.md](../SECURITY.md)
