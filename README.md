<p align="center">
  <img src="docs/media/mochi-hero.svg" alt="Mochi — 3D Slime Desktop AI Assistant" width="100%" />
</p>

<p align="center">
  <strong>ผู้ช่วย AI รูปสไลม์ 3D โปร่งแสงลอยบนหน้าจอเดสก์ท็อป</strong><br />
  สร้างด้วย <strong>Electron 45</strong> · <strong>Three.js</strong> · <strong>TypeScript Strict</strong> · <strong>SQLite (sql.js)</strong> · <strong>Playwright</strong>
</p>

---

## ตัวอย่างหน้าจอและแอนิเมชัน (Preview)

<p align="center">
  <img src="docs/media/mochi-workspace-preview.svg" alt="Mochi Split Workspace: Chat, Right Inspector, Built-in Browser and Playwright Video Replay" width="100%" />
</p>

### ภาพหน้าจอจริงจากแอป (App Screenshots)

| 3D Slime & Chat Launchpad | Playwright Tests & Video Replay | Focus & Productivity |
| :---: | :---: | :---: |
| <img src="docs/media/screenshot-slime-chat.png" alt="Mochi 3D Slime and Chat Launchpad" width="100%" /> | <img src="docs/media/screenshot-playwright.png" alt="Mochi Playwright Tests, Auth Profiles and Synced Project Tests" width="100%" /> | <img src="docs/media/screenshot-focus.png" alt="Mochi Focus and Pomodoro Productivity Companion" width="100%" /> |

> ดูฉาก 3D และแอนิเมชันสกิลแบบโต้ตอบจริงได้ที่โหมดพัฒนา `npm run dev` แล้วเปิด `/sandbox.html` หรือดู mock-up หน้าจอใน [docs/mockups/](docs/mockups/)

---

## ฟีเจอร์หลัก

### 1. สไลม์ 3 มิติ ฉากต่อสู้ และระบบ RPG
- **3D Translucent Glossy Slime (Three.js):** สไลม์โปร่งแสงพร้อมฟองอากาศด้านใน, ตาที่มองตามเมาส์ทั่วหน้าจอ (global cursor tracking), ฟิสิกส์ Squash & Stretch, สกินธาตุ 5 สีปลดล็อกตามเลเวล และแอนิเมชันเปิด/ปิดแชทแบบ wobbly
- **ฉากต่อสู้และ RPG:** ระหว่างที่ Agent ทำงาน สไลม์จะต่อสู้กับมอนสเตอร์ (Swee, Ghost, Golem, Bat Beastman, Dragon) ด้วยเอฟเฟกต์ VFX, XP, เลเวล, ภารกิจรายวัน, สตรีค, ตำรามอนสเตอร์ และ achievement 46 รายการ (`/achievements`)
- **เสียงสังเคราะห์และพฤติกรรมตอนว่าง:** Web Audio API ตอนคลิก/ลาก/คิด/ตอบกลับ, ท่าตอนว่าง (ยืดตัว หาว เป่าฟอง หลับ) และปุ่ม Quick Care (Pet / Berry / Crystal)

### 2. แชทที่ปลอดภัยกับ AI CLI ที่มีอยู่แล้ว
- **Auto-detect CLI:** รองรับ `claude`, `codex`, `agy` (Antigravity), `opencode`, `ollama`, `gemini` และ `Demo Slime (Offline)` พร้อมตัวเลือก Model และ Effort (`low` / `medium` / `high`) ทั้งในแชทเต็มและ Quick Spotlight
- **Ask / Edit + Project Scope + Snapshot/Undo:** จำกัดการทำงานเฉพาะโฟลเดอร์โปรเจกต์และ scope ที่เลือก, โหมด Ask อ่านอย่างเดียว, โหมด Edit จด snapshot ผ่าน git object store แยกให้ดู diff ทีละบรรทัดและ Undo ย้อนกลับได้
- **อ้างอิงไฟล์และคำสั่งอัจฉริยะ:** พิมพ์ `@` เลือกไฟล์/โฟลเดอร์ในโปรเจกต์, พิมพ์ `/` เรียกคำสั่ง Mochi / custom command / skill พร้อมไฮไลต์สี, แนบภาพหน้าจอ (`Ctrl+Alt+S`), Activity ใต้คำตอบ, Context/Usage card และสลับ Git branch ที่แถบล่าง

