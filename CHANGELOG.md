# Changelog

รูปแบบตาม [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) และใช้ [Semantic Versioning](https://semver.org/) เมื่อออกเวอร์ชัน

## [Unreleased]

### Fixed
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
