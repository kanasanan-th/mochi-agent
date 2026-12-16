# CODE_STYLE.md

กฎการเขียนโค้ดและโครงโฟลเดอร์ เป้าหมายคือให้ developer คนอื่นอ่านง่ายและพัฒนาต่อได้ ถ้ากฎใดขัดกับ config ที่โปรเจกต์มีอยู่แล้ว (ESLint, Prettier, tsconfig, `.editorconfig`) ให้ยึด config และถ้าโปรเจกต์มีโครงสร้างเดิมอยู่แล้วให้ทำตามโครงเดิมก่อน การจัดโครงใหม่ต้องผ่านการอนุมัติแยกเป็นขั้นของตัวเอง

## 1. โครงโฟลเดอร์

ใช้ความหมายด้านล่างเมื่อ stack เกี่ยวข้อง (ไม่ต้องสร้างโฟลเดอร์ที่ยังไม่มีงาน) แนวคิด: **จัดตาม feature ที่ระดับบน และใช้โฟลเดอร์ตามหน้าที่ภายใน feature** ทิศการ import ไปทางเดียว `pages → components → services → repositories → libs` และ `types`, `validation`, `utils` ใช้ได้ทุกชั้น

| โฟลเดอร์ | หน้าที่ | ใส่อะไร | ห้ามใส่อะไร |
| --- | --- | --- | --- |
| `types/` | กำหนด type และ interface | type ของข้อมูล, DTO, enum, ค่าคงที่ของ type | logic หรือค่าที่ต้องรันจริง |
| `repositories/` | ชั้นเข้าถึงข้อมูล (CRUD) | query/คำสั่งอ่าน เขียน ลบ ต่อฐานข้อมูล ไฟล์ หรือ API ภายนอก; ไฟล์ตั้งชื่อ `*.repository.ts` | Business logic, การตัดสินใจทางธุรกิจ |
| `services/` | Business logic | กฎทางธุรกิจ, การประกอบหลาย repository, การตรวจสิทธิ์ตามกฎ; ไฟล์ตั้งชื่อ `*.service.ts` | การเข้าถึงข้อมูลตรงๆ (เรียกผ่าน repository), โค้ดแสดงผล |
| `libs/` | setup และไลบรารีกลางที่เรียกบ่อย | ตัวเชื่อมฐานข้อมูล, HTTP client, logger, ตัวห่อ SDK | Logic ของฟีเจอร์ใดฟีเจอร์หนึ่ง |
| `components/` | ส่วนประกอบย่อยของ UI | component ที่ใช้ซ้ำได้ ไม่รู้จักหน้าใดหน้าหนึ่ง | การเรียก API ตรงๆ, logic ธุรกิจ |
| `pages/` | หน้าจอที่ประกอบ component แล้ว | การประกอบ component, การดึงข้อมูลของหน้า, route | Logic ธุรกิจ (เรียก service/store แทน) |
| `context/` | บริบทหรือ global state (ถ้าใช้) | React context/provider, state ที่ใช้ทั้งแอปแต่เล็ก | state ใหญ่ที่ควรเป็น store |
| `store/` | config ของ Redux | `configureStore`, middleware, root reducer, types ของ state | reducer ของฟีเจอร์ (ไปที่ `slices/`) |
| `store/slices/` | reducer หรือ slice ที่ใช้ใน Redux | slice ต่อ feature, selector, thunk | การเรียก API ตรงๆ (ใช้ service) |
| `validation/` | ตรวจสอบข้อมูล | schema (zod/yup/joi), ตัว validate input ทุกขอบเขต (API, ฟอร์ม, ไฟล์, ผลของโมเดล) | Logic ธุรกิจ |
| `utils/` | ฟังก์ชันช่วยเหลือล้วนๆ | pure function (จัดรูปแบบ, คำนวณ, แปลงข้อมูล) | การเชื่อมต่อข้อมูลหรือ side effect |

**โฟลเดอร์อื่นที่มักต้องใช้** (เพิ่มเมื่อจำเป็น): `routes/` หรือ `controllers/` (ชั้นรับ request บางๆ แล้วเรียก service), `middleware/` (auth, rate limit, error handler), `config/` (อ่านค่าตั้งและตรวจ env ตอนเริ่ม), `constants/` (ค่าคงที่ที่มีชื่อ), `errors/` (error class เช่น `NotFoundError`, `ValidationError`), `mappers/` (แปลงระหว่าง DB model กับ DTO), `hooks/` (React hooks), `assets/` (ภาพ ฟอนต์), `tests/` หรือ `__tests__/` (สะท้อนโครงของ src), `docs/` (เอกสารเสริมของ ARCHITECTURE.md), `scripts/` (เครื่องมือ dev ไม่ถูกส่งมอบ)

**โครงตัวอย่างแบบ feature-first**

```
src/
  features/
    orders/
      types/order.types.ts
      validation/order.validation.ts
      repositories/order.repository.ts
      services/order.service.ts
      components/OrderList.tsx
      pages/OrdersPage.tsx
  libs/db.ts
  utils/format-date.ts
```

