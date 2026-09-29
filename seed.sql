-- =====================================================================
-- Stationery Depot - seed.sql
-- ข้อมูลตั้งต้นสำหรับฐานข้อมูลใหม่ (รันหลังจาก schema.sql)
--   1) roles         : บทบาทผู้ใช้ทั้ง 6 บทบาท
--   2) shop_settings : ข้อมูลร้านค้าที่แสดงบนหัวใบเสร็จ
--   3) users         : บัญชี admin สำหรับเข้าสู่ระบบครั้งแรก
--
-- วิธีใช้:
--   psql -d inven_project1003db -f seed.sql
--
-- หมายเหตุ:
--   - รันซ้ำได้ ไม่สร้างข้อมูลซ้ำ
--   - รหัสผ่านเริ่มต้นของ admin คือ [removed prior default]
--     (เปลี่ยนทันทีหลังเข้าสู่ระบบครั้งแรกที่หน้า Users)
--   - ทุกส่วนอยู่ใน transaction เดียว: ถ้ามีข้อผิดพลาดใด ๆ ระบบจะย้อนกลับทั้งหมด
-- =====================================================================

BEGIN;

-- ------------------------------------------------------------------
-- 1) บทบาทผู้ใช้ 6 บทบาท
--    ค่าสิทธิ์ชุดนี้คือชุดที่ระบบทำงานด้วยจริง แก้ไขได้ภายหลังที่หน้า Role Management
-- ------------------------------------------------------------------
INSERT INTO public.roles (
  role_name,
  can_manage_inventory,
  can_manage_users,
  can_use_pos,
  can_view_sales,
  can_manage_purchasing,
  can_submit_stocktake
)
VALUES
  ('admin',     true,  true,  true,  true,  true,  false),
  ('manager',   true,  false, true,  true,  true,  false),
  ('inventory', true,  false, false, true,  true,  false),
  ('cashier',   false, false, true,  true,  false, true),
  ('staff',     false, false, true,  false, false, true),
  ('ba',        false, false, false, true,  false, false)
ON CONFLICT (role_name) DO UPDATE SET
  can_manage_inventory  = EXCLUDED.can_manage_inventory,
  can_manage_users      = EXCLUDED.can_manage_users,
  can_use_pos           = EXCLUDED.can_use_pos,
  can_view_sales        = EXCLUDED.can_view_sales,
  can_manage_purchasing = EXCLUDED.can_manage_purchasing,
  can_submit_stocktake  = EXCLUDED.can_submit_stocktake;

-- ------------------------------------------------------------------
-- 2) ข้อมูลร้านค้า (แสดงบนหัวใบเสร็จในหน้า POS)
--    แก้ไขรายละเอียดได้ที่หน้า Shop Settings หลังเข้าสู่ระบบด้วย admin
-- ------------------------------------------------------------------
INSERT INTO public.shop_settings (id, shop_name, tax_id, address, phone)
SELECT
  1,
  'ALLin shop',
  '11501122',
  'Chansin Taleam12157 Branford St, Ste 10Sun Valley, CA 91352-5703, US',
  '02-442-6969'
WHERE NOT EXISTS (SELECT 1 FROM public.shop_settings);

SELECT setval(
  'public.shop_settings_id_seq',
  GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.shop_settings), 1),
  true
);

COMMIT;

-- =====================================================================
-- จบไฟล์ seed.sql
-- =====================================================================
