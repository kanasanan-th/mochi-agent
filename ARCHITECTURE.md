# ARCHITECTURE.md

สถาปัตยกรรมของ Mochi ปรับปรุงทุกครั้งที่โครงสร้างหรือการไหลของข้อมูลเปลี่ยน (ดู [WORKFLOW.md](WORKFLOW.md) ขั้นที่ 4 และ 5) รายละเอียดการไหลของข้อมูลแต่ละฟีเจอร์อยู่ใน [docs/](docs/README.md)

## ภาพรวม

แอปมี 2 โพรเซสของ Electron ที่คุยกันผ่าน IPC แคบๆ หน้าเว็บ (renderer) แสดงผลและรับคำสั่ง ส่วน main ทำทุกอย่างที่แตะเครื่อง (ไฟล์, โพรเซส CLI, ฐานข้อมูล)

```
 หน้าเว็บ (src/renderer)             preload.cjs           main (electron/)
 ┌──────────────────────┐   window.slimeAPI   ┌──────────────────────────────┐
 │ main.js  UI/แชท      │ ──────────────────▶ │ main.cjs  IPC handlers       │
 │ slime3d  ฉาก 3D      │   (contextBridge)   │  ├ cliRunner  → CLI / Ollama │
 │ playbook*, companion*│ ◀────────────────── │  ├ database   → SQLite       │
 │ (logic บริสุทธิ์     │      events         │  ├ snapshots  → git object   │
 │  แยกจาก DOM)         │                     │  ├ progression/achievements  │
 └──────────────────────┘                     │  ├ tools      → MCP/skills   │
                                              │  └ playbook/scaffold         │
                                              └──────────────────────────────┘
```

หลักการ: logic ที่เป็นกฎล้วนอยู่ในไฟล์ที่ไม่แตะ DOM/Electron (`companion.mjs`, `playbook.mjs`, `progression.cjs`, `achievements.cjs`) เพื่อให้เทสได้โดยตรง ส่วนไฟล์ที่ต่อกับโลกภายนอกเป็นชั้นบางที่เรียกกฎเหล่านั้น

## โมดูลหลัก

| โมดูล | หน้าที่ | พึ่งพา |
| --- | --- | --- |
| `electron/main.cjs` | หน้าต่าง, hotkey, tray, IPC ทุกตัว | ทุกโมดูลใน electron/ |
| `electron/cliRunner.cjs` | สร้าง prompt (ประวัติ, memory, ไฟล์แนบ), เรียก CLI/Ollama, parse JSON ของคำตอบ | child_process |
| `electron/database.cjs` | sessions, messages, settings, memories (SQLite) | sql.js |
| `electron/snapshots.cjs` | จดสถานะก่อน/หลังงานของ Agent, ดู diff, undo | git (object store แยก) |
| `electron/progression.cjs` / `achievements.cjs` | XP, เลเวล, ภารกิจ, สตรีค, ความสำเร็จ, ตำรามอนสเตอร์ | ไม่มี (บริสุทธิ์) |
| `electron/gitInsights.cjs` | สถานะ git แบบอ่านอย่างเดียว ให้ companion | git |
| `electron/playbook/scaffold.cjs` | สร้างเอกสารโปรเจกต์จากแม่แบบ ไม่เขียนทับ | fs |
| `src/renderer/main.js` | UI แชท เมนู ชั้นเชื่อมทุกส่วนฝั่งหน้าเว็บ | slime3d, playbook*, companion* |
| `src/renderer/slime3d.js` + `monsters3d.js` + `vfx.js` | ฉาก 3D: สไลม์, มอนสเตอร์, พื้นป่า, เอฟเฟกต์สกิล | three.js |
| `src/renderer/companion.mjs` + `companionRuntime.mjs` | เลือกว่าจะพูดอะไรตอนว่าง + ตัวรัน | ไม่มี / companion.mjs |
| `src/renderer/playbook.mjs` + `playbookUi.js` | ขั้นตอน Playbook, schema ของบล็อก, ตัววาด widget | DOMPurify |

## การไหลของข้อมูลทางธุรกิจ

- ส่งข้อความหาโมเดลและรับผล (Ask/Edit, snapshot, memory): [docs/data-flow-chat.md](docs/data-flow-chat.md)
- XP, เลเวล, achievement และเหตุการณ์ในเกม: [docs/data-flow-progression.md](docs/data-flow-progression.md)
- Playbook (ถาม → แผน → mock-up → เอกสาร → implement → สรุป): [docs/data-flow-playbook.md](docs/data-flow-playbook.md)

## การตัดสินใจสำคัญ

| การตัดสินใจ | เหตุผล | ทางเลือกที่ไม่เลือก |
| --- | --- | --- |
| ครอบ CLI ของ Agent แทนการเรียก API เอง | ใช้บัญชีและเครื่องมือที่ผู้ใช้มีอยู่แล้ว ไม่ต้องจัดการคีย์ | เรียก API โดยตรง |
| ผลของโมเดลส่งกลับเป็น JSON + บล็อก ```mochi-*``` ใน Markdown | ใช้ได้กับทุก CLI โดยไม่ต้องมีโปรโตคอลเพิ่ม และอยู่ในประวัติแชทเอง | เครื่องมือ (tool call) เฉพาะของแต่ละ CLI |
| snapshot ผ่าน git object store แยก | ไม่แตะ `.git` ของผู้ใช้ และใช้ได้กับโฟลเดอร์ที่ไม่ใช่ repo | คัดลอกไฟล์ทั้งโฟลเดอร์ |
| หน้าเว็บไม่มี framework | แอปเล็ก โหลดเร็ว ควบคุม 3D ได้เต็มที่ | React/Vue |
| โมเดล 3D ฝังเป็น data URI และโหลดแบบ lazy | ใช้ได้จาก `file://` และไม่ทำให้ bundle แรกโต | ไฟล์แยกบนดิสก์ |

## ข้อจำกัดและความเสี่ยงที่รู้อยู่

- ยังไม่ได้ทดสอบกับ Electron จริงครบทุกฟีเจอร์ใหม่ (การเทสทำที่ระดับหน่วยและใน sandbox)
- โมเดล 3D ทั้งหมดเป็นสัญญา Sketchfab Standard (ดู `src/renderer/models/CREDITS.md`) ต้องตรวจก่อนแจกจ่าย
- ไม่มีเทส e2e ของ UI อัตโนมัติ (ตรวจด้วยมือผ่านเบราว์เซอร์ในเครื่อง)
