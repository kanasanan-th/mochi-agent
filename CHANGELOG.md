# Changelog

รูปแบบตาม [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) และใช้ [Semantic Versioning](https://semver.org/) เมื่อออกเวอร์ชัน

## [Unreleased]

### Added
- **Playwright Testing, Auth Profiles & Video Replay (แท็บ `PW` ใน Right Inspector / คำสั่ง `/test`):** รองรับทดสอบ Web Application และ Electron App, ซิงก์ไฟล์เทสของโปรเจกต์ (`package.json`, `playwright.config.*`, `test/e2e/`, `*.spec.ts`), จัดการ Auth Profile แบบ Human-in-the-Loop Login (เข้ารหัส `storageState` ด้วย Electron `safeStorage` แยกใน `userData` นอก workspace) และ Env Auth Setup, เรนเดอร์วิดีโอการทดสอบเป็น `.webm` พร้อมตัวเล่น Video Replay ในแผง, ส่งผลที่ตกให้ Agent ช่วยวิเคราะห์ และเปิดเป้าหมายเว็บใน Built-in Browser ภายในแอป (mock-up ที่ `docs/mockups/playwright-runner.html`)
- **Plugin Studio (แท็บ Plugins / คำสั่ง `/plugins`):** เพิ่มหน้าจัดการ **Plugin Bundles** (`.mochi/plugins/<id>/plugin.json` เปิด/ปิดทั้งชุด, Copy/Import JSON), **Skills Builder** (สร้าง/แก้/ลบ `.agents/skills/<name>/SKILL.md` พร้อม Template และตรวจ frontmatter + เปิดใน IDE File Viewer), **MCP Servers** (สร้าง/แก้/ลบ `.mcp.json` ทั้ง `stdio` และ `http` พร้อมบล็อก secret จริงให้ใช้ `${ENV_VAR}`), และ **Instructions & Rules** (กฎ Custom Instruction ที่ inject เข้า prompt อัตโนมัติ + ตัวแก้ `AGENTS.md` และปุ่มซิงก์ `CLAUDE.md`/`GEMINI.md`) (mock-up ที่ `docs/mockups/plugin-studio.html`)
- **Agent `"open"` Action & `/browser` Command:** ให้ Agent สามารถสั่งเปิดหน้าเว็บใน Built-in Browser (`"open": { "type": "browser", "url": "https://..." }`) หรือเปิดไฟล์ใน IDE File Viewer (`"open": { "type": "file", "path": "..." }`) ได้โดยตรงผ่าน JSON reply (ตรวจ allow-list เฉพาะ `http`/`https` และขอบเขตโปรเจกต์) พร้อมเพิ่มคำสั่ง `/browser` ในเมนู slash
- **Mochi Capabilities Skill & System Prompt Guide:** เพิ่ม `.agents/skills/mochi-capabilities/SKILL.md` และแนบส่วน `MOCHI UI CAPABILITIES` ใน `SYSTEM_PROMPT` เพื่อให้ Agent ทุกตัวรู้วิธีส่งลิงก์ไฟล์ (`#L`) เปิดใน IDE File Viewer ฝั่งขวา, ลิงก์เว็บเปิดใน Built-in Browser, และใช้ Safe HTML; พร้อมแก้ `isSafeHref` รองรับพาธ Windows (`C:/...`), ค้นหาชื่อไฟล์ย่อยในโปรเจกต์สำหรับแชทเก่า (`sass.json` → `config/sass.json`), และ fallback ไปยัง `project_path` ของ session เดิม
- **IDE File Viewer & Built-in Browser (Right Inspector):** เพิ่มแท็บ **File Viewer** (เปิดหลายไฟล์พร้อมกัน, เลขบรรทัด, ไฮไลต์และเลื่อนไปบรรทัด `#L10-L20`, ปุ่ม Copy/External, บล็อกไฟล์ secret/binary และนอกขอบเขตโปรเจกต์) และแท็บ **Built-in Browser** (`<webview>` แยก sandbox partition พร้อม `will-attach-webview` guard อนุญาตเฉพาะ `http`/`https`, แถบ URL `←`/`→`/`↻`/`Go`/`↗`) คลิกลิงก์ไฟล์หรือเว็บในแชทเปิดฝั่งขวาได้ทันที และขยายความกว้าง drawer ได้ถึง 960px (mock-up ที่ `docs/mockups/ide-preview-browser.html`)
- **Daily Habits & Timed Reminders (แท็บ Focus → Habits):** เพิ่มระบบเช็กอินนิสัยประจำวัน (+10 XP วันละครั้งต่อ habit, สตรีค, จุดย้อนหลัง 7 วัน) และตัวตั้งเตือนเวลาแบบด่วน (15m / 30m / 60m) ที่แจ้งเตือนด้วยเสียงกระดิ่งและท่าสไลม์เด้งเมื่อครบเวลา (mock-up ที่ `docs/mockups/habits-reminders.html`)
- **Opt-in Meeting Auto-Quiet (Windows):** เพิ่ม `active-app.service.ts` ตรวจจับหน้าต่างประชุม (Zoom, Google Meet, Microsoft Teams, Webex, Slack Huddle, Discord Voice) เฉพาะเมื่อผู้ใช้เปิดสวิตช์ใน **Settings → Memory & Privacy** โดยประมวลผลในเครื่อง คืนเฉพาะ boolean ไม่เก็บหรือส่งชื่อหน้าต่างออกนอกเครื่อง และแสดงป้าย `Meeting watch: ON` / `Watch: Clipboard · Meeting` บนหัวแชท
- **Slime Elemental Skins & Quick Care:** เพิ่มสกินเปลี่ยนเฉพาะสีเจลสไลม์ 5 ธาตุปลดล็อกตามเลเวล (`aqua` Lv.1 คงสไลม์ต้นแบบ 100%, `forest` Lv.3, `ember` Lv.6, `sakura` Lv.10, `void` Lv.15) พร้อมตรวจสิทธิ์ฝั่ง main และเพิ่มปุ่ม **Quick Care** (`Pet`, `Berry`, `Crystal`) ใน Profile Card (mock-up ที่ `docs/mockups/slime-skins.html`)
- **Personality & Memory/Privacy Control:** เพิ่มตัวเลือกบุคลิกสไลม์ 4 แบบ (`calm`, `playful`, `coach`, `minimal`) ใน Settings ที่ส่งต่อไปยัง prompt ของโมเดลอย่างปลอดภัย, เพิ่มส่วน **Memory & Privacy** ใน Settings สำหรับค้นหา/ลบความจำทีละรายการหรือล้างทั้งหมด และเปิด/ปิด opt-in Clipboard Error Watcher พร้อมป้าย `Clipboard watch: ON` บนหัวแชทเมื่อเปิดใช้งาน (mock-up ที่ `docs/mockups/personality-privacy.html`)
- **Productivity Companion (แท็บ Focus):** เพิ่ม Pomodoro timer (25m Focus / 5m Short Break / 15m Long Break), Focus Mode (ปิดแจ้งเตือน companion ตอนโฟกัส + แสดงเวลานับถอยหลังใน work pill เมื่อพับแชท), Tasks & Daily Goals (ให้ XP ครั้งแรกที่ทำเสร็จ, กันฟาร์ม XP ซ้ำ), Quick Notes พร้อมค้นหา, สถิติ 7 วันและสตรีค, คำสั่ง `/focus` ในแชท, และเสียงกระดิ่ง + ท่า `stretch` ของสไลม์เมื่อจบรอบ (mock-up ที่ `docs/mockups/productivity-companion.html`)

### Fixed
- **Built-in Browser (`←`/`→`/`↗`) & In-App `/browser`:** แก้ `parseSlimeJson` ให้ดึงคำตอบก้อนสุดท้ายเมื่อ Agent ส่ง JSON หลายก้อนติดกัน, บังคับ `/browser` ให้ใช้ Built-in Browser ภายในแอปโดยไม่เรียก Chrome ภายนอก, แก้ปุ่ม Back/Forward ของ `<webview>` (รอ `dom-ready`, ใช้ `loadURL`, เก็บ history stack สำรอง, รองรับลิงก์ `target="_blank"`), และแจ้งเตือนผู้ใช้เมื่อกด `↗` เปิดในเบราว์เซอร์ภายนอก
- **ไฮไลต์สีและเมนู `/` และ `@` กลางประโยค:** รองรับการพิมพ์ `/skill` / `/command` กลางประโยค (เช่น `awdawd /ace`) ทั้งการเปิดเมนู `/` ที่เคอร์เซอร์และการใส่สี, รองรับ `@path` ที่พิมพ์ติดคำภาษาไทยโดยไม่เว้นวรรค (เช่น `ช่วยดู@sass.json`) โดยยังคงกันอีเมลและ URL, และคงสี `/command` / `@path` ใน bubble แชทฝั่งผู้ใช้หลังส่งข้อความแล้ว
- **คลิกลิงก์ไฟล์/เว็บ + Safe HTML + ขยาย Right Drawer + Background `/ace`:** แก้ `DOMPurify` ใน `markdown.ts` ให้คง `href` ของลิงก์ `file:///` และ relative path พร้อมคัดกรอง HTML ด้วย allow-list (รองรับ `details`/`summary`/`mark`/`kbd`/ตาราง และบล็อก `script`/`iframe`/`form`/`on*`/`javascript:`), เพิ่มขอบลากปรับขนาด Right Inspector (260px–680px, จำขนาดไว้), และเพิ่ม `aceMode` (เปิดเป็นค่าเริ่มต้น, ปรับได้ใน Settings → Personality) เพื่อแนบกติกา `/ace` เข้า prompt อัตโนมัติกัน Agent ข้ามขั้นตอน
- **แก้ 7 ปัญหา UX และ CLI:** (1) รวม `.agents/skills` ของ Mochi เป็น fallback ให้ใช้ skill ได้กับโปรเจกต์นอกแอป, (2) เปิด `user-select: text` ให้ลากคลุมข้อความแชทฝั่งผู้ใช้และกล่อง log ได้, (3) เพิ่ม `shell:open-project-file` เปิดลิงก์ไฟล์ในแชทที่อยู่ในขอบเขตโปรเจกต์ได้อย่างปลอดภัย, (4) คงตำแหน่ง scroll ของ Right Inspector และกล่อง stream ตอนมี log เข้า, (5) ดึงผลลัพธ์ (output) ของคำสั่ง CLI ที่กรอง secret แล้วแสดงใน live log และ Activity, (6) คลิก `jobsChip` เปิด Right Inspector ข้างแชทแทนการสลับออกจากหน้าแชท, (7) เพิ่ม inactivity warning เมื่อ CLI นิ่งเกิน 60 วินาที
- `agy` โหมด Edit: เปลี่ยนจาก `--mode accept-edits` เป็น `--mode auto` (ยังคง `--sandbox` ไว้เหมือนเดิม) เพื่อให้รันคำสั่งใน sandbox แบบ headless ได้ไม่ติด `agy blocked Bash (command)` พร้อม fallback กลับไป `accept-edits` อัตโนมัติสำหรับ `agy` รุ่นเก่า (โหมด Ask ยังคง `--mode plan` อ่านอย่างเดียว)
- ลดอาการกระตุกตอนเปิดแอป: แยก `app:get-initial-state` ใช้ `detectProvidersFast` + แคช provider ใน SQLite แล้วค่อยรีเฟรชรายการโมเดล (`agy models`/`opencode models`/`ollama`) แบบ background (`ai:providers-updated`), ย้ายการสร้าง `PMREMGenerator`/`RoomEnvironment` และโหลด `forest.glb` (1.26 MB) ไปทำแบบ lazy เมื่อเข้าฉากต่อสู้, และเริ่มส่ง `cursor:update` หลัง `did-finish-load` เฉพาะเมื่อพิกัดเปลี่ยน
- แก้เคส CLI ล้มเหลว/แสดงผลผิดพลาด: เพิ่ม `--add-dir` สำหรับไฟล์แนบและรอผล model variant ของ `agy` เมื่อสแกนยังค้างอยู่ (พร้อมขยาย timeout `agy models` เป็น 15s และ deduplicate การสแกนซ้ำ), แก้ชื่อโมเดล Claude `fable` → `haiku`, ให้ `CodexEventParser` อ่าน event `error`/`turn.failed`, ให้ `requireOutput` โยน error จริงเมื่อ exit code != 0, ฆ่า process tree บน Windows ตอน timeout, และกันชื่อไฟล์ temp ของ `claudeMcpArgs` ชนกัน
- `agy` (`stream-json`): อ่าน `usage` (input/output/cache tokens) และ `duration_seconds` จาก event `result` ส่งต่อไปแสดงที่แถบล่าง, ปิดสถานะ tool ที่จบด้วย `state: "ERROR"` เป็น `error` แทนค้าง `pending`, แจ้งข้อความ error ที่ชัดเจนเมื่อ `agy` โหมด headless ปฏิเสธสิทธิ์คำสั่ง (`denied_actions`) และแนะนำในโหมด Ask ให้ใช้เครื่องมืออ่านไฟล์แทนการรัน shell
- scrollbar ทุกที่เป็นสีเข้มตามธีม (ตั้ง `color-scheme: dark` และ `scrollbar-color` ทั่วทั้งแอป) เดิมเมนูรายการยาวได้ scrollbar สีขาวของระบบ
- CSS: แทนสีที่ซ้ำกับ token 28 จุดด้วย `var(--token)` (ค่าเท่าเดิม), เพิ่ม `@media (prefers-reduced-motion: reduce)`, ปรับ `--faint` เป็น `#7a8393` ให้ contrast ผ่านขั้นต่ำ 3:1 ทุกพื้นผิว และเอกสารที่ชี้พาธเก่า (`SECURITY.md`, `AGENTS.md`) ให้ตรงกับไฟล์จริง
- เมนู Playbook (และเมนูแบบรายการยาวอื่นๆ) แถวไม่ซ้อนกันอีก: แถวถูกบีบให้เตี้ยลงเมื่อเมนูสูงเกินกรอบ ข้อความรองจึงล้นทับแถวถัดไป ตอนนี้แถวคงความสูงและเมนูเลื่อนได้
- `/swarm` และ skill ที่ผู้ใช้เรียกเองของ agy (Antigravity) ทำงานแล้ว: Mochi ส่ง `/ชื่อ` เป็นบรรทัดแรกของ prompt ให้ agy ขยายเอง (เดิมถูกห่อไว้กลาง prompt จึงถูกมองเป็นข้อความธรรมดา) และอ่าน skill ของ agy (`~/.gemini/config/skills`, built-in) เข้าเมนู `/` พร้อมแจ้งในแชทเมื่อ agy ไม่ได้ขยายคำสั่ง รายละเอียดใน `docs/agent-skills.md`
- เทส e2e ของฉาก 3D ไม่เทียบขนาดไฟล์ภาพอีก (ขึ้นกับเนื้อหาภาพ ทำให้ล้มเป็นบางรอบ) ตรวจว่าภาพไม่ว่างและเปลี่ยนเมื่อเริ่มต่อสู้ และเก็บ fps หลายช่วง
- achievement "ช่างฝีมือ" และ "มือแก้โค้ด" นับเฉพาะงานโหมด Edit ที่มีไฟล์เปลี่ยนจริง (ตัวนับใหม่ `fileEdits`) เดิมนับทุกงาน Edit แม้ไม่มีไฟล์เปลี่ยน
- ส่งข้อความก่อนที่แอปตรวจหา CLI เสร็จจะไม่ไปที่ provider `demo` อีก แอปแจ้งให้รอแล้วเก็บข้อความไว้ในช่องพิมพ์
- บล็อกโค้ด/ข้อมูลแบบ ``` ในแชทตัดบรรทัดลงมาแทนการเลื่อนแนวนอน
- คำถามแบบเลือกข้อเดียวของ Playbook เลือกได้ข้อเดียวจริง (เดิมแต่ละตัวเลือกมีชื่อ radio ไม่ซ้ำกัน จึงติ๊กได้หลายข้อ) และการพิมพ์ "อื่นๆ" จะล้างตัวเลือกที่เลือกไว้

### Changed
- นโยบายการทดสอบ: เลิกเขียนเทส security และเทสแท็ก `[sec:..]`/`[llm:..]` (โปรแกรมสแกนไวรัสมองเป็น Trojan) ลบเทสโจมตี 30 เคสและ `test/e2e/security.e2e.ts` เทสที่เหลือคงไว้แต่เหลือแท็ก `[happy]` `[edge]` `[error]` `[notfound]` `[perf]` ส่วนความปลอดภัยให้ป้องกันในโค้ดตาม SECURITY.md
- แถบแชทสั้น (Quick Spotlight) เพิ่มตัวเลือก Agent (CLI), Model และ Effort แบบ dropdown ด้านล่างช่องพิมพ์ เชื่อมข้อมูลและบันทึกค่าตรงกับแถบล่างของหน้าแชทเต็มทันที
- เมนู Chats (`src/renderer/pages/sessions.ts`, `src/renderer/logic/sessions-tree.ts`) พับ/กางกลุ่มโปรเจกต์ได้ (กางเฉพาะโปรเจกต์ปัจจุบันหรือกลุ่มที่มีแชทเปิดอยู่เป็นค่าเริ่มต้น, แสดงจำนวนแชทและจุดสถานะ running เมื่อพับ) และจำกัดแสดงล่าสุด 5 แชทต่อกลุ่มพร้อมปุ่ม Show more / Show less (ค้นหาแล้วกางผลลัพธ์อัตโนมัติ)
- แตก `SlimeScene._animate()` (421 บรรทัด) เป็น 5 ขั้นใน `scene/slime/animate.ts` (`stepIdle`, `stepGlow`, `stepSquash`, `stepPlacement`, `stepLook`) ค่าที่ใช้ข้ามขั้นอยู่ในอ็อบเจกต์ `AnimFrame` ที่ใช้ซ้ำทุกเฟรม `slime3d.ts` เหลือ 826 บรรทัด
- แตก `window.service.ts` (604 บรรทัด) เป็น `services/window/{state,geometry,create-window,tray}.ts` โดยไฟล์เดิมเหลือเป็นจุดนำเข้าเดียว และแตก `sandbox.ts` (813 บรรทัด) เป็น `sandbox/{time-control,lab-items,battle-lab,cosmetics}.ts`
- แตก `scene/slime3d.ts` (1,853 → 1,220 บรรทัด): ย้าย 27 เมธอดไปเป็นฟังก์ชันใน `scene/slime/` (`particles`, `camera-rig`, `idle`, `battle`, `battle-update`, `meadow-update`) คลาส `SlimeScene` ยังมีเมธอดชื่อเดิมครบและส่งต่อไปยังฟังก์ชันเหล่านั้น พฤติกรรมไม่เปลี่ยน
- comment ที่เป็น `//` ต่อเนื่องหลายบรรทัด (อธิบายเหตุผลของ logic) ในโค้ด 44 ไฟล์ เปลี่ยนเป็นบล็อก `/* */` ตาม CODE_STYLE.md (ตรวจแล้วว่าโค้ดที่คอมไพล์ออกมาเหมือนเดิมทุกไฟล์)
- ชื่อไฟล์ renderer และเทสที่เป็น camelCase เปลี่ยนเป็น kebab-case ให้ตรงกับฝั่ง main (เช่น `playbook-ui.ts`, `companion-runtime.ts`, `diff-parse.ts`, `model-format.ts`, `vfx/effects/black-hole.ts`) ชื่อฟังก์ชันที่ export ไม่เปลี่ยน
- ขนาดสไลม์ตอนปกติเล็กลงเล็กน้อย และสไลม์ในฉากต่อสู้ใหญ่ขึ้น ให้ขนาดบนจอใกล้กัน (ฉากต่อสู้ใหญ่ขึ้นราว 0.7 เท่าของตอนปกติ จากเดิมราว 0.3 เท่า)
- เปิด/ปิดแชทมีแอนิเมชันแบบ wobbly: แชทเด้งออกจากตัวสไลม์ ส่ายตอนหยุด และถูกดูดกลับเข้าตัวสไลม์ตอนปิด (สไลม์กระโดดและกลืนตาม) เคารพ `prefers-reduced-motion`
- ย้ายโค้ดทั้งหมดเป็น TypeScript (strict, ไม่มี `any`): `electron/*.cjs` → `src/main/**` (แตก `main.cjs` เป็น `ipc/` + `services/`, `cliRunner` เป็น `services/chat/`, `database` เป็น `repositories/`), หน้าเว็บ → `src/renderer/{pages,components,logic,scene,store,...}`, สัญญา `window.slimeAPI` ใน `src/shared/types/slime-api.ts`
- ไฟล์เทสหน่วยทั้ง 17 ไฟล์เป็น `*.test.ts` ผ่าน `tsc` strict (`tsconfig.test.json`, รวมใน `npm run typecheck`) เทสยัง 248 ข้อเท่าเดิม
- ฝั่ง main build ด้วย esbuild เป็น `dist-electron/` (`npm run build:main`); เพิ่ม gate `npm run typecheck` ใน `check` และ CI
- แก้ `capture:clipboard` และ `companion:snapshot` ให้ใช้ API คลิปบอร์ดแบบ async ของ Electron 45 (`readImage` แบบ sync ไม่มีแล้ว)

### Changed
- แถบล่างปรับตามความกว้างของแชทจริง (container query): กว้างอยู่แถวเดียว, แคบลงแบ่งเป็น 2 แถวที่ตรงแนวกัน, แคบสุดย่อชื่อและซ่อนตัวคั่น
- ไอคอนใช้ 3 ขนาด (12, 14, 16) และปรับความหนาเส้นให้เท่ากันทุกขนาด; `design:check` เตือนเมื่อมีขนาดนอกชุดนี้

### Added
- **Inline Live Timeline Bubble & Failed Card (Style A)**: ระหว่างรอ Agent ทำงานจะแสดงขั้นตอนสด (`view_file`, `run_command`, `tool`, `warn`, `err`) พร้อม elapsed timer (`0:14`) และปุ่ม **Stop** / **Jobs** ในบับเบิลแชททันที รวมถึงแสดงเวลาสดในแถบ Background Jobs และปรับการ์ดเคส **Failed** ให้มีแถบหัวข้อชัดเจนพร้อมปุ่ม **ลองใหม่ (Retry)** และ **คัดลอก Log** (mock-up 3 แบบอยู่ที่ `docs/mockups/agent-waiting-and-jobs.html`)
- เพิ่ม skill `ace` (`.agents/skills/ace/`) — กรอบการทำงาน Autonomous Completion & Engineering Excellence (Adaptive Execution Modes, 8-Stage Execution Engine, Anti-Failure Guardrails A–I, SWE Verification Ladder และตัวอย่าง 5 สถานการณ์)
- **Left Slide Drawer + Pin (`☰`)** และ **Right Technical Inspector Rail (`36px`)** แยกเมนูระดับแอปออกจากหัวแชท (เหลือ 4 ปุ่มด้านขวา) และเพิ่มแผงตรวจสอบเชิงเทคนิค 4 หมวดทางขวา (`CONTEXT` แยกสัดส่วน `messages`/`tools`/`mcp`/`skills`/`files`/`system`, `PROCESS & STREAM` พร้อมกรอง log, `SNAPSHOT DIFF` ดู diff ไฟล์ในแผง, และ `TOOLS & ENV`) พร้อม scrollbar ตามธีม
- ปุ่ม **Full Screen (`#btn-fullscreen`)** บนหัวแชท ขยายหน้าต่างแชทเต็มพื้นที่หน้าจอ (Maximize เว้น Taskbar) และกดสลับกลับตำแหน่ง/ขนาดลอยเดิมของสไลม์ได้ (ออกจากโหมดเต็มจออัตโนมัติเมื่อพับแชท)
- หน้า New Chat แบบ **Dev Launchpad** (`src/renderer/logic/launchpad.ts`, `src/renderer/components/launchpad.ts`): แสดงชื่อโปรเจกต์ ขอบเขต โหมด Ask/Edit, ชิปคำสั่งลัด, แชทล่าสุดในโปรเจกต์นี้ (สูงสุด 3 รายการ) และคีย์ลัด `@` / `/` / `Ctrl+Alt+S`
- เอฟเฟกต์ช่องพิมพ์แชทแนว RPG / MMO / Isekai เลือกปรับได้ 3 แบบในหน้า Settings (`Arcane`, `Ember`, `Slime` หรือ `Off`) แสดงทั้งบนช่องแชทหลักและ Quick Spotlight พร้อมพาร์ติเคิลตอบสนองตอนพิมพ์/ส่ง/กำลังคิด และหยุดอัตโนมัติเมื่อเปิด `Reduce motion`
- โลโก้ประจำแต่ละ Agent (`claude`, `codex`, `agy`, `opencode`, `ollama`, `gemini`, `demo`) แบบ inline SVG ทั้งบนปุ่มเลือกและรายการในเมนูของแชทเต็มและ Quick Spotlight
- หน้า Settings (ปุ่มที่หัวแชท): ธีม Dark / Light / Midnight / Auto, สี accent 5 สี, ขนาดตัวอักษรในแชท, ความทึบของหน้าต่างแชท, ลดแอนิเมชัน, ไอคอนบน taskbar หรือซ่อนเป็นเบื้องหลัง, เปิดพร้อม Windows, เริ่มแบบซ่อน, always on top, ระดับเสียง และเปลี่ยน hotkey ทุกค่าตรวจฝั่ง main (`src/shared/prefs.ts`) และมีผลทันที เมนู tray เดิมใช้ทางเดียวกัน
- ธีมสว่างและ Midnight: ย้ายสีที่ฝังในโค้ด CSS ไปเป็น token (`--tint-*`, `--menu-bg`, `--text-strong` ฯลฯ) ทุกคู่ข้อความ/พื้นผ่าน contrast 4.5:1 ตรวจโดย `test/unit/themes.test.ts`
- ไอคอนแอป: สไลม์พิกเซลบนพื้นมน (`scripts/icon/mochi.svg`) สร้างเป็น `build/icon.png` (512) และ `build/icon.ico` (16-256) ด้วย `npm run icons` ใช้กับหน้าต่าง, tray, ตัวติดตั้ง (electron-builder) และตั้ง AppUserModelId ให้ taskbar จัดกลุ่มถูกต้อง
- แถบล่างแสดง context และ usage: วงแหวน % เปิดการ์ดบอก context ที่ใช้เทียบกับหน้าต่างของโมเดล (จากคำตอบล่าสุด), token และค่าใช้จ่ายของแชทนี้และวันนี้ ข้อมูลมาจากที่ CLI รายงาน (ตอนนี้ Claude Code) ไม่แสดงโควตา 5 ชั่วโมง/รายสัปดาห์เพราะ CLI ไม่เปิดให้
- แถบล่างแสดง git branch และสลับ branch ที่มีอยู่ในเครื่องได้ (ปฏิเสธเมื่อไฟล์ที่แก้จะถูกทับ ไม่ force ไม่สร้างหรือลบ branch)
- หน้าต่างแชทกว้างขึ้นเป็น 680px โดยค่าเริ่มต้น (ลากขอบเปลี่ยนได้เหมือนเดิม ดับเบิลคลิกที่ขอบเพื่อกลับค่าเริ่มต้น)
- พิมพ์ `@` ในแชทเพื่ออ้างอิงไฟล์หรือโฟลเดอร์ของโปรเจกต์ (ตาม scope): เมนูค้นแบบ fuzzy ข้าม `node_modules`/`dist`/`.git` และ symlink เลือกด้วย ↑↓ Enter/Tab โฟลเดอร์เปิดลงไปทีละชั้นได้ ส่งเป็น path ไม่แนบเนื้อหา และบอก Agent ในท้ายข้อความว่าแต่ละ `@` คือไฟล์หรือโฟลเดอร์ (หรือไม่พบ) พาธนอกโปรเจกต์ถูกปฏิเสธฝั่ง main
- ช่องพิมพ์ใส่สีตอนพิมพ์: `/คำสั่ง` ตามชนิด (Mochi, command, skill, ไม่รู้จัก) และ `@พาธ` ตามที่ชี้ไป (ไฟล์, โฟลเดอร์, ไม่พบ) ผ่านชั้นสีด้านหลังช่องพิมพ์ ใช้เฉพาะเมื่อมีสิ่งที่ต้องใส่สี
- skill ใหม่ 3 ตัวใน `.agents/skills`: `ui-ux-design` (หลักการและ checklist ออกแบบ/รีวิว UI-UX จาก NN/g, WCAG 2.2, motion, Thai, แอปลอยบนจอ), `design-check` (สคริปต์ตรวจ CSS เทียบ `DESIGN.md`) และ `doc-check` (สคริปต์ตรวจเอกสารเทียบโค้ด) พร้อม `npm run design:check` / `docs:check` ใน `npm run check` และ CI
- wobbly ตอนลากสไลม์ขณะเปิดแชทค้างไว้: แชทหน่วงและเอียง/ยืดตามแรงลากแล้วนิ่งลงแบบสปริง (นุ่มในขอบที่หน้าต่างมี) เคารพ `prefers-reduced-motion`
- Activity ของ agy (`stream-json`: tool call, เวลา, คำสั่งที่ขยาย) และ Codex (`exec --json`) นอกจาก Claude; คำอธิบาย skill แบบหลายบรรทัด (`description: >-`) อ่านได้แล้ว
- ปุ่ม **Activity** ใต้คำตอบของ Mochi (พับไว้ตั้งต้น): รายการ tool/skill/MCP/คำสั่ง/ค้นหาที่ Agent เรียก พร้อมสถานะและเวลา, ไฟล์ที่แก้ และ log ของ job เก็บไว้กับข้อความ (คอลัมน์ใหม่ `messages.activity`, migration อัตโนมัติ) Claude อ่านด้วย `stream-json` จึงเห็นความคืบหน้าของ job ระหว่างทำงานด้วย CLI อื่นมีเฉพาะ log ดิบ ข้อความที่มาจาก tool ถูกตัดความยาว ลบ secret และแสดงเป็นข้อความล้วนเท่านั้น
- เทส e2e ที่เปิดแอป Electron จริงด้วย Playwright (`npm run test:e2e`): บูต, แชทกับ CLI ปลอม, Edit/Undo และ Ask/Edit, ไฟล์แนบ, memory, sessions, ยกเลิกงาน, Playbook (ask/plan/canvas), ความปลอดภัยของ preload/CSP/IPC, เปิดแอปซ้ำ, hotkey, ฉาก 3D ระหว่างงาน, หน้า Achievements, วางรูปจากคลิปบอร์ด รวม 34 ข้อ ใช้โฟลเดอร์ข้อมูลชั่วคราวผ่านตัวแปร `MOCHI_USER_DATA`
- Playbook: ปุ่มใน Mochi พร้อมแถบขั้นตอน 6 ขั้น, บล็อก `mochi-ask` / `mochi-plan` / `mochi-canvas` ที่แสดงเป็นคำถาม แผน และ mock-up ให้ผู้ใช้เลือกด้วยปุ่ม
- สร้างเอกสารโปรเจกต์จากแม่แบบ (AGENTS, WORKFLOW, SECURITY, CODE_STYLE, ARCHITECTURE, DESIGN, FEATURE, ROADMAP, CHANGELOG) และไฟล์ที่ Agent อื่นโหลด (CLAUDE.md, GEMINI.md, Copilot, Cursor) ซึ่งชี้ไปที่ AGENTS.md โดยไม่เขียนทับของเดิม
- GitHub Actions CI: lint, format, test, build, ตรวจ skills และ `npm audit`
- Achievement 46 รายการพร้อมตำรามอนสเตอร์ และหน้า Achievements
- Companion: คำแนะนำตอนว่าง (git, พักสายตา, ภารกิจ, error ในคลิปบอร์ดแบบ opt-in), ท่าว่างใหม่, ซ้อมสกิล, ของกิน 4 ชนิด
- เอฟเฟกต์สกิลใหม่ 5 แบบ, มอนสเตอร์ 5 ชนิดบนพื้นป่า, intro วาร์ป และสไลม์โปร่งใสขึ้น
- Skills ของโปรเจกต์ 4 ตัวใน `.agents/skills` และตัวตรวจ/ซิงก์
- ESLint + Prettier พร้อมคำสั่ง `npm run lint`, `format`, `check`

### Changed
- เทสเดิมทั้งหมดติดแท็กหมวดในชื่อ (`[happy]` `[edge]` `[error]` `[notfound]` `[perf]` `[sec:Axx]` `[llm:LLMxx]`) เพิ่มเทส performance 10 ข้อ และ `npm run test:matrix` ตรวจความครอบคลุมใน CI
- จัดรูปแบบโค้ดทั้งโปรเจกต์ด้วย Prettier (ไม่เปลี่ยนพฤติกรรม)
- Battle Lab ใน sandbox: เลือกมอนสเตอร์/สกิล หยุด/ก้าวทีละเฟรม ปรับความเร็ว

### Security
- Mock-up จากโมเดลถูกกรอง (ตัด script, form, URL ภายนอก) และแสดงใน iframe sandbox ที่มี CSP `default-src 'none'`
- บล็อกของโมเดลถูกตรวจ schema และจำกัดขนาดก่อนแสดง
