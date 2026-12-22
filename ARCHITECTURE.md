# ARCHITECTURE.md

<p align="center">
  <img src="docs/media/banner-architecture.svg" alt="ARCHITECTURE: สถาปัตยกรรมและโมดูลของ Mochi" width="100%" />
</p>

> **TL;DR** สองโพรเซสของ Electron คุยกันผ่าน IPC แคบๆ: renderer แสดงผล, main ทำทุกอย่างที่แตะเครื่อง · **อ่านเมื่อ:** เพิ่มโมดูล เปลี่ยนโครงสร้าง หรือจะรู้ว่าอะไรอยู่ตรงไหน · **กฎสำคัญ:** หน้าเว็บเรียก main ผ่าน `window.slimeAPI` เท่านั้น และกฎล้วนอยู่ในไฟล์ที่ไม่แตะ DOM/Electron

สถาปัตยกรรมของ Mochi ปรับปรุงทุกครั้งที่โครงสร้างหรือการไหลของข้อมูลเปลี่ยน (ดู [WORKFLOW.md](WORKFLOW.md) ขั้นที่ 4 และ 5) รายละเอียดการไหลของข้อมูลแต่ละฟีเจอร์อยู่ใน [docs/](docs/README.md)

## ภาพรวม

แอปมี 2 โพรเซสของ Electron ที่คุยกันผ่าน IPC แคบๆ หน้าเว็บ (renderer) แสดงผลและรับคำสั่ง ส่วน main ทำทุกอย่างที่แตะเครื่อง (ไฟล์, โพรเซส CLI, ฐานข้อมูล)

```mermaid
flowchart LR
  subgraph R["Renderer (หน้าเว็บ)"]
    UI["pages / components: แชท Jobs Inspector"]
    L["logic: กฎบริสุทธิ์ (playbook, companion ...)"]
    SC["scene: three.js สไลม์และ VFX"]
  end
  PB["preload: window.slimeAPI (contextBridge)"]
  subgraph M["Main (โพรเซสหลัก)"]
    IPC["ipc/*.ipc.ts: ตรวจ input ทุกตัว"]
    SV["services: chat (ask + runners), snapshots, tools, progression, playwright"]
    RP["repositories: sessions messages settings memories"]
  end
  UI --> PB
  PB --> IPC
  IPC --> SV
  SV --> RP
  RP --> DB[("SQLite (sql.js)")]
  SV --> CLI["CLI / Ollama (โพรเซสลูก)"]
  SV --> GIT["git object store (snapshot)"]
  SV --> PW["Playwright และเบราว์เซอร์"]
  CLI -. "MCP mochi-playwright (127.0.0.1 + token)" .-> SV
  IPC -. "events: log, jobs, pw:event" .-> PB
```

ผังนี้บอกว่า: หน้าเว็บคุยกับ main ผ่าน preload เท่านั้น IPC ตรวจ input แล้วเรียก services ซึ่งเป็นผู้เดียวที่แตะ SQLite, CLI, git และ Playwright และ main ส่งเหตุการณ์ (log, งาน, ผลเทส) กลับไปหน้าเว็บ ส่วน CLI เรียกกลับเข้า main ได้ทางเดียวคือ MCP `mochi-playwright` ที่ฟังเฉพาะ `127.0.0.1` ด้วย token ต่อรอบ

ลำดับชั้นที่สร้างฟีเจอร์ (ตาม [WORKFLOW.md](WORKFLOW.md) ขั้นที่ 5) ให้แต่ละชั้นพึ่งพาชั้นก่อนหน้าเท่านั้น:

```mermaid
flowchart LR
  T["types/"] --> V["validation/"] --> RP["repositories/"] --> SV["services/"] --> IP["ipc/"] --> PB["preload"] --> UI["renderer"]
```

