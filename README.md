# Mochi — 3D Slime Desktop AI Assistant

ผู้ช่วย AI รูปสไลม์ 3D แบบโปร่งแสงเงา ๆ ลอยอยู่บนหน้าจอคอมพิวเตอร์ด้วย **Electron + Three.js + SQLite (sql.js)**

## ฟีเจอร์หลัก
- **ฉากต่อสู้และระบบ RPG**: ระหว่างที่ Agent ทำงาน สไลม์จะต่อสู้กับมอนสเตอร์ (Swee, Ghost, Golem, Bat Beastman, Dragon) บนพื้นป่า ด้วยสกิลที่ปลดล็อกตามเลเวล งานที่สำเร็จให้ XP เลเวล ภารกิจรายวัน สตรีค และ achievement 46 รายการ (เมนู `/achievements`)
- **ผู้ช่วยตอนว่าง (Companion)**: แนะนำเรื่อง git ที่ค้าง งานที่ล้มเหลว พักสายตา และ error ที่คัดลอกไว้ (ปิดไว้ก่อน ต้องเปิดเอง) ตั้งได้ด้วย `/companion`
- **Memory ข้ามแชทและภาพหน้าจอเป็น context**: จำเฉพาะสิ่งที่ผู้ใช้บอกเอง (`/memory`) และแนบภาพหน้าจอด้วย `Ctrl+Alt+S` หรือวางรูปจากคลิปบอร์ด
- **เปิด/ปิดแชทแบบ wobbly**: แชทเด้งออกจากตัวสไลม์ ส่ายตอนหยุด และถูกดูดกลับตอนปิด
- **3D Translucent Glossy Slime (Three.js)**: ตัวสไลม์โปร่งแสงเงา ๆ พร้อมฟองอากาศด้านใน มีตาที่มองตามเมาส์ได้ทั่วทั้งหน้าจอ (global cursor tracking) และฟิสิกส์ยืดหดเด้งดึ๋ง (Squash & Stretch)
- **ลากวางได้ทุกที่ + จำค่าใน Local SQLite**: ลากสไลม์ไปวางตรงไหนของหน้าจอก็ได้ พื้นที่โปร่งใสคลิกทะลุไปยังหน้าต่าง/Tab อื่นได้ และจำตำแหน่งสไลม์ การตั้งค่า และประวัติแชทไว้ในฐานข้อมูล SQLite (`slime-pet.sqlite`)
- **UI แชทแบบย่อได้ + Auto-detect CLI**: คลิกที่ตัวสไลม์เพื่อเปิด/ย่อกล่องแชท มี Dropdown เลือก:
  - **CLI Provider**: ตรวจจับอัตโนมัติจาก CLI ในเครื่อง (`claude`, `codex`, `agy`, `opencode`, `ollama`, `gemini` + `Demo Slime (Offline)`)
  - **Model**: ดึงรายการโมเดลตาม CLI ที่เลือก (รวมถึงดึงรายการโมเดลท้องถิ่นจาก Ollama และ OpenCode)
  - **Effort**: `low`, `medium`, `high`
- **เสียงสังเคราะห์ + ท่าทาง + 3D Particle Effects**:
  - สังเคราะห์เสียงดึ๋ง ๆ / เสียงป๊อป ด้วย Web Audio API ตอนคลิก ลาก วาง กำลังคิด และตอนตอบกลับ
  - เปลี่ยนสี ท่าทาง และยิง Particle Effect ตามสถานะ: `idle`, `dragging`, `thinking` (ระดับ `high` เรืองแสงแรงและสั่นรัวพร้อมประกายสายฟ้า!), `happy`, `excited`, `confused`
