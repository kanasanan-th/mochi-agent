# การไหลของข้อมูล: Playbook

**ผู้เริ่ม:** ผู้ใช้กดปุ่ม Playbook ใน Mochi → "เริ่ม Playbook ใหม่"

1. หน้าเว็บสร้างสถานะ Playbook ของแชทนี้ (`startPlaybook`: ขั้น 1/6 พร้อมชื่อฟีเจอร์) เก็บใน `settings.playbook` ตาม id ของแชท
2. ส่งคำสั่งของขั้นปัจจุบัน (`phasePrompt`) เป็นข้อความหา CLI ซึ่งสั่งให้อ่าน AGENTS.md / WORKFLOW.md / SECURITY.md ก่อน
3. โมเดลตอบพร้อมบล็อก: ขั้น 1 `mochi-ask`, ขั้น 2 `mochi-plan`, ขั้น 3 `mochi-canvas`
4. หน้าเว็บ parse บล็อกเป็น JSON → ตรวจ schema (`logic/playbook.ts`) → วาด widget (`components/playbook-ui.js`) บล็อกที่ไม่ผ่านแสดงเป็นโค้ดพร้อมหมายเหตุ
5. ผู้ใช้กดตอบ → `formatAnswers` / `formatPlanDecision` / `formatCanvasDecision` แปลงเป็นข้อความธรรมดาและส่งเป็นข้อความถัดไป widget ถูกล็อก (ตอบได้เฉพาะคำตอบล่าสุด)
6. **อนุมัติแผน (ขั้น 2) หรือ mock-up (ขั้น 3)** → Playbook เลื่อนไปขั้นถัดไปและแนบคำสั่งของขั้นนั้นในข้อความเดียวกัน ขั้น 4-6 ผู้ใช้กดเมนูเพื่อส่งคำสั่งต่อ
7. **สร้างเอกสารโปรเจกต์:** เมนู → IPC `playbook:scaffold-docs` → `scaffold.service.ts` เขียนไฟล์ที่ยังไม่มีจากแม่แบบ (AGENTS.md, WORKFLOW.md, ... และ CLAUDE.md/GEMINI.md ที่ชี้ไป AGENTS.md) ไม่เขียนทับของเดิม

**กรณีล้มเหลว:** JSON เสีย/เกินขนาด → แสดงเป็นโค้ดพร้อมข้อความว่าแสดงไม่ได้; ยังไม่เลือกโปรเจกต์ → แจ้งให้เลือกก่อน; Mochi กำลังทำงาน → ขอให้รอ ไม่ทิ้งคำตอบ; link ที่ชี้ออกนอกโปรเจกต์ตอนสร้างเอกสาร → ปฏิเสธ
**ความปลอดภัย:** ผลโมเดลเป็นข้อมูล ตรวจ schema ก่อนวาด เขียนด้วย `textContent`; mock-up HTML ถูกกรองและแสดงใน iframe sandbox ที่ไม่มี script/เครือข่าย (SECURITY.md: LLM05)
