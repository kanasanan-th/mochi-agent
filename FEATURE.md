# FEATURE.md

รายการฟีเจอร์ของ Mochi พร้อมสถานะ ปรับปรุงเมื่อเริ่มและเมื่อปิดงาน (ดู [WORKFLOW.md](WORKFLOW.md))

สถานะ: `planned` (วางแผน) · `in-progress` (กำลังทำ) · `done` (เสร็จและมีเทส) · `dropped` (ยกเลิก)

## ฟีเจอร์

| ฟีเจอร์ | สถานะ | คำอธิบาย | เกณฑ์สำเร็จ |
| --- | --- | --- | --- |
| แชทกับ CLI ของ Agent | done | ส่งงานหา Claude Code/Codex/Ollama พร้อมไฟล์แนบ, โหมด Ask/Edit, effort | เทส `cli-runner`; Ask ไม่แก้ไฟล์ |
| ขอบเขตโปรเจกต์และ scope | done | Agent ทำงานเฉพาะโฟลเดอร์ที่เลือก | เทส `snapshots` และ e2e `workspace` (พาธออกนอกโปรเจกต์ถูกปฏิเสธ) |
| Snapshot / diff / undo | done | ดูและย้อนการแก้ไขของ Agent | เทส `snapshots` |
| นโยบายต่อโปรเจกต์ | done | `.mochi/policy.json`: ไฟล์ห้ามแก้ (ย้อนอัตโนมัติ), คำสั่งห้ามรัน, บังคับสาขาแยก | เทส `policy` และ e2e `worktree` |
| ภาพหน้าจอเคสที่ล้มส่งให้ Agent | done | `run_test` ที่ล้มแนบภาพ ≤3 ภาพ (ย่อแล้ว) เมื่อผู้ใช้อนุญาตทุกครั้ง; ปุ่ม Screenshot ในแผง Playwright | เทส `pw-screenshots`, `pw-mcp-bridge` |
| ติดตั้ง dependency ในโฟลเดอร์งาน และประตูตรวจก่อน Commit | done | ติดตั้งจาก lockfile (ปิด install script เป็นค่าเริ่มต้น), `requireChecks` ต้องผ่านบนไฟล์ชุดเดียวกันก่อน Commit, สคริปต์ที่งานแก้ไม่ถูกเชื่อถือ | เทส `worktree-setup`, `job-checks`, `policy` และ e2e `worktree` |
| งาน Edit ในสาขาแยก (worktree) + commit/push | done | แต่ละงานมีสาขาและโฟลเดอร์ของตัวเอง, commit เฉพาะไฟล์ที่เลือก, push, ลิงก์หน้า PR, ทิ้งงาน | เทส `git-worktree` และ e2e `worktree` |
| ผู้ช่วยแบบอ่านอย่างเดียว (Sub Agent) | in-progress | Agent หลักเสนอผู้ช่วย ≤3 ตัว ผู้ใช้อนุญาตทุกครั้ง Mochi ตรวจผลก่อนรวม และมีปุ่ม “ทำอะไรต่อ” (เฉพาะ `agy`) | เทส `helpers-validation`, `helpers-flow`; ไฟล์ในโปรเจกต์ไม่เปลี่ยน |
| บันทึกของแชท (สรุปประวัติอัตโนมัติ) | done | Agent จำข้อตกลงได้เมื่อแชทยาว โดยไม่เรียกโมเดลเพิ่ม ดู แก้ และล้างได้ในการ์ด Context | เทส `chat-notes` และ e2e `chat-notes`; ถามเรื่องที่ตกลงไว้ 20 ข้อความก่อนแล้วตอบถูก |
| Memory ข้ามแชท | done | จำสิ่งที่ผู้ใช้บอกเอง ลบได้ (`/memory`) | เทส `database`, `cli-runner` |
| ภาพหน้าจอเป็น context | done | แคปจอ/วางรูปเป็นไฟล์แนบ (Ctrl+Alt+S) | เทส `capture` |
| สไลม์ 3 มิติและฉากต่อสู้ | done | สไลม์โปร่งแสง, มอนสเตอร์ 5 ชนิด, พื้นป่า, intro วาร์ป | ตรวจใน sandbox + e2e `system` |
| เอฟเฟกต์สกิล (VFX) | done | fireball, slime bullet, black hole, lightning, ice shards + สกิลเดิม | ตรวจใน sandbox (Battle Lab) |
| ระบบ RPG: เลเวล ภารกิจ สตรีค | done | XP, rank, ปลดล็อกสกิลและของตกแต่ง | เทส `progression` |
| Achievement และตำรามอนสเตอร์ | done | 46 รายการ, หน้า Achievements, แจ้งเตือนตอนปลดล็อก | เทส `achievements` |
| Companion (ผู้ช่วยตอนว่าง) | done | แนะนำเรื่อง git, พักสายตา, ภารกิจ, error ในคลิปบอร์ด (opt-in) | เทส `companion*`, `git-insights` |
| ท่าตอนว่าง ซ้อมสกิล ของกิน | done | fidget 4 ท่า, ซ้อมกับเป้าฝึก, ของกิน 4 ชนิด | ตรวจใน sandbox |
| Skills ของโปรเจกต์ | done | project-map, plan-build-verify, test-matrix, doc-workflow, ui-ux-design, design-check, doc-check | `npm run skills:validate` + เทส |
| Lint/format gate และ CI | in-progress | ESLint + Prettier + GitHub Actions | CI ผ่านบน push |
| เตือนให้อัปเดตเอกสาร | done | หลัง Agent แก้โค้ด แสดงเอกสารที่พูดถึงไฟล์ที่ถูกลบหรือแก้มาก และ CHANGELOG ที่ยังไม่มีรายการ พร้อมปุ่มให้ Agent อัปเดต | เทส `doc-hints` และ e2e `doc-hints` |
| ทำตามขั้นตอน | done | สวิตช์ต่อโปรเจกต์: ถาม → แผน → mock-up → เอกสาร → implement → สรุป; แก้โค้ดได้เฉพาะขั้น implement, ตรวจเอกสารเริ่มต้น, งานเล็กข้ามได้เมื่อผู้ใช้กด | เทส `steps` และ e2e `steps`; สั่งแก้โค้ดในขั้น 1-3 แล้วไฟล์ไม่เปลี่ยน |
| ปุ่ม “ทำอะไรต่อ” ใต้คำตอบ | done | เมื่อจบงานและมีทางไปต่อ Agent เสนอ 2–3 ปุ่ม กดแล้วส่งข้อความบนปุ่มเป็นข้อความของผู้ใช้; ไม่แสดงเมื่อมีคำถาม แผน หรือ mock-up รออยู่ และซ่อนเมื่อคุยต่อแล้ว | เทส `next-steps` และ e2e `next-steps` |
| Playbook | in-progress | ปุ่ม Playbook, ถาม/แผน/mock-up เป็น widget, สร้างเอกสารโปรเจกต์ | เทส `playbook*`; ตรวจ UI ใน browser |
| แอนิเมชันเปิด/ปิดแชทแบบ wobbly | done | แชทเด้งออกจากสไลม์และถูกดูดกลับ | เทส `wobbly` + e2e `ui` |
| เทส e2e ใน Electron จริง | in-progress | Playwright เปิดแอปจริงด้วยข้อมูลชั่วคราว + CLI ปลอม | `npm run test:e2e` ผ่าน 34 ข้อ; ยังไม่ครอบภาพของสกิล VFX รายตัว, tray, CI |
| `@` อ้างอิงไฟล์/โฟลเดอร์ และสีของ `/คำสั่ง` `@พาธ` ในช่องพิมพ์ | done | พิมพ์ `@` เลือกไฟล์/โฟลเดอร์ในขอบเขตโปรเจกต์ (ส่งเป็น path) และช่องพิมพ์ใส่สีตามชนิด (skill, command, ไฟล์, โฟลเดอร์, ไม่พบ) | เทส `workspace-files`, `mentions`, `input-tokens`; e2e `mention` (ยังไม่ได้รัน) |
| Context และ usage ในแถบล่าง | done | วงแหวน % ที่แถบล่างเปิดการ์ด: context ที่ใช้ต่อหน้าต่างของโมเดลหลังคำตอบล่าสุด, token/ค่าใช้จ่ายของแชทนี้และวันนี้ (Claude Code รายงานให้; โควตา 5 ชั่วโมง/รายสัปดาห์ไม่มี CLI ใดเปิดให้ จึงไม่แสดง) | เทส `usage` |
| Git branch ในแถบล่าง | done | แสดง branch ปัจจุบันและสลับไป branch ในเครื่องที่มีอยู่ (`git switch` ธรรมดา git ปฏิเสธเองเมื่อไฟล์ที่แก้จะถูกทับ ไม่สร้าง/ลบ/บังคับ) | เทส `git-branches` |
| ไอคอนแอป | done | ไอคอนสไลม์ของ Mochi ที่หน้าต่าง, tray และตัวติดตั้ง สร้างใหม่ได้ด้วย `npm run icons` | เทส `app-icon` |
| Settings (ปุ่มที่หัวแชท) | done | ธีม Dark/Light/Midnight/Auto, สี accent 5 สี, ขนาดตัวอักษรแชท, ความทึบของแชท, ลดแอนิเมชัน; ไอคอนบน taskbar, เปิดพร้อม Windows, เริ่มแบบซ่อน, always on top; เสียงและระดับเสียง; เปลี่ยน hotkey (ตรวจรูปแบบ ชนกัน และคืนค่าเดิมถ้าระบบปฏิเสธ) | เทส `prefs`, `prefs-service`, `hotkey-capture`, `themes`, `settings-wiring` |
| Activity ใต้คำตอบ | done | ปุ่มพับไว้ใต้คำตอบแต่ละครั้ง: tool/skill/MCP/คำสั่งที่เรียก (Claude, agy, Codex), ไฟล์ที่แก้, log ของ job | เทส `stream-parser`, `activity`, `database`; e2e `ui` (ยังไม่ได้รัน) |
| Productivity Companion (Focus) | done | Pomodoro timer (25/5/15), Focus Mode (เงียบ companion + แสดงตัวจับเวลามินิ), Tasks & Daily Goals (+XP ครั้งแรกที่เสร็จ), Daily Habits (เช็กอินรายวัน +10 XP วันละครั้ง, สตรีค, จุด 7 วัน), Timed Reminders (15/30/60m แจ้งเตือนพร้อมเสียงกระดิ่งและสไลม์เด้ง), Quick Notes, สถิติ 7 วัน, คำสั่ง `/focus`, เสียงกระดิ่ง + ท่า stretch ตอนจบ | เทส `productivity`, `pomodoro` |
| Personality & Memory/Privacy Panel | done | เลือกบุคลิกสไลม์ 4 แบบ (Calm/Playful/Coach/Minimal) ใน Settings + หน้าควบคุม Memory & Privacy (เปิด/ปิด, ค้นหา, ลบรายรายการ/ทั้งหมด, สวิตช์ clipboard watcher พร้อมป้ายแจ้งสถานะบนหัวแชทเมื่อเปิดอยู่) | เทส `personality`, `prefs` |
| Slime Elemental Skins & Quick Care | done | เปลี่ยนสีเจลสไลม์ 5 ธาตุปลดล็อกตามเลเวล (Aqua Lv.1 ต้นแบบเดิมไม่แก้โมเดล/shader, Forest Lv.3, Ember Lv.6, Sakura Lv.10, Void Lv.15) + ปุ่ม Quick Care (Pet, Berry, Crystal) ใน Profile Card | เทส `slime-skins`, `progression` |
| Opt-in Meeting Auto-Quiet (Windows) | done | ตรวจชื่อหน้าต่าง Zoom/Teams/Meet/Webex/Slack Huddle/Discord Call ในเครื่องเฉพาะเมื่อผู้ใช้เปิดเองใน Settings → Memory & Privacy (ไม่เก็บ/ไม่ส่งชื่อหน้าต่าง, แสดงป้ายแจ้งสถานะบนหัวแชท) เพื่อให้สไลม์เงียบอัตโนมัติระหว่างประชุม | เทส `active-app` |
| IDE File Viewer & Built-in Browser (ฝั่งขวา) | done | คลิกลิงก์ไฟล์ในแชทเปิดดูใน Right Inspector แบบ VS Code (หลายแท็บ, เลขบรรทัด, ไฮไลต์ `#L10-L20`, กันไฟล์ secret/binary/นอกโปรเจกต์) และคลิกลิงก์เว็บเปิดใน Built-in Browser (`<webview>` แยก sandbox, อนุญาตเฉพาะ `http`/`https`, แถบ URL + ปุ่มเปิดภายนอก) | เทส `ux-fixes` |
| Playwright Testing, Auth Profiles & Video Replay | done | แท็บ Playwright Tests ใน Right Inspector: ซิงก์ไฟล์เทสของโปรเจกต์ (`package.json`, `test/e2e/`, `*.spec.ts`), รองรับ Web & Electron, Auth Profile แบบ Human-in-the-Loop (เข้ารหัส `storageState` ด้วย `safeStorage` ใน `userData`) และ Env Setup, เรนเดอร์วิดีโอ `.webm` พร้อมตัวเล่น Video Replay และเปิดเป้าหมายเว็บใน Built-in Browser, ไทม์ไลน์ความคืบหน้าของการรัน (เสร็จอะไรตอนไหน) และ MCP `mochi-playwright` ให้ Agent เทสเฉพาะฟีเจอร์ (รันทั้งชุดต้องขออนุญาตผู้ใช้) | เทส `playwright-validation`, `playwright-auth-store`, `playwright-runner`, `playwright-logic`, `pw-mcp-bridge` |
| คำสั่งเสียง | dropped | Windows ไม่รองรับภาษาไทยในตัวรู้จำเสียง | - |
| MCP server ของ project-map | planned | ให้ CLI เรียกแผนที่โปรเจกต์/กฎได้โดยตรง | ดู ROADMAP.md |

## แม่แบบสำหรับฟีเจอร์ใหม่

```
### {{ชื่อฟีเจอร์}}
- เป้าหมาย / ผู้ใช้:
- ขอบเขต (in scope):
- ไม่ทำ (non-goals):
- ข้อมูลที่เกี่ยวข้อง:
- หน้าจอ: (ลิงก์ mock-up ใน DESIGN.md)
- เกณฑ์สำเร็จ:
- ความเสี่ยง/ความปลอดภัย:
- เอกสารที่เกี่ยวข้อง: (ARCHITECTURE.md, docs/)
```
