# Question bank

Pick from this list only after the gate in SKILL.md says "ask". Rewrite each question in the user's words and for their project. Put the recommended option first and say why.

## Goal

- Who will use this, and what are they trying to get done?
- What should be different for them after this ships?
- What is the one thing that must work for you to call it a success?

## Scope and non-goals

- Which of these must be in the first version, and which can wait? (multi)
- Is anything here explicitly out for now?
- Should this replace the current behaviour or sit next to it?

## Things and data

- Which existing screens, files or APIs does this touch?
- Is there data that must be kept, migrated or never exposed?
- Where does the data come from, and how big can it get?

## Constraints

- Any stack, library or licence limits?
- Any deadline or size of change you want to stay under?
- Does it need to work offline, on other systems, or with a screen reader?

## Success and acceptance

- How will we both check it works? A test, a command, a screenshot, or you trying it?
- What should happen when it fails (no data, no network, bad input)?
- What is too slow, and how fast is fast enough?

## Risk

- Does this handle personal data, secrets, money or deletion?
- What is the worst thing that could happen if it goes wrong, and can it be undone?

## Conflicts (one question, not a round)

- "You said A earlier and B now. They cannot both hold. Which one should win?"
- "The repo does X but you described Y. Which one is right?"

## Good and bad rounds

Too many (do not do this): five questions, each with three or four options and an "other" box, covering goal, stack, MVP features, backend and theme at once, before reading the repo.

Better: read the repo, then ask the two or three questions that change the build.

```mochi-ask
{
  "title": "ขอถามก่อนเริ่ม",
  "questions": [
    {
      "id": "goal",
      "text": "เป้าหมายหลักของหน้านี้คืออะไร? (เลือกตัวเลือกแรกถ้าไม่แน่ใจ: เหมาะกับโปรเจกต์ที่เป็นเครื่องมือภายใน)",
      "type": "choice",
      "options": [
        { "value": "builder", "label": "ตัวสร้างหน้าจอแบบลากวาง ส่งออกโค้ดได้", "recommended": true },
        { "value": "wireframe", "label": "ผืนผ้าใบร่างโครงหน้าจอ ไม่ต้องส่งออกโค้ด" }
      ]
    },
    {
      "id": "mvp",
      "text": "ฟีเจอร์ชุดแรกที่ต้องมีเลยคืออะไร?",
      "type": "multi",
      "options": [
        { "value": "drag", "label": "ลาก วาง และลบองค์ประกอบ", "recommended": true },
        { "value": "export", "label": "ส่งออกเป็น JSX/TSX", "recommended": true },
        { "value": "undo", "label": "Undo/Redo" }
      ]
    },
    { "id": "limits", "text": "มีข้อจำกัดอื่นที่ต้องรู้ไหม?", "type": "text", "required": false }
  ]
}
```
