# Stationery Depot

ระบบบริหารคลังสินค้าและจุดขาย สำหรับร้านเครื่องเขียน พัฒนาด้วย Node.js, Express และ PostgreSQL โดยเน้นความถูกต้องของสต็อก การติดตามต้นทุนแบบ FIFO และการทำงานร่วมกันระหว่างแคชเชียร์กับผู้จัดการ

## ภาพรวมระบบ

ระบบรองรับกระบวนการหลักตั้งแต่รับสินค้าเข้าคลังจนถึงขายสินค้าและตรวจสอบย้อนหลัง:

```text
เพิ่มสินค้า/สร้างคำสั่งซื้อ
        |
        v
ตรวจรับสินค้าเข้า -> เพิ่มล็อต FIFO และสต็อก
        |
        v
ขายสินค้าผ่าน POS -> ตัดสต็อกตามล็อต
        |
        v
ขอคืนสินค้า -> Manager อนุมัติ/ไม่อนุมัติ
        |
        v
คืนสินค้าเข้าสต็อกและบันทึก Audit Log
```

## ฟังก์ชันหลัก

### 1. Inventory Dashboard

- แสดงจำนวนสินค้าทั้งหมดและสต็อกรวม
- แสดงสินค้าใกล้ถึงจุดสั่งซื้อและสินค้าหมดสต็อก
- แสดงสุขภาพสต็อกและหมวดหมู่สินค้า
- ค้นหาด้วยชื่อสินค้าหรือ SKU
- กรองตามหมวดหมู่
- แสดงสถานะสินค้าในตารางด้วยสีที่อ่านง่าย
- ส่งออกข้อมูลสินค้าเป็น CSV
- แสดงประวัติการเคลื่อนไหวของสต็อก
- มี badge แจ้งคำขอคืนสินค้าสำหรับ Manager

### 2. Product Catalog

- เพิ่มสินค้าใหม่
- แก้ไขข้อมูลสินค้า
- กำหนด SKU ชื่อสินค้า หมวดหมู่ ต้นทุน ราคาขาย และจุดสั่งซื้อ
- ป้องกัน SKU ซ้ำและตรวจสอบข้อมูลก่อนบันทึก

### 3. Purchasing

- สร้างคำสั่งซื้อจาก Supplier
- ระบุเลขที่เอกสาร ต้นทุน จำนวน และหมายเหตุ
- แสดงรายการสินค้าที่ควรสั่งซื้อ
- จัดการข้อมูล Supplier และประวัติการสั่งซื้อ
- คำสั่งซื้อจะยังไม่เพิ่มสต็อกจนกว่าจะตรวจรับจริง

### 4. Receiving

- แสดงคำสั่งซื้อที่รอตรวจรับ
- แสดงมูลค่ารอตรวจรับและประวัติรับสินค้า
- ยืนยันรับสินค้าโดยมีหน้าต่างตรวจสอบรายละเอียด
- เมื่อรับสำเร็จ ระบบจะสร้าง Inventory Lot และเพิ่มสต็อก
- หากระบบหรือเครือข่ายผิดพลาด จะไม่ปิดรายการโดยไม่แจ้งผล

### 5. Point of Sale (POS)

- ค้นหาสินค้าและกรองตามหมวดหมู่
- เพิ่มสินค้าเข้าตะกร้าและกำหนดจำนวน
- ตรวจสอบสต็อกก่อนขาย
- ป้องกันการกดชำระเงินซ้ำ
- ตัดสต็อกตามหลัก FIFO
- สร้างใบเสร็จและพิมพ์ใบเสร็จ
- แสดงยอดขายวันนี้ จำนวนบิล และจำนวนสินค้าที่ขาย
- ดูประวัติการขายและค้นหาด้วยเลขบิล
- ยกเลิกบิลโดยคืนสินค้าเข้าสต็อก

### 6. Return Request

- Cashier ส่งคำขอคืนสินค้าเป็นบางรายการได้
- Manager เห็น badge จำนวนคำขอที่รออนุมัติ
- Manager อนุมัติหรือไม่อนุมัติพร้อมเหตุผล
- การอนุมัติจะคืนสินค้าเข้าสต็อกตามล็อตเดิม
- การไม่อนุมัติจะไม่เปลี่ยนแปลงสต็อก
- Cashier ได้รับแจ้งผลบนหน้า POS
- แจ้งเตือนอัปเดตอัตโนมัติทุก 30 วินาที
- มีปุ่มรับทราบเพื่อไม่ให้แจ้งเตือนซ้ำ

