# ROADMAP.md

ทิศทางของ Mochi ย้ายรายการระหว่างช่วงเมื่อแผนเปลี่ยน แล้วลงวันที่ที่ปรับปรุง

อัปเดตล่าสุด: 2026-12-16

## วิสัยทัศน์

ผู้ช่วย AI ที่ใช้ง่าย ปลอดภัย และมีชีวิตชีวา: ให้ Agent ที่ผู้ใช้มีอยู่แล้วทำงานจริงในโปรเจกต์ได้อย่างมีวินัย (วางแผน → ตรวจ → ย้อนกลับได้) โดยมีสไลม์เป็นเพื่อนที่ทำให้การทำงานไม่น่าเบื่อ

## Now (กำลังทำ)

- [ ] Playbook และเอกสารโปรเจกต์ (AGENTS/WORKFLOW/SECURITY/CODE_STYLE ...) — [FEATURE.md](FEATURE.md)
- [ ] CI บน GitHub Actions (lint, format, test, build, audit)

## Next (ถัดไป)

- [ ] Sub Agent ขั้นถัดไป: ผู้ตรวจอิสระ แล้วจึงผู้เขียนทีละตัวในสาขาแยก (ขั้นแรกแบบอ่านอย่างเดียวดู [docs/data-flow-sub-agents.md](docs/data-flow-sub-agents.md))
- [ ] Playwright Testing Phase 2–3: Multi-role switcher, Interactive Pause/Resume สำหรับ 2FA กลางทาง, Playwright MCP preset ใน Plugin Studio และ Playbook E2E template

- [ ] ขยายเทส e2e: ภาพของสกิล VFX รายตัว, tray, Playbook กับ CLI จริง (ตอนนี้ใช้ CLI ปลอม)
- [ ] ให้ CI รัน `npm run test:e2e` (ยังไม่เคยรันบน GitHub Actions)
- [ ] MCP server เล็กๆ ให้ CLI เรียก project map, กฎ code style และสรุป git
- [ ] เทสหน้าเว็บ (pages/components) ที่ยังไม่มีเทสหน่วย
- [ ] เปลี่ยนโมเดล 3D เป็นชุดที่สัญญาอนุญาตเอื้อต่อการแจกจ่าย (CC0/CC-BY) ก่อนปล่อยจริง

## Later (ภายหลัง / ไอเดีย)

- [ ] Playbook มีเทมเพลตตามชนิดงาน (แก้บั๊ก, refactor, เอกสาร)
- [ ] ตัวนับ token ก่อนส่ง และสรุปประวัติอัตโนมัติ
- [ ] สแกน secret ก่อนส่งไฟล์ให้โมเดล
- [ ] ดัชนีค้นหาเอกสารในเครื่องสำหรับเอกสารยาว
- [ ] คำสั่งเสียง (รอตัวรู้จำเสียงที่รองรับภาษาไทยในเครื่อง)

## ทำแล้ว

- [x] ขอบเขตโปรเจกต์, snapshot/undo, memory, ภาพหน้าจอเป็น context
- [x] ฉาก 3D, มอนสเตอร์ 5 ชนิด, เอฟเฟกต์สกิล, ท่าตอนว่าง และของกิน
- [x] ระบบ RPG, achievement 46 รายการ, companion
- [x] Productivity Companion (Pomodoro, Focus Mode, Tasks & Daily Goals, Daily Habits & Timed Reminders, Quick Notes, สถิติ 7 วัน, `/focus`)
- [x] Personality Presets (Calm/Playful/Coach/Minimal) + หน้า Memory & Privacy Control พร้อมป้ายแจ้งสถานะ clipboard watcher
- [x] Slime Elemental Skins (เปลี่ยนเฉพาะสีเจล 5 ธาตุปลดล็อกตามเลเวล คงสไลม์ต้นแบบเดิม) + ปุ่ม Quick Care (Pet/Berry/Crystal) ใน Profile Card
- [x] Opt-in Windows Meeting Auto-Quiet (เงียบอัตโนมัติระหว่างประชุม Zoom/Teams/Meet พร้อมป้ายแจ้งสถานะ)
- [x] Playwright Testing Phase 1 MVP (Web/Electron Runner, Auth Profiles เข้ารหัสด้วย `safeStorage`, Project Test Sync, Video Replay `.webm`, เชื่อม Built-in Browser และคำสั่ง `/test`)
- [x] Skills 4 ตัวและ lint/format gate
