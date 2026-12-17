# Skill, slash command และ Activity ของแต่ละ Agent

Agent แต่ละตัวเก็บ skill/คำสั่งไว้ที่ต่างกันและรับ `/ชื่อ` ต่างกัน Mochi จึงแยกวิธีตามตัว (เมนู `/` และ `listTools` ในโค้ดคือ `src/main/services/tools.service.ts`)

| Agent | Mochi อ่าน skill/คำสั่งจาก | เมื่อพิมพ์ `/ชื่อ` | Activity (รายการเครื่องมือ) | ตรวจกับ CLI จริงแล้ว |
| --- | --- | --- | --- | --- |
| **agy** (Antigravity) | `.agents/skills` ของโปรเจกต์, `~/.gemini/config/skills`, skill ที่มากับแอป `~/.gemini/antigravity/builtin/skills` (เช่น `swarm`) | **ส่ง `/ชื่อ` เป็นบรรทัดแรกของ prompt ตามเดิม** ให้ agy ขยายเอง (ตามด้วยบริบทของ Mochi) | `--output-format stream-json`: tool call, เวลา และคำสั่งที่ agy ขยายจริง (`expanded_commands`) | ใช่ (รุ่น hydrogen, effort low) |
| **Claude Code** | `.claude/skills`, `~/.claude/skills`, `.claude/commands`, `~/.claude/commands` (+ `.agents`, `.codex` ที่ Mochi อ่านได้) | Mochi แปะเนื้อหา SKILL.md/คำสั่งเข้า prompt เอง | `--output-format stream-json --verbose` | ไม่ (เครื่องที่พัฒนาไม่มี `claude`) |
| **Codex** | `~/.codex/skills`, `.agents/skills`, `~/.codex/prompts` | แปะเนื้อหาเข้า prompt | `exec --json` (คำตอบยังมาจากไฟล์ `-o`) ถ้า Codex ไม่รู้จัก `--json` จะรันซ้ำโดยไม่มีรายการเครื่องมือ | ไม่ |
| **Gemini CLI**, **OpenCode**, **Ollama** | อ่านชุดทั่วไปเหมือน Claude/Codex | แปะเนื้อหาเข้า prompt | มีเฉพาะ log ดิบของ job | ไม่ |

## ทำไม `/swarm` ของ agy เดิมไม่ทำงาน
- `swarm` เป็น skill ที่มากับ Antigravity และตั้ง `disable-model-invocation: true` จึง **เริ่มได้เฉพาะเมื่อผู้ใช้พิมพ์ `/swarm` เป็นข้อความนำ** โมเดลเรียกเองไม่ได้
- Mochi เคยห่อข้อความผู้ใช้ไว้กลาง prompt (หลัง system prompt และประวัติ) agy จึงเห็น `/swarm` เป็นตัวอักษรธรรมดา ทดสอบจริง: skill แบบเดียวกันตอบถูกเมื่อ `/ชื่อ` อยู่ต้นข้อความ และไม่ทำงานเมื่อถูกห่อ
- Mochi เดิมไม่อ่านโฟลเดอร์ skill ของ agy ด้วย (`~/.gemini/...`) เมนู `/` จึงไม่เห็น `swarm`

## ที่ยังไม่ได้ตรวจ
- `swarm` ทำงานจนจบได้หรือไม่ภายใต้ `--sandbox` ของ Mochi (ใช้โควต้าหนัก จึงไม่ได้รันจริง)
- รูปแบบ event ของ Claude, Codex เขียนตามเอกสารและเทสด้วย fixture ถ้าเวอร์ชันที่ใช้ต่างไป รายการเครื่องมือจะว่าง แต่คำตอบยังมาปกติ
- Gemini CLI และ OpenCode ยังไม่ทำ Activity (ไม่มี CLI ให้ตรวจ และการเปลี่ยนรูปแบบเอาท์พุตเสี่ยงทำให้คำตอบพัง)
