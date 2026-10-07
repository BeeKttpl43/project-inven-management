# Inventory Management

ระบบจัดการคลังสินค้าและจุดขาย พัฒนาด้วย Node.js, Express และ PostgreSQL

## ข้อกำหนด

- Node.js 18 ขึ้นไป
- PostgreSQL 12 ขึ้นไป

## ติดตั้งและเริ่มใช้งาน

ติดตั้ง dependencies และสร้างไฟล์ตั้งค่าในเครื่อง:

```bash
npm install
cp .env.example .env
```

แก้ค่าใน `.env` ให้ตรงกับ PostgreSQL ในเครื่อง โดยห้าม commit `.env` หรือข้อมูลลับลง Git

สร้างฐานข้อมูลและนำเข้า schema กับข้อมูลตั้งต้น:

```bash
createdb inven_project1003db
psql -d inven_project1003db -f schema.sql
psql -d inven_project1003db -f seed.sql
```

`seed.sql` จะเพิ่ม role และข้อมูลร้านค้าเท่านั้น ไม่มีบัญชีหรือรหัสผ่านเริ่มต้น

### สร้างบัญชีผู้ดูแลระบบ

สร้าง bcrypt hash ในเครื่อง โดยพิมพ์รหัสผ่านเมื่อมี prompt (ตัวอักษรจะไม่แสดง):

```bash
printf "Admin password: "
read -s -r ADMIN_PASSWORD
printf '\n'
printf '%s' "$ADMIN_PASSWORD" | node -e '
const bcrypt = require("bcrypt");
let password = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (password += chunk));
process.stdin.on("end", async () => console.log(await bcrypt.hash(password, 12)));
'
unset ADMIN_PASSWORD
```

นำ hash ที่ได้ไปแทน `<BCRYPT_HASH>` ในคำสั่ง SQL นี้ แล้วรันในฐานข้อมูล:

```sql
INSERT INTO public.users
  (username, first_name, last_name, password_hash, role, is_protected)
VALUES
  ('admin', 'System', 'Administrator', '<BCRYPT_HASH>', 'admin', true);
```

หากเคยใช้ seed รุ่นก่อน ให้เปลี่ยนรหัสผ่านบัญชีผู้ดูแลเดิมก่อนนำระบบขึ้นใช้งาน เนื่องจากรหัสเริ่มต้นเดิมเคยอยู่ใน Git

เริ่มเซิร์ฟเวอร์และเปิด `http://localhost:3000/login.html`:

```bash
node app.js
```

## รูปภาพสินค้าและหน้าขาย

- เปิดแก้ไขสินค้าจากหน้าคลังสินค้า แล้วเลือกไฟล์ในส่วน “รูปภาพสินค้า” และกดบันทึกรูปภาพ
- รองรับ PNG, JPEG และ WebP ขนาดไม่เกิน 2 MB; ผู้จัดการคลังสินค้าเท่านั้นที่เพิ่มหรือลบรูปได้
- รูปจะแสดงในหน้าขายเป็นภาพสัดส่วน 4:3 โดยไม่ตัดขอบภาพ และสินค้าที่ไม่มีรูปจะแสดงภาพแทน
- ตาราง `product_images` แยกจัดเก็บข้อมูลภาพจากรายการสินค้าเพื่อให้ API และหน้าขายโหลดรายการได้เบา

## จัดซื้อและจัดการซัพพลายเออร์

- เพิ่มข้อมูลซัพพลายเออร์จากหน้าสั่งซื้อ โดยบันทึกชื่อ ผู้ติดต่อ เบอร์โทร อีเมล และที่อยู่
- กำหนดราคาต้นทุนแยกตามสินค้าและซัพพลายเออร์ พร้อมรหัสสินค้าของคู่ค้า จำนวนสั่งขั้นต่ำ และระยะเวลาจัดส่ง
- เมื่อเลือกสินค้าในใบสั่งซื้อ ระบบจะแสดงราคาเปรียบเทียบจากซัพพลายเออร์ที่มี พร้อมทำเครื่องหมายราคาต่ำสุด และระบุว่าเป็นราคาที่บันทึกหรือราคาจากประวัติ
- ใบสั่งซื้อหนึ่งใบเลือกซัพพลายเออร์ได้หนึ่งราย และเพิ่มสินค้าได้หลายรายการ โดยปรับต้นทุน/จำนวนให้ตรงกับใบเสนอราคาจริงก่อนบันทึกได้
- การสร้างใบสั่งซื้อไม่เพิ่มสต็อก เมื่อสินค้ามาถึงให้เปิดหน้ารับสินค้าและกรอกจำนวนรับแยกเป็นรายสินค้า รองรับการรับบางส่วนหลายรอบ
- ตาราง `supplier_product_prices` เก็บราคาล่าสุดและเงื่อนไขสินค้าต่อคู่ค้า ระบบจะสร้าง/ปรับ schema และเชื่อมประวัติใบสั่งซื้อเดิมเข้ากับซัพพลายเออร์เมื่อเริ่มระบบ

สำหรับ production ต้องกำหนด `DB_PASSWORD` และ `SESSION_SECRET` ใน environment ห้ามนำค่าจริงมาใส่ในไฟล์ที่ commit

## ทดสอบ

```bash
npm test
```

รัน HTTP integration tests กับฐานข้อมูลทดสอบแยก:

```bash
createdb inven_project1003db_test
psql -d inven_project1003db_test -f schema.sql
INTEGRATION_TEST_DB=inven_project1003db_test npm run test:integration
```