หลักการ: logic ที่เป็นกฎล้วนอยู่ในไฟล์ที่ไม่แตะ DOM/Electron (`logic/companion.ts`, `logic/playbook.ts`, `progression.service.ts`, `achievements.service.ts`) เพื่อให้เทสได้โดยตรง ส่วนไฟล์ที่ต่อกับโลกภายนอกเป็นชั้นบางที่เรียกกฎเหล่านั้น

## โมดูลหลัก

| โมดูล | หน้าที่ | พึ่งพา |
| --- | --- | --- |
| `src/main/index.ts` + `ipc/*.ipc.ts` | จุดเริ่ม และ IPC handler แยกตามเรื่อง (ตรวจ input ทุกตัวก่อนเรียก service) | services, repositories |
| `src/main/services/window.service.ts` | หน้าต่าง, layout, tray, hotkey, การแจ้งเตือน | electron, layout.service |
| `src/main/services/chat/*` + `cli-runner.service.ts` | สร้าง prompt (ประวัติ, memory, ไฟล์แนบ), เรียก CLI/Ollama, parse JSON ของคำตอบ, งานเบื้องหลัง | child_process, libs/process |
| `src/main/repositories/*` + `database.repository.ts` | sessions, messages, settings, memories, recent projects (SQLite) | libs/sqlite-store, sql.js |
| `src/main/services/playwright/*` (ภาพหน้าจอ) | เก็บภาพของเคสที่ล้ม (จากรายงาน JSON หรือถ่ายเองในรันตรง) แล้วให้ MCP แนบ ≤3 ภาพ ย่อแล้ว เมื่อผู้ใช้อนุญาต | Playwright |
| `src/main/services/policy.service.ts` | อ่าน `.mochi/policy.json`, ตรวจไฟล์ที่ Agent เปลี่ยนกับ `protectedPaths` แล้วย้อนกลับ, สร้างข้อความนโยบายให้ prompt | ไฟล์ในโปรเจกต์ |
| `src/main/services/worktree-setup.service.ts` | ตรวจตัวจัดการแพ็กเกจ, คำสั่งติดตั้ง/รันสคริปต์ที่คงที่, เทียบไฟล์กับ commit ฐาน, ติดตั้ง dependency ในโฟลเดอร์งาน | npm/pnpm/yarn |
| `src/main/services/job-checks.service.ts` | รัน `requireChecks`, ผูกผลกับเนื้อหาไฟล์, ประตูก่อน Commit | npm/pnpm/yarn |
| `src/main/services/git-worktree.service.ts` | สาขา+worktree ต่องาน Edit, commit เฉพาะไฟล์ที่เลือก, push สาขาของงาน, ที่อยู่หน้า PR | git |
| `src/main/services/helpers/*` + `validation/helpers.validation.ts` + `ipc/helpers.ipc.ts` + `renderer/components/helper-card.ts` | ผู้ช่วยแบบอ่านอย่างเดียว: ตรวจใบสั่งงาน, ขออนุญาต, รัน, ตรวจผล, การ์ดในแชท | chat/runners, snapshots |
| `src/main/services/snapshots.service.ts` | จดสถานะก่อน/หลังงานของ Agent, ดู diff, undo | git (object store แยก) |
| `src/main/services/progression.service.ts` / `achievements.service.ts` | XP, เลเวล, ภารกิจ, สตรีค, ความสำเร็จ, ตำรามอนสเตอร์ | ไม่มี (บริสุทธิ์) |
| `src/main/services/git-insights.service.ts` | สถานะ git แบบอ่านอย่างเดียว ให้ companion | git |
| `src/main/services/active-app.service.ts` | ตรวจหน้าต่างประชุมบน Windows แบบ opt-in (คืนเฉพาะ boolean ไม่เก็บ/ไม่ส่งชื่อหน้าต่าง) ให้ companion เงียบอัตโนมัติ | child_process (Win32) |
| `src/main/services/playbook/scaffold.service.ts` | สร้างเอกสารโปรเจกต์จากแม่แบบ ไม่เขียนทับ | fs |
| `src/main/services/workspace-files.service.ts` + `ipc/paths.ipc.ts` | ค้นและตรวจพาธไฟล์/โฟลเดอร์ในโฟลเดอร์ทำงานให้เมนู `@` และบรรทัดบอก Agent (ไม่ตาม symlink, พาธนอกขอบเขตถูกปฏิเสธ) | fs |
| `src/main/services/git-branches.service.ts` + `usage.service.ts` + `ipc/git.ipc.ts` | รายชื่อ/สลับ branch (ชื่อต้องเป็น branch ในเครื่องที่มีอยู่) และรวม token ของวัน | git, messages |
| `src/shared/prefs.ts` + `main/services/prefs.service.ts` + `window/prefs-runtime.ts` + `ipc/prefs.ipc.ts` + `renderer/pages/settings.ts` | การตั้งค่าของผู้ใช้: กฎและค่าที่อนุญาต (ใช้ร่วมสองฝั่ง), เก็บ/ตรวจ/ใช้กับหน้าต่าง tray login item และ hotkey (effects ส่งเข้ามาจึงเทสได้โดยไม่ต้องมี Electron), หน้า Settings | settings, Electron |
| `src/shared/mentions.ts` + `renderer/logic/input-tokens.ts` | กฎตัดคำ `@พาธ` และ `/คำสั่ง` ใช้ร่วมกันทั้งหน้าเว็บ (สี, เมนู) และ main | ไม่มี |
| `src/shared/types/slime-api.ts` | สัญญา `window.slimeAPI` (type เดียวที่ main และ renderer ใช้ร่วมกัน) | ไม่มี |
| `src/renderer/main.ts` + `pages/` + `components/` | UI แชท เมนู ชั้นเชื่อมทุกส่วนฝั่งหน้าเว็บ | store, logic, scene |
| `src/renderer/scene/slime3d.ts` (คลาส `SlimeScene`) + `monsters3d.ts` + `slime/` (builders, idle, battle, particles, camera-rig, animate) + `vfx/` | ฉาก 3D: สไลม์, มอนสเตอร์, พื้นป่า, เอฟเฟกต์สกิล | three.js |
| `src/renderer/logic/companion.ts` + `companion-runtime.ts` | เลือกว่าจะพูดอะไรตอนว่าง + ตัวรัน | ไม่มี / companion.ts |
| `src/renderer/logic/playbook.ts` + `components/playbook-ui.ts` | ขั้นตอน Playbook, schema ของบล็อก, ตัววาด widget | DOMPurify |
| `src/shared/types/productivity.ts` + `main/validation/productivity.validation.ts` + `main/services/productivity.service.ts` + `main/ipc/productivity.ipc.ts` + `renderer/logic/pomodoro.ts` + `renderer/pages/productivity.ts` | Productivity Companion: Pomodoro timer, Focus Mode, Tasks & Daily Goals, Quick Notes, สถิติ 7 วัน เก็บใน settings store และเชื่อม XP กับ progression | settings, progression |
| `src/shared/types/playwright.ts` + `main/validation/playwright.validation.ts` + `main/services/playwright/*` + `main/ipc/playwright.ipc.ts` + `renderer/logic/playwright.ts` + `renderer/components/playwright-panel.ts` + `main/services/playwright/mcp-bridge.service.ts` | Playwright Testing: ตรวจ browser runtime, ซิงก์ไฟล์เทสของโปรเจกต์, จัดการ Auth Profile เข้ารหัสด้วย `safeStorage` ใน `userData`, รันเทสพร้อมบันทึกวิดีโอ `.webm`, เล่น Video Replay เปิดเป้าหมายเว็บใน Built-in Browser, แสดงไทม์ไลน์ความคืบหน้าของการรัน และเปิด MCP `mochi-playwright` ให้ Agent ทดสอบเฉพาะฟีเจอร์ (รันทั้งชุดต้องขออนุญาตผู้ใช้) | playwright, safeStorage, child_process |