### 3. Right Technical Inspector (ฝั่งขวาข้างแชท)
- **IDE File Viewer:** คลิกลิงก์ไฟล์ (`#L10-L20`) ในแชทเปิดดูโค้ดแบบหลายแท็บพร้อมเลขบรรทัดและไฮไลต์ (บล็อกไฟล์ secret/binary/นอกโปรเจกต์)
- **Built-in Browser (`/browser`):** เปิดดูหน้าเว็บภายในแอปผ่าน `<webview>` แยก sandbox (อนุญาตเฉพาะ `http`/`https`)
- **Playwright Tests & Video Replay (`/test`):**
  - ซิงก์ไฟล์เทสจากโปรเจกต์ (`package.json`, `playwright.config.*`, `test/e2e/`, `*.spec.ts`)
  - รองรับทดสอบ **Web Application** และ **Electron App** โดยใช้ Edge/Chrome ในเครื่องเป็นค่าเริ่มต้น
  - **Auth Profiles เข้ารหัส:** รองรับ Human-in-the-Loop Login (เปิดจอให้ล็อกอิน/ผ่าน 2FA เองแล้วบันทึก `storageState` เข้ารหัสด้วย `safeStorage` นอก workspace) และ Env Auth Setup (`.env.test`)
  - **Video Replay (`.webm`):** เรนเดอร์วิดีโอการทดสอบเล่นย้อนหลังในแอปพร้อมปรับความเร็ว, กระโดดตาม Timestamp, เปิดหน้าเว็บเป้าหมายใน Built-in Browser และส่งผลที่ตกให้ Agent ช่วยแก้
- **Context / Process & Stream / Snapshot Diff / Tools & Env:** ตรวจสัดส่วน context, live log, diff และประวัติ tool แบบเรียลไทม์

### 4. เครื่องมือสำหรับนักพัฒนาและผู้ช่วยประจำวัน
- **Plugin Studio (`/plugins`):** จัดการ Plugin Bundles, Skills Builder (`.agents/skills/`), MCP Servers (`.mcp.json` บล็อก secret จริงให้ใช้ `${ENV_VAR}`) และ Custom Instructions / `AGENTS.md`
- **Playbook (`/playbook`):** พาทำฟีเจอร์ครบ 6 ขั้น (ถาม → แผน → mock-up → เอกสาร → implement → สรุป) พร้อม widget แบบกดเลือกและสร้างเอกสารมาตรฐานให้โปรเจกต์
- **Productivity Companion (`/focus`):** Pomodoro timer (25/5/15), Focus Mode, Tasks & Daily Goals, Daily Habits, Timed Reminders, Quick Notes และสถิติ 7 วัน
- **Companion, Personality & Privacy:** แนะนำเรื่อง git/พักสายตา/clipboard error (opt-in), Meeting Auto-Quiet บน Windows (opt-in ไม่เก็บชื่อหน้าต่าง), บุคลิกสไลม์ 4 แบบ, Memory ข้ามแชท (`/memory`) และ Settings 4 ธีม (`Dark`, `Light`, `Midnight`, `Auto`)

---

## สถาปัตยกรรมโดยย่อ

```mermaid
flowchart LR
  subgraph Renderer["Renderer (Vite + TypeScript + Three.js)"]
    UI["Chat / Launchpad / Settings / Focus"]
    Insp["Right Inspector (IDE / Browser / Playwright Replay)"]
    Scene["3D Slime & Battle VFX"]
  end

  Preload["Preload Bridge (window.slimeAPI)"]

  subgraph Main["Main Process (Electron 45)"]
    IPC["Validated IPC Handlers"]
    CLI["CLI Runner (Claude / Codex / agy / Ollama)"]
    PW["Playwright Runner & safeStorage Auth"]
    Store["SQLite (sql.js) & Git Snapshots"]
  end

  Renderer <--> Preload <--> IPC
  IPC --> CLI
  IPC --> PW
  IPC --> Store
```

ดูรายละเอียดเต็มที่ [ARCHITECTURE.md](ARCHITECTURE.md)

---

## วิธีรันและสร้างตัวติดตั้ง

```bash
npm install
npm start              # build แล้วเปิดแอป Electron
```

คำสั่งอื่นที่ใช้บ่อย:

```bash
npm run dev            # Vite dev server (เปิด /sandbox.html เพื่อลองฉาก 3D และ VFX)
npm run build          # build ฝั่ง renderer (dist/) และ main (dist-electron/)
npm run dist           # สร้างไฟล์ตัวติดตั้ง Windows (release/Mochi Setup 1.0.0.exe) รวม Playwright และ Bundled Skills
```

---

## คุณภาพโค้ดและการทดสอบ

```bash
npm run lint           # ESLint (ตรวจบั๊กและความเสี่ยง)
npm run lint:fix       # แก้ lint ที่แก้อัตโนมัติได้
npm run format         # Prettier จัดรูปแบบโค้ด
npm run format:check   # ตรวจรูปแบบโค้ด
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
| [SECURITY.md](SECURITY.md) | กฎความปลอดภัย (OWASP Top 10:2025 & LLM Top 10 2025) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | สถาปัตยกรรมและการไหลของข้อมูล |
| [DESIGN.md](DESIGN.md) | หลักการออกแบบ UI, design tokens และแนวทาง mock-up |
| [CODE_STYLE.md](CODE_STYLE.md) | โครงโฟลเดอร์ การตั้งชื่อ comment และ strict TypeScript |
| [FEATURE.md](FEATURE.md) | รายการฟีเจอร์ทั้งหมดและสถานะ |
| [ROADMAP.md](ROADMAP.md) | แผนงาน Now / Next / Later |
| [CHANGELOG.md](CHANGELOG.md) | ประวัติการเปลี่ยนแปลง |