กฎย่อย: entry point บาง (รับค่า เรียกฟังก์ชัน ส่งผล) · ไฟล์หนึ่งหน้าที่ · ลึกไม่เกิน 3-4 ระดับ · หลีกเลี่ยงโฟลเดอร์รวมมั่ว (`common`, `helpers`, `misc`) · โฟลเดอร์ที่ชื่อไม่บอกหน้าที่ให้มี README สั้นๆ

## 2. การตั้งชื่อ

- ไฟล์: `kebab-case` หรือตามที่โปรเจกต์ใช้ (React component ใช้ `PascalCase`) ลงท้ายตามหน้าที่ `.repository`, `.service`, `.types`, `.validation`, `.test`
- ตัวแปรและฟังก์ชันสื่อเจตนา (`retryCount`, `isExpired`, `findOrderById`) ตัวแปร boolean อ่านเป็นคำถาม (`is`, `has`, `can`) หลีกเลี่ยงตัวย่อที่ไม่เป็นสากล
- ค่าคงที่เป็น `UPPER_SNAKE_CASE` หรือตามภาษา; ไม่มี magic number/string ในโค้ด

## 3. Comment

- **ฟังก์ชันที่ชื่อและ type สื่อความหมายอยู่แล้ว ไม่ต้อง comment**
- ถ้า logic ซับซ้อน โดยเฉพาะ **business logic ใน service** ให้อธิบายด้วยบล็อก `/* ... */` เหนือฟังก์ชันหรือก้อนที่ซับซ้อน บอก **ทำไม** (กฎธุรกิจ, เงื่อนไขขอบ, สมมติฐาน, ลำดับที่สำคัญ) ไม่ใช่ว่าโค้ดทำอะไรทีละบรรทัด
- ใช้ `//` สั้นๆ ได้สำหรับหมายเหตุบรรทัดเดียว ห้ามทิ้งโค้ดที่ถูก comment ออกไว้
- `TODO` ต้องมีชื่อเจ้าของหรือ issue (`TODO(name): ...`)

```ts
/*
 * ส่วนลดสมาชิกคำนวณจากยอดก่อนภาษี แล้วจึงจำกัดไม่ให้เกิน 30% ของยอดรวม
 * เพราะสัญญากับพาร์ตเนอร์กำหนดเพดานไว้ ลำดับนี้สลับไม่ได้
 */
function applyMemberDiscount(order: Order, tier: Tier): Money { ... }
```

## 4. ชนิดข้อมูลและความปลอดภัยของโค้ด

- **ห้ามใช้ `any`** ใช้ type ที่ถูกต้อง, `unknown` แล้ว narrow, generic, หรือ type ที่ได้จาก schema (`z.infer`) ถ้าจำเป็นจริงต้องมี comment บอกเหตุผล
- เปิด `strict` ใน `tsconfig.json`; หลีกเลี่ยง `as` แบบบังคับ และ non-null `!`
- ตรวจข้อมูลที่เข้ามาที่ขอบเขต (validation/) แล้วเชื่อใจภายใน
- จัดการ error ที่จุดที่ทำอะไรได้ ใส่บริบทเมื่อ throw ซ้ำ ไม่กลืน error เงียบๆ ใช้ error class เฉพาะ (`NotFoundError`)
- ไม่ mutate argument; ใช้ฟังก์ชันบริสุทธิ์ในชั้น utils/services เท่าที่ทำได้

## 5. การจัดรูปแบบและตรวจโค้ด

- เขียนเสร็จทุกครั้งต้อง **format ด้วย Prettier** และผ่าน **ESLint** และ **TypeScript** (`tsc --noEmit`) ก่อนส่งงาน
- ห้ามจัดรูปแบบไฟล์ที่ไม่เกี่ยวกับงาน (ทำให้ diff รก) ถ้าต้องจัดรูปแบบทั้งโปรเจกต์ ให้แยกเป็น commit ของตัวเอง
- รันตรวจทั้งหมดด้วยคำสั่งเดียว (`npm run check` หรือเทียบเท่า) ซึ่ง CI รันเช่นเดียวกัน

## 6. ทดสอบ

- เทสอยู่ใกล้หรือสะท้อนโครงของโค้ด ตั้งชื่อ `*.test.*` ติดแท็กหมวดในชื่อเทส (`[happy]`, `[error]`, `[notfound]`, `[perf]`, `[sec:A05]`)
- เทสต้องเป็น deterministic ไม่พึ่งเครือข่ายจริง ใช้ fake/stub และโฟลเดอร์ชั่วคราวที่ลบหลังเทส
- เคสที่ต้องมีดู [WORKFLOW.md](WORKFLOW.md) ขั้นที่ 5

## 7. Git และการส่งงาน

- หนึ่ง commit หนึ่งเรื่อง ข้อความบอกว่า "ทำไม" (รูปแบบ `type: summary` เช่น `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`)
- ก่อนส่ง: gate ผ่าน, diff อ่านทวนแล้ว (ไม่มี debug, ไม่มีโค้ดที่ comment ทิ้ง, ไม่มีไฟล์ที่ไม่เกี่ยว), CHANGELOG.md อัปเดต