- `src/main/services/web/*`: MCP `mochi-web` (web_search, web_fetch) เป็นโพรเซส stdio แยกที่ Agent เรียก (`mochi-web-server.ts` build เป็น `dist-electron/mochi-web-mcp.cjs`): `ip-guard.ts` และ `safe-fetch.service.ts` กัน SSRF, `html-text.ts` แปลงหน้าเว็บเป็นข้อความ, `web-search.service.ts` ค้นแบบไม่ใช้คีย์, `web-mcp.service.ts` นิยามเครื่องมือ

## การไหลของข้อมูลทางธุรกิจ

- ส่งข้อความหาโมเดลและรับผล (Ask/Edit, snapshot, memory): [docs/data-flow-chat.md](docs/data-flow-chat.md)
- ผู้ช่วยแบบอ่านอย่างเดียว (เสนอ → อนุญาต → รัน → ตรวจ → รวม): [docs/data-flow-sub-agents.md](docs/data-flow-sub-agents.md)
- XP, เลเวล, achievement และเหตุการณ์ในเกม: [docs/data-flow-progression.md](docs/data-flow-progression.md)
- Playbook (ถาม → แผน → mock-up → เอกสาร → implement → สรุป): [docs/data-flow-playbook.md](docs/data-flow-playbook.md)

