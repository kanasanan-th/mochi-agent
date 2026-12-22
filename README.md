<p align="center">
  <img src="docs/media/mochi-hero.svg" alt="Mochi — ผู้ช่วย AI รูปสไลม์บนเดสก์ท็อป" width="100%" />
</p>

<p align="center">
  สร้างด้วย <strong>Electron 45</strong> · <strong>Three.js</strong> · <strong>TypeScript (strict)</strong> · <strong>SQLite (sql.js)</strong> · <strong>Playwright</strong>
</p>

**Mochi** ครอบ CLI ของ AI Agent ที่คุณใช้อยู่แล้ว (Claude Code, Codex, Antigravity, OpenCode, Gemini CLI, Ollama) ให้ใช้ผ่านหน้าต่างเล็กๆ ที่ลอยอยู่บนจอ โดยไม่ต้องย้ายเครื่องมือหรือบัญชี สิ่งที่เพิ่มให้คือความปลอดภัยและการควบคุม: จำกัดขอบเขตเฉพาะโปรเจกต์ที่เลือก, โหมด Ask (อ่านอย่างเดียว) กับ Edit, snapshot ให้ดู diff และ Undo ได้, และให้ผู้ใช้เป็นคนอนุญาตก่อนที่ Agent จะทำสิ่งที่เสี่ยง

---

## ตัวอย่างหน้าจอ

<p align="center">
  <img src="docs/media/mochi-workspace-preview.svg" alt="Mochi ในโหมด Edit: แชทที่ Agent เทสเฉพาะฟีเจอร์ผ่าน MCP, การ์ดขออนุญาตรันเทสทั้งชุด และแท็บ Playwright Tests ที่แสดงไทม์ไลน์การรัน" width="100%" />
</p>

<sub>ภาพด้านบนจำลองหน้าจอจริงด้วย design token และไอคอนชุดเดียวกับแอป (สร้างด้วย <code>python scripts/gen-readme-svg.py</code>) ส่วนภาพด้านล่างเป็นภาพหน้าจอจริง</sub>

| 3D Slime & Chat Launchpad | Playwright Tests | Focus & Productivity |
| :---: | :---: | :---: |
| <img src="docs/media/screenshot-slime-chat.png" alt="Mochi 3D Slime and Chat Launchpad" width="100%" /> | <img src="docs/media/screenshot-playwright.png" alt="Mochi Playwright Tests, Auth Profiles and Synced Project Tests" width="100%" /> | <img src="docs/media/screenshot-focus.png" alt="Mochi Focus and Pomodoro Productivity Companion" width="100%" /> |

> ดูฉาก 3D และแอนิเมชันสกิลแบบโต้ตอบได้ที่ `npm run dev` แล้วเปิด `/sandbox.html` หรือดู mock-up หน้าจอใน [docs/mockups/](docs/mockups/)

---

## เริ่มใช้งาน

ต้องมี **Node.js 20+** และ CLI ของ Agent อย่างน้อยหนึ่งตัวติดตั้งอยู่ในเครื่อง (Mochi ตรวจหาให้เอง หรือเลือก `Demo Slime (Offline)` เพื่อลองโดยไม่ต้องมี CLI)

```bash
npm install
npm start              # build แล้วเปิดแอป Electron
```

จากนั้นคลิกสไลม์เพื่อเปิดแชท เลือกโฟลเดอร์โปรเจกต์ที่แถบล่าง แล้วพิมพ์งานที่ต้องการ พิมพ์ `@` เพื่ออ้างไฟล์ และ `/` เพื่อเรียกคำสั่งหรือ Skill

---

## ฟีเจอร์หลัก

### 1. แชทที่ปลอดภัยกับ AI CLI ที่มีอยู่แล้ว
- **Auto-detect CLI:** รองรับ `claude`, `codex`, `agy`, `opencode`, `ollama`, `gemini` และ `Demo Slime (Offline)` พร้อมตัวเลือก Model และ Effort (`low` / `medium` / `high`) ทั้งในแชทเต็มและ Quick Spotlight
- **Ask / Edit + Project Scope:** Agent ทำงานได้เฉพาะโฟลเดอร์โปรเจกต์และ scope ที่เลือก โหมด Ask อ่านอย่างเดียว
- **Snapshot & Undo:** โหมด Edit จด snapshot ผ่าน git object store แยก (ไม่แตะ `.git` ของโปรเจกต์) ดู diff ทีละบรรทัดและย้อนกลับรายไฟล์ได้
- **อ้างอิงไฟล์และคำสั่ง:** พิมพ์ `@` เลือกไฟล์/โฟลเดอร์ พิมพ์ `/` เรียกคำสั่ง Mochi, custom command หรือ Skill พร้อมไฮไลต์สี แนบภาพหน้าจอด้วย `Ctrl+Alt+S` ดู Activity ใต้คำตอบ และสลับ Git branch ที่แถบล่าง
- **Memory ข้ามแชท (`/memory`):** จำเฉพาะสิ่งที่ผู้ใช้พูดเอง ลบได้ ไม่เก็บ secret