### 7. Stocktake

- เปรียบเทียบยอดในระบบกับยอดตามล็อต
- บันทึกยอดที่นับได้จริงพร้อมหมายเหตุ
- แสดงส่วนต่างของสต็อก
- ปรับยอดและบันทึกประวัติอัตโนมัติ
- ใช้การกระทบยอดกับยอดรวมของล็อตเพื่อป้องกัน stock drift

### 8. User, Role และ Audit Log

- จัดการผู้ใช้และ Role
- กำหนดสิทธิ์แยกตามฟังก์ชัน
- บันทึกประวัติการขาย รับสินค้า แก้ไขสินค้า คืนสินค้า และเปลี่ยน Role
- แสดงรายละเอียด Audit Log เป็นภาษาไทย
- ส่งออก Audit Log เป็น CSV
- บัญชีหลัก `admin` ถูกป้องกัน ไม่สามารถลบ ลดสิทธิ์ หรือเปลี่ยนชื่อได้

### 9. Shop Profile Settings (การตั้งค่าข้อมูลร้านค้า)

- Admin สามารถตั้งค่าข้อมูลร้านค้าได้แก่ ชื่อร้าน, เลขประจำตัวผู้เสียภาษี (Tax ID), ที่อยู่ร้าน และเบอร์โทรศัพท์
- ข้อมูลจะแสดงผลบนหัวใบเสร็จรับเงิน (Receipt) ในระบบ POS และชื่อร้านค้าบนระบบ
- สิทธิ์การเข้าถึงและการปรับเปลี่ยนถูกจำกัดเฉพาะผู้ใช้งานระดับ Admin เท่านั้น
- บันทึกประวัติการเปลี่ยนแปลงลงใน Audit Log

## สิทธิ์ของผู้ใช้งาน

| Role      | สิทธิ์                                                            |
| --------- | ----------------------------------------------------------------- |
| Admin     | จัดการผู้ใช้, Role, ตั้งค่าร้านค้า, คลังสินค้า, จัดซื้อ, POS และรายงานขาย |
| Manager   | จัดการคลังสินค้า, จัดซื้อ, POS, รายงานขาย และอนุมัติคำขอคืนสินค้า |
| Inventory | จัดการคลังสินค้า, จัดซื้อ และรายงานขาย                            |
| Cashier   | ใช้งาน POS, ขายสินค้า, ส่งคำขอคืนสินค้า และส่งผลตรวจนับสต็อก      |
| Staff     | ส่งผลตรวจนับสต็อกเพื่อรอผู้มีสิทธิ์อนุมัติ                        |
| BA        | ดูรายงานขาย                                                       |

สิทธิ์ถูกตรวจสอบที่ Backend ด้วย middleware ไม่ได้พึ่งเฉพาะการซ่อนเมนูบนหน้าเว็บ

### Stocktake Approval

- Cashier และ Staff เริ่มรอบตรวจนับซึ่ง snapshot สินค้าเปิดขายทั้งคลัง ณ เวลาเริ่ม
- ผู้กรอกเห็นรายการสินค้าแต่ไม่เห็นยอดในระบบ เพื่อลดการนับตามตัวเลขเดิม; ระบบบันทึกร่างอัตโนมัติหลังหยุดพิมพ์ชั่วครู่และทำต่อหลัง refresh ได้
- แถบด้านล่างแสดงความคืบหน้าและสถานะบันทึก พร้อมเตือนก่อนออกเมื่อยังมีข้อมูลที่บันทึกไม่สำเร็จ
- ส่งรอบได้เมื่อกรอกยอดนับครบทุกสินค้า และการส่งไม่เปลี่ยนยอดสต็อกทันที
- Inventory หรือ Manager ตรวจสอบยอดระบบ ยอด FIFO ยอดนับจริง และหมายเหตุก่อนอนุมัติทั้งรอบหรือไม่อนุมัติ
- ผู้สร้างรอบเป็นผู้แก้/ส่งร่าง และไม่สามารถอนุมัติรอบที่ตนส่งได้
- เมื่ออนุมัติ ระบบปรับสินค้าและ FIFO ทุกชิ้นใน transaction เดียว พร้อมบันทึก Audit Log
- หากยอดเคลื่อนไหวระหว่างนับ ระบบเปิดเฉพาะรายการที่เปลี่ยนให้ตรวจใหม่ โดยเก็บผลรายการอื่นไว้
- ผู้ส่งได้รับแจ้งผลบนหน้า Stocktake และผู้อนุมัติเห็นจำนวนรอบค้างจากเมนู Inventory