- **หน้าตา modern**: พื้นมืดเรียบ มุมโค้ง ฟอนต์ Inter สีฟ้าของสไลม์เป็นสีหลัก หัวหน้าต่างมีไอคอน Chats/New และมีลูกศรย้อนกลับเมื่ออยู่หน้า Jobs หรือ Chats
- **ปรับขนาดแชท**: ลากขอบบนเพื่อปรับความสูง ลากขอบซ้ายหรือขวาเพื่อปรับความกว้าง (กว้างสุด 1100px ตามจอ) แชทสูงได้เกือบเต็มจอโดยทับพื้นที่ของสไลม์ได้ ใช้ลูกศรเมื่อโฟกัสที่ขอบ (Shift = ก้าวใหญ่, Home/End = เล็กสุด/ใหญ่สุด) ดับเบิลคลิกที่ขอบเพื่อกลับขนาดเริ่มต้นของด้านนั้น หรือกดปุ่มขยาย/ย่อที่หัวหน้าต่างเพื่อสลับระหว่างขนาดเริ่มต้นกับขนาดใหญ่ หน้าต่างโตหรือหดรอบตัวสไลม์ซึ่งอยู่ที่เดิม และจำขนาดไว้
- **ทำงานเบื้องหลัง**: ซ่อน Mochi ทั้งตัวได้จาก tray หรือกด `Ctrl+Alt+M` (งานที่กำลังรันยังทำต่อ) ปุ่มบน Taskbar ซ่อนเป็นค่าเริ่มต้น (เปิดได้ที่เมนู tray) มีเมนู tray: Show Mochi, Open chat, Start with Windows, Show in taskbar, Reset position, Quit ถ้างานเสร็จตอนซ่อนอยู่จะมีแจ้งเตือนของ Windows คลิกเพื่อเปิด Mochi และแชท และจำสถานะซ่อน/แสดงไว้
- **ช่องพิมพ์ใหม่**: ปุ่ม **+** (Add files `Ctrl+U`, Add folder, Permission mode), ชิปโหมด **Ask / Edit** พร้อมคำอธิบาย และลากไฟล์มาวางบนแชทเพื่อส่งเป็น context (ข้อความ ≤200 KB ต่อไฟล์ สูงสุด 8 ไฟล์)
- **Review / Jobs / Chats**: หน้า diff มีแท็บไฟล์ เลขบรรทัดก่อนและหลังแก้ และยอด +/− รวม หน้า Jobs แสดงงานที่รันเป็นการ์ดพร้อมขั้นตอนปัจจุบันและเวลา ส่วนงานเก่าบอกผลและจำนวนไฟล์ที่แก้ (คลิกเพื่อเปิดแชทของงานนั้น) หน้า Chats มีช่องค้นหา จัดกลุ่มตาม project และแสดงจำนวนไฟล์ที่แก้กับสถานะกำลังรัน
- **Tools และ Slash commands**: ชิป Tools แสดง MCP server ของ CLI ที่เลือก (Claude อ่านจาก `~/.claude.json`/`.mcp.json`, Codex อ่านจาก `~/.codex/config.toml`) เปิดปิดได้ต่อ CLI และมีผลกับข้อความถัดไป Claude Code รันในโหมด `--restricted` ซึ่งไม่โหลด MCP เลย (รวม connector ของ claude.ai) จึง**ปิดเป็นค่าเริ่มต้น** และเมื่อเปิด Mochi จะโหลดเฉพาะ server ที่เลือกด้วย `--strict-mcp-config` ส่วน Codex เปิดเป็นค่าเริ่มต้นและปิดทีละตัวด้วย `-c mcp_servers.<ชื่อ>.enabled=false` เครื่องมือ MCP ไม่ถูกจำกัดด้วยโหมด Ask หรือโฟลเดอร์ของ project พิมพ์ `/` เพื่อเลือกคำสั่งของ Mochi (`/ask /edit /new /files /jobs /chats /tools`), custom command (`~/.claude/commands`, `.claude/commands`, `~/.codex/prompts`) และ skill (`~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`) ซึ่ง Mochi จะขยายเป็นข้อความให้ CLI ใดก็ได้
- **Ask / Edit และตรวจสอบการแก้ไฟล์**: โหมด Edit บันทึกก่อนและหลังงาน แสดงการ์ดไฟล์ที่ถูกแก้ ปุ่ม Review ดู diff ทีละไฟล์ และ Undo ทีละไฟล์หรือทั้งหมด
- **Markdown ในคำตอบ**: หัวข้อ, รายการ, ตาราง, task list, code block (มีปุ่ม Copy) แสดงผลระหว่างพิมพ์ทันที ผ่าน `marked` + `DOMPurify` และลิงก์จะเปิดใน browser ของระบบ
- **Expand / Collapse**: ข้อความยาวจะย่อเหลือ ~240px พร้อมปุ่ม Show more / Show less ส่วน bubble บนตัวสไลม์จะแสดงราว 5 บรรทัด และคลิกเพื่อเปิดอ่านต่อในแชทได้
- **พฤติกรรมของสไลม์ (เน้นใช้งาน ไม่เน้นความน่ารัก)**: เฝ้ามองเมาส์ หายใจช้าๆ ขยับเล็กน้อยตอนว่าง (มองซ้ายขวา ยืดตัว หาว เป่าฟอง) และหลับ (Zzz) เมื่อไม่ขยับเมาส์ 45 วินาที ระหว่างทำงานจะใส่หมวกช่างในโหมด Edit และแว่นในโหมด Ask ล้มเป็นแอ่งพร้อมตาเป็นกากบาทเมื่อ error ลากไฟล์มาวางบนตัวสไลม์เพื่อให้กิน (ไฟล์กลายเป็น context ของข้อความถัดไป) งานที่รันแต่ละงานมีสไลม์จิ๋วข้างตัวหลัก เมื่อเสร็จจะรวมร่าง ถ้าล้มเหลวจะแบนลง ตอนย่อแชทมีป้าย Working พร้อมปุ่ม Stop และตัวเลขคำตอบที่ยังไม่อ่านบนตัวสไลม์
- **Structured JSON Response**: บังคับ AI ตอบกลับเป็น JSON `{ "reply", "emotion", "effect" }` พร้อมตัวแกะ JSON อัตโนมัติ