### 2. Agent รู้ว่ามีอะไรให้ใช้ และใช้ได้อย่างเป็นขั้นตอน
- **รายการเครื่องมือที่ส่งให้ Agent จริง:** ทุกข้อความมีบล็อก `AVAILABLE TOOLS` (Skill, Command และ MCP ที่เปิดอยู่) เพื่อให้ Agent เลือกจากรายการ ไม่ต้องไปค้นไฟล์ Skill หรือสคริปต์เอง
- **Agent เรียก Skill เองได้:** ใส่ชื่อ Skill ใน `use_skill` แล้ว Mochi โหลด Skill พร้อมพาธโฟลเดอร์ (`Skill folder`) และรันงานต่ออีกหนึ่งรอบ (จำกัด 1 รอบ ใช้ได้เฉพาะ Skill ที่มีจริงและไม่ใช่ user-only)
- **คำเตือนเมื่อ config เสีย:** ไฟล์ `.mcp.json`, `~/.claude.json` หรือไฟล์ Skill ที่อ่านไม่ได้จะแสดงเป็นคำเตือนในแท็บ `Built-in` แทนที่จะหายเงียบ
- **ถามก่อนลงมือ:** เมื่อไม่แน่ใจ Agent ใช้บล็อก `mochi-ask` ให้ผู้ใช้เลือกตอบในแชท

### 3. Right Inspector (ฝั่งขวาข้างแชท)
- **IDE File Viewer:** คลิกลิงก์ไฟล์ (`#L10-L20`) ในแชทเปิดดูโค้ดหลายแท็บพร้อมเลขบรรทัด (บล็อกไฟล์ secret, binary และนอกโปรเจกต์)
- **Built-in Browser (`/browser`):** เปิดหน้าเว็บในแอปผ่าน `<webview>` แยก sandbox อนุญาตเฉพาะ `http`/`https`
  - Agent ดูหน้าเว็บได้ด้วยคำสั่ง `observe` (ได้ข้อความบนหน้า รายการปุ่ม/ช่องกรอกพร้อม selector และภาพหน้าจอ) แล้วสั่ง `click`, `type`, `press`, `scroll`, `wait` ต่อ และดูผลทีละรอบ (สูงสุด 6 รอบ ข้อความของผู้ใช้หยุดวงจรทันที)
  - `click`, `type` และ `press` ขออนุญาตในแชททุกครั้ง ช่องรหัสผ่านและบัตรถูกบล็อก เนื้อหาเว็บถือเป็นข้อมูล ไม่ใช่คำสั่ง
- **Playwright Tests & Video Replay (`/test`):**
  - ซิงก์ไฟล์เทสจากโปรเจกต์ (`package.json`, `playwright.config.*`, `test/e2e/`, `*.spec.ts`) ทดสอบ **Web** และ **Electron App** โดยใช้ Edge/Chrome ในเครื่อง
  - **ไทม์ไลน์การรัน:** เห็นว่าเสร็จอะไรตอนไหน (เตรียม, build, เริ่มโปรเซส, แต่ละเทสพร้อมเวลา, รวบรวมวิดีโอ) และดูย้อนหลังได้หลังจบ
  - **Auth Profiles เข้ารหัส:** ล็อกอินเอง (รวม 2FA) แล้วบันทึก `storageState` เข้ารหัสด้วย `safeStorage` นอก workspace หรือใช้ `.env.test`
  - **Video Replay (`.webm`):** เล่นย้อนหลังพร้อมปรับความเร็วและกระโดดตาม Timestamp แล้วส่งเคสที่ตกให้ Agent แก้
- **Context / Process & Stream / Snapshot Diff / Tools & Env:** ตรวจสัดส่วน context, live log, diff และประวัติ tool แบบเรียลไทม์

### 4. ให้ Agent ทดสอบเฉพาะฟีเจอร์ที่ทำ (MCP `mochi-playwright`)
Mochi เปิดเซิร์ฟเวอร์ MCP ในเครื่อง (`127.0.0.1` พร้อม token ต่อรอบที่หมดอายุเมื่อรอบจบ) ให้ **Claude Code** เรียกใช้:

| เครื่องมือ | ทำอะไร |
| --- | --- |
| `list_tests` | แสดงไฟล์เทสของโปรเจกต์ |
| `run_test` | รันเทสไฟล์เดียวที่ครอบฟีเจอร์ที่เพิ่งแก้ (รันได้เฉพาะไฟล์ในรายการ) |
| `run_all_tests` | รันทั้งชุด **ขออนุญาตผู้ใช้ในแชททุกครั้ง** (ไม่ตอบใน 2 นาทีนับเป็นไม่อนุญาต) |
| `get_last_result` | ผลรันล่าสุดของรอบนี้ |

Agent ถูกสั่งให้เทสฟีเจอร์ที่ทำก่อนและไม่รันทั้งชุดเอง โหมด Ask รันเทสไม่ได้ และการรันของ Agent แสดงในแท็บ Playwright ทันที (ตอนนี้รองรับเฉพาะ Claude Code)

### 4.1 ให้ Agent ค้นเว็บ (MCP `mochi-web`)
เซิร์ฟเวอร์ MCP ที่ไม่ต้องมี API key ให้ Agent ทุกตัว (agy, Claude Code, Codex, Gemini CLI) ใช้ `web_search` (DuckDuckGo, Wikipedia, Hacker News, GitHub, arXiv) และ `web_fetch` (อ่านหน้าเว็บเป็นข้อความ) กดติดตั้งได้จาก Plugin Studio แท็บ MCP พร้อมตัวกัน SSRF และติดป้ายผลทุกอย่างเป็นข้อมูลที่ไม่เชื่อถือ มี skill `web-research` บอกวิธีค้นคว้าให้เชื่อถือได้

### 5. ซีนต่อสู้ ระบบ RPG และผู้ช่วยประจำวัน
- **สไลม์ 3 มิติ (Three.js):** ตาที่มองตามเมาส์ทั่วจอ, squash & stretch, สกินธาตุ 5 สีปลดล็อกตามเลเวล และแอนิเมชันเปิด/ปิดแชท
- **ซีนต่อสู้และ RPG:** ระหว่างที่ Agent ทำงาน สไลม์สู้กับมอนสเตอร์ (Swee, Ghost, Golem, Bat Beastman, Dragon) พร้อม XP, เลเวล, ภารกิจรายวัน, สตรีค, ตำรามอนสเตอร์ และ achievement 46 รายการ (`/achievements`)
- **Playbook (`/playbook`):** พาทำฟีเจอร์ 6 ขั้น (ถาม → แผน → mock-up → เอกสาร → implement → สรุป) พร้อม widget แบบกดเลือก และสร้างเอกสารมาตรฐานให้โปรเจกต์
- **Productivity Companion (`/focus`):** Pomodoro (25/5/15), Focus Mode, Tasks & Daily Goals, Habits, Reminders, Quick Notes และสถิติ 7 วัน
- **Companion & Privacy:** แนะนำเรื่อง git/พักสายตา/clipboard error (opt-in), Meeting Auto-Quiet บน Windows (opt-in ไม่เก็บชื่อหน้าต่าง) และบุคลิกสไลม์ 4 แบบ
- **Settings:** ธีม `Dark`, `Light`, `Midnight`, `Auto`, สีเน้น, ขนาดตัวอักษร, ความโปร่งใส, เสียง และ hotkey
- **Plugin Studio (`/plugins`):** จัดการ Plugin Bundles, Skills Builder (`.agents/skills/`), MCP Servers (`.mcp.json` บล็อก secret จริงให้ใช้ `${ENV_VAR}`, และเพิ่ม/ลบ MCP ในการตั้งค่า global ของ agy, Claude Code, Codex, Gemini CLI ผ่านคำสั่ง `mcp` ของ CLI นั้นหลังยืนยันคำสั่งเต็ม) และ Custom Instructions / `AGENTS.md`

---

## ความปลอดภัยโดยย่อ

- หน้าต่างหลักเปิด `contextIsolation` และ `sandbox`, ปิด `nodeIntegration`, และติดต่อ main ผ่าน `window.slimeAPI` เท่านั้น (IPC ตรวจ input ฝั่ง main)
- ผลของโมเดลและเนื้อหาจากเว็บเป็น **ข้อมูล ไม่ใช่คำสั่ง** ผ่านการตรวจ schema, DOMPurify และ `textContent` ก่อนแสดง
- การกระทำที่เสี่ยง (คลิก/พิมพ์/กดปุ่มบนเว็บ, รันเทสทั้งชุด) ต้องให้ผู้ใช้อนุญาตในแชท
- ไม่เก็บ secret ในโค้ด เอกสาร หรือ log