## การตัดสินใจสำคัญ

| การตัดสินใจ | เหตุผล | ทางเลือกที่ไม่เลือก |
| --- | --- | --- |
| ครอบ CLI ของ Agent แทนการเรียก API เอง | ใช้บัญชีและเครื่องมือที่ผู้ใช้มีอยู่แล้ว ไม่ต้องจัดการคีย์ | เรียก API โดยตรง |
| ผลของโมเดลส่งกลับเป็น JSON + บล็อก ```mochi-*``` ใน Markdown | ใช้ได้กับทุก CLI โดยไม่ต้องมีโปรโตคอลเพิ่ม และอยู่ในประวัติแชทเอง | เครื่องมือ (tool call) เฉพาะของแต่ละ CLI |
| snapshot ผ่าน git object store แยก | ไม่แตะ `.git` ของผู้ใช้ และใช้ได้กับโฟลเดอร์ที่ไม่ใช่ repo | คัดลอกไฟล์ทั้งโฟลเดอร์ |
| ผู้ช่วยอ่านอย่างเดียว และ Mochi เป็นคนรัน | ขออนุญาต จำกัดสิทธิ์ และตรวจผลได้ก่อนนำไปใช้ | ให้ Agent เปิด sub agent เอง, ผู้ช่วยหลายตัวเขียนพร้อมกัน |
| หน้าเว็บไม่มี framework | แอปเล็ก โหลดเร็ว ควบคุม 3D ได้เต็มที่ | React/Vue |
| โมเดล 3D ฝังเป็น data URI และโหลดแบบ lazy | ใช้ได้จาก `file://` และไม่ทำให้ bundle แรกโต | ไฟล์แยกบนดิสก์ |

## ข้อจำกัดและความเสี่ยงที่รู้อยู่

- ยังไม่ได้ทดสอบกับ Electron จริงครบทุกฟีเจอร์ใหม่ (การเทสทำที่ระดับหน่วยและใน sandbox)
- โมเดล 3D ทั้งหมดเป็นสัญญา Sketchfab Standard (ดู `src/renderer/models/CREDITS.md`) ต้องตรวจก่อนแจกจ่าย
- เทส e2e (`npm run test:e2e`) เปิดแอป Electron จริงกับ CLI ปลอม แต่ยังไม่ครอบภาพของสกิล VFX รายตัวและ tray การตรวจรูปลักษณ์ 3D ยังต้องดูด้วยมือ