## เทคโนโลยี

- Node.js
- Express 5
- PostgreSQL
- `pg` สำหรับเชื่อมต่อฐานข้อมูล
- `bcrypt` สำหรับ hash password
- `express-session` สำหรับ session authentication
- Bootstrap 5 และ CSS ที่พัฒนาขึ้นเฉพาะระบบ
- HTML/CSS/JavaScript ฝั่ง Frontend

## โครงสร้างไฟล์สำคัญ

```text
app.js                       Backend, API, authentication และ business logic
stock-utils.js               ฟังก์ชันคำนวณและตรวจสอบสต็อกตามล็อต
db.js                        โค้ดเชื่อมต่อฐานข้อมูลเดิม
public/index.html            Inventory Dashboard
public/purchasing.html       Purchasing และ Supplier Management
public/receiving.html        Receiving
public/pos.html              Point of Sale
public/stocktake.html        Stocktake
public/return-requests.html  อนุมัติคำขอคืนสินค้า
public/users.html            User, Role และ Audit Log
public/sales.html            Sales Reports
public/styles.css            Design system และ responsive styling
tests/                       Regression tests ของระบบสต็อก
backups/                     ไฟล์สำรองฐานข้อมูล
```

## การติดตั้ง

### สิ่งที่ต้องเตรียม

- Node.js
- PostgreSQL
- ฐานข้อมูลชื่อ `inven_project1003db`

### ติดตั้ง dependencies

```bash
npm install
```

### ตั้งค่า Environment

คัดลอก `.env.example` เป็น `.env` และกำหนดค่าฐานข้อมูลกับ session secret:

```env
NODE_ENV=development
PORT=3000
DB_USER=postgres
DB_HOST=localhost
DB_NAME=inven_project1003db
DB_PASSWORD=your-database-password
DB_PORT=5432
SESSION_SECRET=your-long-random-session-secret
```

ห้าม commit ไฟล์ `.env` หรือรหัสผ่านลง Git

### เริ่มระบบ

```bash
node app.js
```

เปิดใช้งานที่:

```text
http://localhost:3000/login.html
```

เมื่อ server เริ่มทำงาน ระบบจะตรวจสอบและสร้าง/ปรับปรุงตารางที่จำเป็น เช่น Inventory Lots, Audit Logs และ Return Requests ให้อัตโนมัติ

## การทดสอบ

ตรวจ syntax และรัน unit / regression tests:

```bash
node --check app.js
node --check public/dialog.js
npm test
```

รัน HTTP Integration Tests ครอบคลุมทุก Workflow หลักบนฐานข้อมูลทดสอบแยก (`*_test`):

```bash
# 1. สร้างฐานข้อมูลทดสอบชั่วคราว
createdb inven_project1003db_test
pg_dump --schema-only --no-owner --no-privileges inven_project1003db \
        | psql -q -v ON_ERROR_STOP=1 -d inven_project1003db_test

# 2. รัน Integration Tests ทั้งหมด (หรือรันแยกตาม suite)
npm run test:integration

# หรือระบุ suite ที่ต้องการรันเฉพาะเจาะจง:
INTEGRATION_TEST_DB=inven_project1003db_test \
        node --test tests/stocktake-approval.integration.test.js
INTEGRATION_TEST_DB=inven_project1003db_test \
        node --test tests/return-request-approval.integration.test.js
INTEGRATION_TEST_DB=inven_project1003db_test \
        node --test tests/product-deletion-approval.integration.test.js
INTEGRATION_TEST_DB=inven_project1003db_test \
        node --test tests/purchasing-pos-flow.integration.test.js

# 3. ลบฐานข้อมูลทดสอบเมื่อเสร็จสิ้น
dropdb inven_project1003db_test
```

Integration tests ทุกชุดมีระบบความปลอดภัยปฏิเสธฐานข้อมูลที่ชื่อไม่ลงท้าย `_test` และลบ fixture ทุกรายการที่สร้างขึ้นระหว่างทดสอบเมื่อจบการทำงาน

ชุดทดสอบครอบคลุม:

- **Regression Unit Tests**: การรวมยอดจาก Inventory Lots, การตรวจจับ stock mismatch, การขายแบบ FIFO, การคืนยอดสต็อก
- **Stocktake Approval Suite**: เริ่มรอบตรวจนับ, snapshot สินค้า, ตรวจสอบความครบถ้วนก่อนส่ง, ป้องกันสต็อกเปลี่ยนก่อนอนุมัติ, การอนุมัติ/ไม่อนุมัติ, ป้องกันตนเองอนุมัติรอบตนเอง, recount เฉพาะรายการที่ stock เคลื่อนไหว, และแจ้งผล
- **Return Request Suite**: Cashier ขาย POS ตัดสต็อกแบบหลายล็อต FIFO $\rightarrow$ ส่งคำขอคืนสินค้า $\rightarrow$ ป้องกันส่งซ้ำ/อนุมัติตัวเอง $\rightarrow$ Manager ไม่อนุมัติพร้อมเหตุผล (สต็อกไม่เปลี่ยน) $\rightarrow$ Manager อนุมัติคืนสินค้า (คืนเข้า FIFO Lots เดิมอย่างแม่นยำ) $\rightarrow$ ปรับสถานะบิล $\rightarrow$ แจ้งเตือน Cashier
- **Product Deletion Suite**: Staff ส่งคำขอลบสินค้า $\rightarrow$ ป้องกันส่งซ้ำ/อนุมัติตัวเอง $\rightarrow$ ไม่อนุมัติ $\rightarrow$ ตรวจจับข้อมูลประวัติที่เปลี่ยนแปลงระหว่างรอ (stale rejection) $\rightarrow$ อนุมัติแล้วซ่อนสินค้าออกจากแคตตาล็อก ปรับยอดคงเหลือเป็นศูนย์ และเก็บบิล รายการขาย ล็อต และประวัติการเคลื่อนไหวไว้ $\rightarrow$ บันทึก Audit Log
- **Purchasing & POS Flow Suite**: สั่งซื้อสินค้า (สต็อกไม่เพิ่ม) $\rightarrow$ ตรวจรับ PO (สร้าง FIFO Lot + ปรับสต็อก + บันทึก movement) $\rightarrow$ ป้องกันรับซ้ำ $\rightarrow$ ขาย POS ห้ามขายเกินสต็อกและตัดล็อต FIFO เก่าสุดก่อน $\rightarrow$ ยกเลิกบิลโดย Manager (คืนสต็อกเข้าล็อตเดิมแม่นยำ)

ผลการตรวจล่าสุด:

- Unit Regression Tests: `8 passed, 0 failed`
- HTTP Integration Tests: `20 passed, 0 failed`

## Workflow สำหรับสาธิต

1. Login ด้วย Manager หรือ Admin
2. เพิ่มสินค้าและกำหนดจุดสั่งซื้อ
3. สร้างคำสั่งซื้อใน Purchasing
4. ตรวจรับสินค้าใน Receiving
5. ตรวจยอดที่ Dashboard และ Stocktake
6. Login ด้วย Cashier และขายสินค้าผ่าน POS
7. ส่งคำขอคืนสินค้าบางรายการ
8. Login ด้วย Manager และอนุมัติหรือไม่อนุมัติ
9. กลับไปหน้า POS ของ Cashier เพื่อดูแจ้งเตือน
10. เปิด Audit Log เพื่อดูประวัติการดำเนินการ

## ความถูกต้องของสต็อก

ระบบใช้ `inventory_lots` เป็นแหล่งข้อมูลสำหรับต้นทุนและจำนวนคงเหลือ โดย:

- รับสินค้าเป็นล็อตใหม่
- ขายสินค้าแบบ FIFO จากล็อตเก่าสุดก่อน
- คืนสินค้าเข้าล็อตเดิมเมื่อทำได้
- ตรวจสอบความต่างระหว่าง `products.current_stock` และยอดรวมล็อต
- กระทบยอดก่อนการเขียนข้อมูลที่มีความเสี่ยงสูง
- บันทึกการแก้ไขที่สำคัญลง Audit Log

แนวทางนี้ช่วยลดปัญหา stock drift และทำให้ตรวจสอบย้อนหลังได้

## Backup ฐานข้อมูล

มี backup เวอร์ชันล่าสุดอยู่ใน:

```text
backups/inventory-stable-20260925-175859.dump
```

สร้าง backup ใหม่:

```bash
export PGPASSWORD='your-database-password'
pg_dump --format=custom --no-owner --no-privileges \
  --host=localhost --port=5432 --username=postgres \
  --file=backups/inventory-stable-$(date +%Y%m%d-%H%M%S).dump \
  inven_project1003db
unset PGPASSWORD
```

ตรวจสอบ archive:

```bash
pg_restore --list backups/inventory-stable-20260925-175859.dump
```

## สถานะโครงการ

ระบบผ่านการตรวจสอบแล้วในระดับ:

- Functional workflow หลัก
- Stock consistency regression tests
- Authentication และ role guard
- Notification workflow ระหว่าง Cashier และ Manager
- Error recovery ในการขาย รับสินค้า ตรวจนับ และคืนสินค้า
- Page smoke test จาก server จริง
- Database backup

ส่วนที่เหมาะสมสำหรับการพัฒนาต่อ:

- เพิ่ม integration tests ที่ใช้ฐานข้อมูลทดสอบจริง
- เพิ่ม automated end-to-end tests ด้วย browser automation
- เพิ่ม dashboard รายได้และกำไรเชิงบริหาร
- เพิ่มระบบกำหนดรอบ backup อัตโนมัติ
- เพิ่ม deployment configuration สำหรับ production

# Stationery Depot

ระบบจัดการคลังสินค้าและจุดขายสำหรับร้านเครื่องเขียน พัฒนาด้วย Node.js, Express และ PostgreSQL โดยออกแบบให้รองรับการทำงานตั้งแต่การเพิ่มสินค้า สั่งซื้อ รับสินค้า ขายสินค้า ตรวจนับสต็อก ไปจนถึงการคืนสินค้าและอนุมัติคำขอคืนสินค้า

## ภาพรวมโครงการ

Stationery Depot ช่วยลดความผิดพลาดของสต็อกด้วยการใช้ระบบคลังแบบ FIFO และมีการตรวจสอบยอดสินค้าเทียบกับล็อตก่อนการเปลี่ยนแปลงที่สำคัญ เช่น การขาย การรับสินค้า การคืนสินค้า และการตรวจนับ

ระบบมีการกำหนดสิทธิ์ตาม Role, บันทึก Audit Log และแจ้งเตือนระหว่างแคชเชียร์กับผู้จัดการเมื่อมีคำขอคืนสินค้า

## เทคโนโลยีที่ใช้

- Node.js
- Express 5
- PostgreSQL
- `pg` สำหรับเชื่อมต่อฐานข้อมูล
- `bcrypt` สำหรับเข้ารหัสรหัสผ่าน
- `express-session` สำหรับจัดการ Session
- Bootstrap 5 และ CSS ที่พัฒนาขึ้นเอง
- Node.js Test Runner สำหรับ regression tests

## ฟังก์ชันหลัก

### 1. Dashboard คลังสินค้า

- แสดงจำนวนสินค้าทั้งหมด
- แสดงสินค้าที่ใกล้ถึงจุดสั่งซื้อ
- แสดงสินค้าที่หมดสต็อก
- แสดงจำนวนสต็อกรวม
- แสดงสุขภาพสต็อกและหมวดหมู่สินค้า
- ค้นหาสินค้าด้วยชื่อหรือ SKU
- กรองสินค้าตามหมวดหมู่
- ส่งออกข้อมูลสินค้าเป็น CSV
- แสดงรายการที่ต้องสั่งซื้อและลิงก์ไปยัง Purchasing
- แสดง Badge คำขอคืนสินค้าสำหรับผู้มีสิทธิ์จัดการคลัง

### 2. Catalog สินค้า

- เพิ่มสินค้าใหม่
- แก้ไขข้อมูลสินค้า
- กำหนด SKU, ชื่อสินค้า, หมวดหมู่, ต้นทุน, ราคาขาย และจุดสั่งซื้อ
- เปิดหรือปิดการขายสินค้า
- ป้องกันข้อมูลสินค้าที่ไม่ถูกต้องด้วย validation

### 3. Purchasing

- สร้างคำสั่งซื้อจาก Supplier
- ระบุเลขที่เอกสารและช่องทางติดต่อ
- ระบุสินค้า ต้นทุน และจำนวนที่สั่ง
- แสดงรายการสินค้าที่ถึงจุดสั่งซื้อ
- จัดการข้อมูล Supplier
- ดูประวัติการสั่งซื้อของ Supplier
- สินค้าจะยังไม่เพิ่มเข้าสต็อกจนกว่าจะตรวจรับ

### 4. Receiving

- แสดงคำสั่งซื้อที่รอตรวจรับ
- แสดงมูลค่ารอตรวจรับ
- ยืนยันรับสินค้าเข้าคลังผ่านหน้าต่างยืนยัน
- บันทึก Lot และต้นทุนสินค้า
- แสดงประวัติรับสินค้าเข้า
- ป้องกันการกดยืนยันซ้ำ
- หาก API หรือเครือข่ายล้มเหลว รายการจะยังอยู่ให้ลองใหม่