รายละเอียดทั้งหมดใน [SECURITY.md](SECURITY.md)

---

## สถาปัตยกรรมโดยย่อ

```mermaid
flowchart LR
  subgraph Renderer["Renderer (Vite + TypeScript + Three.js)"]
    UI["Chat / Launchpad / Settings / Focus"]
    Insp["Right Inspector (IDE / Browser / Playwright)"]
    Scene["3D Slime & Battle VFX"]
  end

  Preload["Preload Bridge (window.slimeAPI)"]

  subgraph Main["Main Process (Electron 45)"]
    IPC["Validated IPC Handlers"]
    CLI["CLI Runner (Claude / Codex / agy / Ollama ...)"]
    PW["Playwright Runner & safeStorage Auth"]
    MCP["MCP mochi-playwright (127.0.0.1)"]
    Store["SQLite (sql.js) & Git Snapshots"]
  end

  Renderer <--> Preload <--> IPC
  IPC --> CLI
  IPC --> PW
  IPC --> Store
  CLI -. "token ต่อรอบ" .-> MCP
  MCP --> PW
```

ดูรายละเอียดเต็มที่ [ARCHITECTURE.md](ARCHITECTURE.md)

---

## สร้างตัวติดตั้ง

```bash
npm run dev            # Vite dev server (เปิด /sandbox.html เพื่อลองฉาก 3D และ VFX)
npm run build          # build ฝั่ง renderer (dist/) และ main (dist-electron/)
npm run dist           # สร้างตัวติดตั้ง Windows (release/) รวม Playwright และ Bundled Skills
npm run icons          # สร้างไอคอนแอปจาก scripts/icon/mochi.svg
```

---

## คุณภาพโค้ดและการทดสอบ

```bash
npm run lint           # ESLint (ตรวจบั๊กและความเสี่ยง)
npm run format:check   # ตรวจรูปแบบด้วย Prettier (npm run format เพื่อจัดรูปแบบ)
npm run typecheck      # tsc strict (main, renderer, tests)
npm run docs:check     # ตรวจเอกสารกับโค้ด (พาธ ลิงก์ สคริปต์ npm)
npm run design:check   # ตรวจ CSS กับ design tokens (สี contrast focus reduced-motion)
npm test               # unit tests (node:test + tsx)
npm run test:matrix    # ตรวจความครอบคลุมตามแท็ก ([happy] [edge] [error] [notfound] [perf])
npm run test:e2e       # build แล้วเปิดแอป Electron จริงด้วย Playwright (CLI ปลอม)
npm run check          # รันทุก gate ข้างต้น (ใช้ใน CI)
```

เทสกับ CLI จริง (เปิดเองเมื่อต้องการ):

```bash
MOCHI_LIVE=1 npm run test:live                      # ตรวจว่าโหมด Ask ไม่แก้ไฟล์จริง
MOCHI_LIVE=1 MOCHI_LIVE_EDIT=1 npm run test:live    # ตรวจโหมด Edit ด้วย
MOCHI_LIVE=1 MOCHI_LIVE_ONLY=codex,agy npm run test:live
```

---

## เอกสารอ้างอิง

| เอกสาร | รายละเอียด |
| --- | --- |
| [AGENTS.md](AGENTS.md) | คู่มือหลักสำหรับ AI Agent ทุกตัว คำสั่ง และโครงสร้างโฟลเดอร์ |
| [WORKFLOW.md](WORKFLOW.md) | ขั้นตอนการทำงาน 6 ขั้นและเกณฑ์ทดสอบ |
| [SECURITY.md](SECURITY.md) | กฎความปลอดภัย (OWASP Top 10:2025 และ LLM Top 10 2025) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | สถาปัตยกรรมและการไหลของข้อมูล |
| [DESIGN.md](DESIGN.md) | หลักการออกแบบ UI, design tokens และแนวทาง mock-up |
| [docs/visual-guide.md](docs/visual-guide.md) | คู่มือการใช้ Mermaid, ตาราง และ SVG ในเอกสาร |
| [CODE_STYLE.md](CODE_STYLE.md) | โครงโฟลเดอร์ การตั้งชื่อ comment และ strict TypeScript |
| [FEATURE.md](FEATURE.md) | รายการฟีเจอร์ทั้งหมดและสถานะ |
| [ROADMAP.md](ROADMAP.md) | แผนงาน Now / Next / Later |
| [CHANGELOG.md](CHANGELOG.md) | ประวัติการเปลี่ยนแปลง |
