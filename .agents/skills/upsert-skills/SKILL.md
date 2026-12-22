---
name: upsert-skills
description: Create, update, or review agent skills (SKILL.md and its scripts/, references/, assets/) following the agentskills.io specification. Use when the user asks to make a new skill, improve or fix an existing skill, audit or review a skill, or tune a skill description so it triggers correctly. Thai triggers - "สร้าง skill", "ทำ skill", "ปรับปรุง skill", "แก้ skill", "รีวิว skill", "ตรวจ skill". Not for using a skill to do its own task, or for writing general documentation.
---

# Instruction

ข้อกำหนดและการทำงานเบื้องต้นสามารถปฏิบัติตามไฟล์นี้ได้ แต่ให้ตรวจสอบข้อมูลจาก official จาก [agentskills.io](https://agentskills.io/home) ถ้ามีหลักการไหนที่ขัดแย้งกันให้ยึดจาก official เป็นหลัก

## เลือกโหมดก่อนเริ่ม

ถ้าผู้ใช้ไม่ได้บอกชัด ให้ถามก่อนว่าต้องการ **สร้างใหม่ (Create)**, **ปรับปรุงของเดิม (Update)** หรือ **ตรวจสอบ (Review)** แล้วทำตาม workflow ของโหมดนั้น

## Create Workflow (สร้าง skill ใหม่)

1. ถามความต้องการของผู้ใช้ว่าต้องการสร้าง skill เกี่ยวกับอะไร
2. ถามเจาะลึกว่าอยากให้ skill ทำอะไรกับส่วนที่เกี่ยวข้อง
3. ถามผู้ใช้ว่ามีอ้างอิง License ไหมหรือต้องการเปิดให้ใช้งานได้ฟรี
4. ถ้าผู้ใช้เลือกให้เปิดใช้งานได้ฟรี ให้ทำตัวเลือกของ open-source license พร้อมอธิบายสั้นๆ ว่าแต่ละ license ต่างกันยังไง โดยเริ่มต้นที่ license ดังนี้
   - [MIT License](https://mit-license.org)
   - [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0)
   - [GPL / LGPL / AGPL](https://www.gnu.org/licenses/licenses.html)

5. ทำการ research ข้อมูลจากแหล่งเอกสาร official ในเรื่องนั้นรวมถึงเอกสารที่มีความเกี่ยวข้องต่างๆ เช่น เอกสารที่พูดในเรื่องของ KPI, เอกสารขั้นตอนในการทำงานจริง, เอกสารหลักฐานและการประเมินผล
6. สกัดข้อมูลที่ได้จากการ research ในขั้นตอนที่ 5 ออกมาเป็น best practice โดยมีหัวข้อเป็นดังต่อไปนี้
   - จุดเด่นและปัญหารวมถึงการแก้ที่ได้ผล
   - ตั้งเป้าหมาย KPI เพื่อตรวจสอบสิ่งที่ทำ
   - ขั้นตอน workflow ในการทำ
   - อื่นๆ

7. เขียน skill ตามข้อกำหนดใน Rule For Interview ข้อ 4–7 แล้วทำ [Validate Checklist](#validate-checklist)
8. สอบถามผู้ใช้งานว่าต้องการทดสอบ skill ที่สร้างไหม
9. ถ้าต้องการทดสอบ skill ให้ผู้ใช้เลือกขนาดและความฉลาดของ model รวมถึงเคสที่แนะนำด้วย
10. สรุปผลและแสดงตัวอย่างของการทดสอบ

## Update Workflow (ปรับปรุง skill เดิม)

ไม่ต้องถามเรื่อง License ถ้า skill เดิมมี license อยู่แล้ว ให้คงไว้

1. อ่าน skill เดิมทั้งหมด (SKILL.md และไฟล์ใน scripts/, references/, assets/) แล้วถามผู้ใช้ว่าต้องการแก้อะไรและเพราะอะไร (เช่น ไม่ถูกเรียกใช้, ผลลัพธ์ผิด, ข้อมูลล้าสมัย)
2. ถ้าจำเป็นให้ research จาก official เฉพาะหัวข้อที่จะแก้ (ขั้นตอน 5–6 ของ Create Workflow)
3. สรุปแผนการแก้ที่จะทำให้ผู้ใช้ยืนยันก่อน โดยระบุไฟล์และส่วนที่จะเปลี่ยน
4. แก้เท่าที่ตกลงกัน ไม่เปลี่ยน `name` ถ้าผู้ใช้ไม่ได้ขอ เพราะกระทบการเรียกใช้และชื่อโฟลเดอร์
5. ตรวจว่าไม่มี regression: ส่วนที่เคยทำงานได้ยังอยู่ และลิงก์ไปไฟล์ใน references/ ยังถูกต้อง
6. ทำ [Validate Checklist](#validate-checklist) แล้วสรุปสิ่งที่เปลี่ยนเป็นรายการ before/after
7. ถ้ามี skill ฉบับสำเนาในหลายที่ (เช่น `.claude/` กับ `.agents/`) ให้ถามว่าต้นฉบับคือที่ไหน แล้ว sync ให้ตรงกัน

## Review Workflow (ตรวจสอบ skill)

โหมดนี้ **อ่านอย่างเดียว** ห้ามแก้ไฟล์จนกว่าผู้ใช้จะอนุมัติ

1. อ่าน skill ทั้งหมดรวมถึงไฟล์ย่อย และเปรียบเทียบกับ official ตาม Rule For Interview ข้อ 4
2. ตรวจตาม [Validate Checklist](#validate-checklist) และตรวจเพิ่ม: description ทำให้ถูกเรียกใช้ตรงเรื่องไหม, คำสั่งกำกวมหรือตรวจผลไม่ได้, ลำดับ workflow สมเหตุสมผลไหม, สำเนาในหลายที่ตรงกันไหม
3. รายงานผลเป็นรายการเรียงตามความสำคัญ แต่ละข้อมี: ตำแหน่ง (ไฟล์:บรรทัด), ปัญหา, ข้อเสนอแก้
4. ถามผู้ใช้ว่าจะให้แก้ข้อไหน แล้วต่อด้วย Update Workflow

## Validate Checklist

- `name`: ตัวพิมพ์เล็ก ตัวเลข และ `-` เท่านั้น ตรงกับชื่อโฟลเดอร์ ตามข้อจำกัดใน [specification](https://agentskills.io/specification)
- `description`: ไม่ว่าง ไม่เกิน 1024 ตัวอักษร บอกทั้งสิ่งที่ skill ทำและเมื่อไรควรใช้ มีวลี trigger ที่ผู้ใช้พูดจริง
- SKILL.md ไม่เกิน 500 บรรทัด ถ้าเกินให้แยกไป references/
- ลิงก์ไปไฟล์ใน skill เป็น relative path และไฟล์มีอยู่จริง
- ไม่มีตัวอักษรหลุดหรือ markdown เสีย
- ถ้ามีสำเนาหลายที่ ให้ `diff` แล้วต้องตรงกัน

## Rule For Interview

1. ถามจุดประสงค์ต่อการทำ skill ต่อผู้ใช้ก่อนว่าต้องการสร้าง, อัพเดตหรือแก้ไข ถ้าผู้ใช้ไม่บอก

2. เมื่อต้องการสอบถามผู้ใช้ ให้ใช้เครื่องมือถามตอบแบบตัวเลือกและรับคำตอบแบบปลายเปิดจากผู้ใช้ด้วย ถ้า agent ไม่มีเครื่องมือเหล่านี้ ให้ถามเป็นข้อความธรรมดาแทน
   - Claude Code `AskUserQuestion`
   - Codex `request_user_input`
   - Gemini CLI `ask_user`
   - OpenCode `question`
   - Cursor `AskQuestion`

3. เมื่อต้องการสืบค้นข้อมูลหรือ research เอกสารเพิ่มเติม ให้ใช้เครื่องมือค้น web ถ้าไม่มีให้แจ้งผู้ใช้และขอเอกสารอ้างอิงมาแทน
   - Claude Code `WebSearch`
   - Codex `web_search`
   - Gemini CLI `google_web_search`
   - OpenCode `websearch`

4. ปฏิบัติตามข้อจำกัดของ skill ตามที่ official ได้กำหนด เช่น
   - [ข้อจำกัดการเขียน Field](https://agentskills.io/specification)
   - [รูปแบบการเขียนตามลักษณะของการทำ skill ในแต่ละงาน](https://agentskills.io/skill-creation/best-practices)
   - [การปรับปรุงการ activate skill](https://agentskills.io/skill-creation/optimizing-descriptions)
   - [การประเมินผลลัพธ์จากการใช้งาน skill](https://agentskills.io/skill-creation/evaluating-skills)
   - [การใช้งาน script](https://agentskills.io/skill-creation/using-scripts)

5. เมื่อมีส่วนเกี่ยวข้องที่เกี่ยวกับ code ให้ทำเป็น scripts/

6. เมื่อ instruction มีความยาวเกิน 500 บรรทัดหรือ 5000 token ให้ใช้งาน references/ อ้างอิงตามสิ่งที่ Agent จำเป็นต้องใช้งานเมื่อจำเป็น

7. เมื่อมีการสร้างไฟล์รายงานหรือ template ให้เน้นใช้งาน html, css หรือ pdf เป็นหลัก