### 5. Point of Sale (POS)

- ค้นหาสินค้าด้วยชื่อหรือ SKU
- กรองตามหมวดหมู่
- เพิ่มสินค้าเข้าตะกร้า
- จำกัดจำนวนขายไม่ให้เกินสต็อก
- คำนวณยอดรวมอัตโนมัติ
- ชำระเงินและตัดสต็อกแบบ FIFO
- ป้องกันการกดชำระเงินซ้ำ
- แสดงใบเสร็จและสั่งพิมพ์ได้
- ดูประวัติการขาย
- ยกเลิกบิลตามสิทธิ์
- ขอคืนสินค้าบางส่วนสำหรับแคชเชียร์
- คืนสินค้าโดยตรงสำหรับผู้มีสิทธิ์จัดการคลัง

### 6. Return Request

- แคชเชียร์ส่งคำขอคืนสินค้าบางส่วนพร้อมเหตุผล
- Manager หรือ Inventory ตรวจสอบคำขอ
- แสดงชื่อสินค้า, SKU และจำนวนที่ขอคืน
- อนุมัติแล้วจึงคืนสินค้าเข้าสต็อก
- ไม่อนุมัติจะไม่เปลี่ยนแปลงสต็อก
- แคชเชียร์ได้รับแจ้งผลบนหน้า POS
- แจ้งเตือนอัปเดตอัตโนมัติทุก 30 วินาที
- กดรับทราบเพื่อไม่ให้แจ้งเตือนซ้ำ
- ทุกการส่งคำขอ อนุมัติ และไม่อนุมัติถูกบันทึกใน Audit Log

### Product Deletion Approval

- ผู้มีสิทธิ์ Inventory ส่งคำขอลบสินค้าโดยระบุเหตุผล
- ผู้มีสิทธิ์ Inventory ตรวจสอบและอนุมัติหรือไม่อนุมัติจากหน้า Product Delete Requests
- ผู้ส่งคำขอไม่สามารถอนุมัติคำขอของตัวเองได้
- เมื่ออนุมัติ จะลบสินค้า ล็อต FIFO รายการขาย รายการจัดซื้อ และประวัติปรับสต็อกที่เกี่ยวข้องใน transaction เดียว
- ยอดหัวบิลจะถูกปรับตามรายการที่ลบ และลบบิลที่ไม่เหลือรายการสินค้า
- หากข้อมูลหรือประวัติเปลี่ยนระหว่างรออนุมัติ ต้องส่งคำขอใหม่
- ผู้อนุมัติเห็นจำนวนคำขอค้างจาก badge และผู้ส่งได้รับแจ้งผลพร้อมกดรับทราบ
- ทุกการส่งคำขอ อนุมัติ และไม่อนุมัติถูกบันทึกใน Audit Log

### 7. Stocktake

- เปรียบเทียบยอดในระบบกับยอดตามล็อต
- ค้นหาสินค้าเพื่อตรวจนับ
- บันทึกยอดที่นับได้และหมายเหตุ
- ปรับยอดให้สอดคล้องกับผลตรวจนับ
- ตรวจสอบและ reconcile ยอดสินค้าเทียบกับล็อต FIFO
- แสดงผลต่างระหว่างยอดในระบบกับยอดตามล็อต

### 8. User และ Role Management

- เพิ่มผู้ใช้งาน
- แก้ไขข้อมูลผู้ใช้
- กำหนด Role
- สร้างและแก้ไข Role
- แสดงจำนวนผู้ใช้ในแต่ละ Role
- ลบบัญชีผู้ใช้ทั่วไป
- ป้องกันบัญชีหลัก `admin` ไม่ให้ถูกลบ ลดสิทธิ์ หรือเปลี่ยนชื่อ
- แสดงประวัติการทำรายการ
- กรอง Audit Log ตามประเภทกิจกรรม
- ส่งออก Audit Log เป็น CSV ภาษาไทย

## Role และสิทธิ์