## วิธีรัน
```bash
npm install
npm start
```
หรือรันแบบ dev (Vite + Electron):
```bash
npm run build
npm run electron
```

## โครงโค้ด
เขียนด้วย TypeScript แบบ strict ทั้งฝั่ง main (`src/main/`), หน้าเว็บ (`src/renderer/`) และสัญญาร่วม (`src/shared/types/`) โครงโฟลเดอร์และกฎการเขียนอยู่ใน [AGENTS.md](AGENTS.md), [ARCHITECTURE.md](ARCHITECTURE.md) และ [CODE_STYLE.md](CODE_STYLE.md)

## Playbook และเอกสารโปรเจกต์
ปุ่ม **Playbook** ในแถบพิมพ์ (หรือพิมพ์ `/playbook`) พา Mochi ทำฟีเจอร์ตามลำดับ: ถามให้เข้าใจ → ร่างแผนรออนุมัติ → mock-up → อัปเดตเอกสาร → implement (server ก่อน) → สรุป ตัวเลือกที่ผู้ใช้ต้องตัดสินใจแสดงเป็นปุ่ม/ช่องติ๊ก และ mock-up แสดงใน canvas ในแชท
เมนูเดียวกันสร้างเอกสารที่ขั้นตอนนี้ต้องใช้ (`AGENTS.md`, `WORKFLOW.md`, `SECURITY.md`, `CODE_STYLE.md`, `ARCHITECTURE.md`, `DESIGN.md`, `FEATURE.md`, `ROADMAP.md`, `CHANGELOG.md` และ `CLAUDE.md`/`GEMINI.md` ที่ชี้ไป `AGENTS.md`) โดยไม่เขียนทับไฟล์เดิม อ่านขั้นตอนเต็มที่ [WORKFLOW.md](WORKFLOW.md) และกฎที่ [AGENTS.md](AGENTS.md)

## คุณภาพโค้ด (lint / format)
```bash
npm run lint          # ESLint (ตรวจบั๊กและความเสี่ยง เช่น eval, ตัวแปรไม่ได้ใช้)
npm run lint:fix      # แก้ที่แก้อัตโนมัติได้
npm run format        # Prettier เขียนทับให้เป็นสไตล์เดียวกัน
npm run format:check  # ตรวจสไตล์เฉย ๆ (ใช้เป็น gate)
npm run typecheck     # tsc strict (main, renderer, tests)
npm run docs:check    # เอกสารตรงกับโค้ดไหม (พาธ ลิงก์ สคริปต์ npm)
npm run design:check  # CSS ตรงกับ design token ไหม (สี contrast focus reduced-motion)
npm run check         # lint + format:check + typecheck + test + test:matrix
```
ค่าอยู่ที่ `eslint.config.mjs` และ `.prettierrc.json` (single quote, semicolon, ความกว้าง 120) ส่วนไฟล์ `.md` และไฟล์ 3D ไม่ถูกจัดรูปแบบ

## เทส
```bash
npm test             # unit test (node:test + tsx) ไม่ใช้ CLI จริง ไม่เสียโควต้า
npm run test:matrix  # ตรวจว่าเทสครอบคลุมทุกหมวดตามแท็ก ([happy] [edge] [error] [notfound] [perf] [sec:..] [llm:..])
npm run test:e2e     # build แล้วเปิดแอป Electron จริงด้วย Playwright (ข้อมูลชั่วคราว + CLI ปลอม ไม่เสียโควต้า ราว 5 นาที)
```
ครอบ: `snapshots` (list/diff/undo, ไฟล์ใหญ่, conflict, path ออกนอกโปรเจกต์), `tools` (MCP/skills/commands, ไม่หลุด secret), `database` (migration, changes, นับไฟล์), `cli-runner` (parse JSON ของโมเดล, prompt, ไฟล์แนบ, npm shim, โมเดลของ agy), `layout` (ตำแหน่งหน้าต่างและการสลับด้าน) และตัว parse diff

เทสกับ CLI จริงเปิดใช้เองเท่านั้น (ใช้โควต้าเล็กน้อย โดยเลือกโมเดลเล็ก/ถูกที่สุดของแต่ละ CLI และ effort ต่ำ):
```bash
MOCHI_LIVE=1 npm run test:live                      # ตรวจว่าโหมด Ask ไม่แก้ไฟล์จริง
MOCHI_LIVE=1 MOCHI_LIVE_EDIT=1 npm run test:live    # ตรวจโหมด Edit ด้วย
MOCHI_LIVE=1 MOCHI_LIVE_ONLY=codex,agy npm run test:live
MOCHI_LIVE_MODEL_CODEX=gpt-6-luna ...               # เปลี่ยนโมเดลที่ใช้
```
