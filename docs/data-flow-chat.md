# การไหลของข้อมูล: ส่งข้อความหาโมเดล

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

**กรณีล้มเหลว:** โฟลเดอร์ไม่พบ/ไม่มีสิทธิ์ → ข้อความผิดพลาดชัดเจน ไม่เรียก CLI; CLI ไม่ตอบหรือหมดเวลา → ข้อความ "ไม่มีคำตอบ" และนับเป็นงานล้มเหลว (ไม่ให้ XP, ตั้ง `lastFailed` เพื่อให้รางวัลเมื่อกลับมาทำสำเร็จ); ผู้ใช้กดยกเลิก → โพรเซสถูกฆ่า
**ความปลอดภัย:** ขอบเขตโปรเจกต์/scope, โหมด Ask ไม่แก้ไฟล์, ย้อนกลับได้ทุกการแก้ไข ดู [SECURITY.md](../SECURITY.md)