| Role      | สิทธิ์                                                             |
| --------- | ------------------------------------------------------------------ |
| Admin     | จัดการผู้ใช้, Role, คลัง, จัดซื้อ, POS และรายงานขาย                |
| Manager   | จัดการคลัง, จัดซื้อ, POS, รายงานขาย และอนุมัติคำขอคืนสินค้า        |
| Inventory | จัดการคลัง, จัดซื้อ, ตรวจรับ, ตรวจนับ และอนุมัติคำขอคืนสินค้า      |
| Cashier   | ใช้งาน POS, ขายสินค้า, ดูรายงานที่ได้รับอนุญาต และส่งคำขอคืนสินค้า |
| BA        | ดูรายงานการขายตามสิทธิ์ที่กำหนด                                    |

สิทธิ์ถูกตรวจสอบที่ Backend Middleware ด้วย ไม่ได้พึ่งเฉพาะการซ่อนปุ่มบนหน้าเว็บ

## Workflow หลักสำหรับนำเสนอ

### Workflow การเติมสินค้า

1. ผู้มีสิทธิ์เปิดหน้า Purchasing
2. สร้างคำสั่งซื้อจาก Supplier
3. เปิดหน้า Receiving
4. ตรวจสอบรายละเอียดคำสั่งซื้อ
5. ยืนยันรับสินค้าเข้าคลัง
6. ระบบสร้าง Lot และเพิ่มสต็อก
7. Dashboard แสดงยอดสต็อกใหม่

### Workflow การขาย

1. แคชเชียร์เปิดหน้า POS
2. ค้นหาและเพิ่มสินค้าเข้าตะกร้า
3. ระบบตรวจสอบจำนวนคงเหลือ
4. กดชำระเงิน
5. ระบบตัดสต็อกตามลำดับ FIFO
6. ระบบสร้างบิลและใบเสร็จ
7. ประวัติการขายและยอดสรุปถูกอัปเดต

### Workflow การคืนสินค้า

1. แคชเชียร์เลือกบิลและสินค้าที่ต้องการคืน
2. ระบุจำนวนและเหตุผล
3. ส่งคำขอคืนสินค้า
4. Manager เห็น Badge และรายการคำขอ
5. Manager อนุมัติหรือไม่อนุมัติ
6. หากอนุมัติ ระบบคืนสินค้าเข้าสต็อกและบันทึก Audit Log
7. หากไม่อนุมัติ สต็อกไม่เปลี่ยนแปลงและบันทึกเหตุผล
8. แคชเชียร์ได้รับแจ้งผลบนหน้า POS

## โครงสร้างไฟล์สำคัญ

```text
app.js                         Express server และ API หลัก
stock-utils.js                 ฟังก์ชันตรวจสอบยอดสต็อกและล็อต
db.js                          ตัวเชื่อมต่อฐานข้อมูลเดิม
public/index.html              Dashboard คลังสินค้า
public/purchasing.html         Purchasing และ Supplier
public/receiving.html          ตรวจรับสินค้าเข้า
public/pos.html                Point of Sale
public/stocktake.html          ตรวจนับสต็อก
public/return-requests.html    อนุมัติคำขอคืนสินค้า
public/users.html              ผู้ใช้, Role และ Audit Log
public/styles.css              ธีมและ UI ของระบบ
public/dialog.js               Dialog และ Prompt แบบใช้งานซ้ำ
tests/                         Regression tests
backups/                       Database backups
```

## การติดตั้ง

### สิ่งที่ต้องมี

- Node.js
- PostgreSQL
- ฐานข้อมูลชื่อ `inven_project1003db`

### ติดตั้ง Dependencies

```bash
npm install
```

### ตั้งค่า Environment

คัดลอก `.env.example` เป็น `.env` แล้วแก้ค่าตามเครื่องที่ใช้งาน:

```env
NODE_ENV=development
PORT=3000
DB_USER=postgres
DB_HOST=localhost
DB_NAME=inven_project1003db
DB_PASSWORD=your-database-password
DB_PORT=5432
SESSION_SECRET=your-long-random-session-secret
```

ไม่ควรใช้ค่า Session Secret แบบง่ายใน Production

### เริ่มระบบ

```bash
node app.js
```

เปิดระบบที่:

```text
http://localhost:3000/login.html
```

เมื่อเริ่มระบบ `app.js` จะตรวจสอบและสร้างตาราง/คอลัมน์ที่จำเป็นสำหรับระบบ FIFO, Audit Log และคำขอคืนสินค้าโดยอัตโนมัติ

## การทดสอบ

ตรวจสอบ Syntax และรัน Regression Tests:

```bash
node --check app.js
npm test
```

รัน HTTP Integration Tests บนฐานข้อมูลทดสอบ:

```bash
npm run test:integration
```

ชุดทดสอบปัจจุบันครอบคลุม:

- **Regression Unit Tests (8 รายการ)**: รวมยอด Inventory Lots, ตรวจจับ Stock Mismatch, จำลองการรับ/ขาย/คืนสินค้าตาม FIFO
- **Stocktake Approval Integration (5 รายการ)**: ตรวจนับสต็อกรายเดือน Snapshot สินค้า, การอนุมัติ/ไม่อนุมัติ, ป้องกันตนเองอนุมัติ, ตรวจจับสต็อกเปลี่ยนระหว่างนับ
- **Return Request Integration (5 รายการ)**: ขาย POS ตัดหลายล็อต FIFO, แคชเชียร์ส่งคำขอคืน, ผู้จัดการไม่อนุมัติ (สต็อกไม่เปลี่ยน), ผู้จัดการอนุมัติ (คืนเข้าล็อตเดิมอย่างแม่นยำ), ป้องกันตนเองอนุมัติ
- **Product Deletion Integration (5 รายการ)**: ส่งคำขอลบสินค้า, ป้องกันอนุมัติตัวเอง, ตรวจจับข้อมูลประวัติสินค้าเปลี่ยน (stale check), อนุมัติลบสินค้าแบบ atomic cascade พร้อมปรับยอดบิล
- **Purchasing & POS Flow Integration (5 รายการ)**: สั่งซื้อสินค้า, รับสินค้าเข้าคลังสร้าง FIFO lot, ขาย POS ตัดล็อต FIFO เก่าสุดก่อน, ยกเลิกบิลคืนสต็อกเข้าล็อตเดิม

## Database Backup

สร้าง Backup แบบ PostgreSQL custom format:

```bash
mkdir -p backups
export PGPASSWORD='your-database-password'
pg_dump --format=custom --no-owner --no-privileges \
  --host=localhost \
  --port=5432 \
  --username=postgres \
  --file=backups/inventory-YYYYMMDD-HHMMSS.dump \
  inven_project1003db
unset PGPASSWORD
```

ตรวจสอบ archive:

```bash
pg_restore --list backups/inventory-YYYYMMDD-HHMMSS.dump
```

## ความปลอดภัยและความถูกต้องของข้อมูล

- ใช้ Session และ HttpOnly Cookie
- มี SameSite Cookie Policy
- ตรวจสอบสิทธิ์ทุก API สำคัญที่ Backend
- ใช้ `bcrypt` เก็บรหัสผ่านแบบ hash
- ใช้ PostgreSQL Transaction กับการเปลี่ยนแปลงสต็อก
- ใช้ Row Lock (`FOR UPDATE`) ในขั้นตอนที่มีความเสี่ยงต่อ Stock Drift
- ตรวจสอบยอด `products.current_stock` เทียบกับ `inventory_lots`
- บันทึกกิจกรรมสำคัญลง Audit Log
- ป้องกันการ submit ซ้ำใน flow ขายและรับสินค้า
- ป้องกันบัญชี Admin หลักถูกลบหรือถอดสิทธิ์

## ข้อจำกัดและงานต่อยอด

- ยังไม่มีระบบแจ้งเตือนแบบ WebSocket หรือ Push Notification แบบ real-time โดยใช้ polling ทุก 30 วินาที
- ยังไม่มีระบบกำหนด Supplier หลายรายต่อสินค้าแบบเต็มรูปแบบ
- ยังไม่มีระบบจัดการหลายสาขา
- ยังไม่มีระบบรายงานกำไรเชิงลึกตามช่วงเวลา
- ควรตั้งค่า Backup อัตโนมัติใน Production

## สรุปสำหรับการนำเสนอ

Stationery Depot เป็นระบบจัดการคลังสินค้าและ POS ที่เชื่อมต่อกระบวนการทำงานตั้งแต่ต้นจนจบ โดยเน้น 3 เรื่องหลัก:

1. **ความถูกต้องของสต็อก** ด้วย FIFO, Lots และ Reconciliation
2. **การควบคุมสิทธิ์** ด้วย Role-based Access Control และ Protected Admin
3. **การตรวจสอบย้อนหลัง** ด้วย Audit Log และการแจ้งเตือนคำขอคืนสินค้า

ระบบผ่านการทดสอบ Regression Unit Tests จำนวน 8 กรณี และ HTTP Integration Tests ครอบคลุมทุก Workflow สำคัญจำนวน 20 กรณี รวมทั้งสิ้น 28 กรณีทดสอบ ผ่านครบถ้วน 100%
