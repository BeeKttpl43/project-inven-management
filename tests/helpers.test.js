const test = require("node:test");
const assert = require("node:assert/strict");

function formatMoney(value) {
  return `${Number(value || 0).toLocaleString("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ฿`;
}

function validateProductInput(name, price, stock) {
  if (!name || typeof name !== "string" || name.trim() === "") {
    return { valid: false, message: "ชื่อสินค้าห้ามเป็นค่าว่าง" };
  }
  if (isNaN(price) || Number(price) < 0) {
    return { valid: false, message: "ราคาต้องมากกว่าหรือเท่ากับ 0" };
  }
  if (isNaN(stock) || Number(stock) < 0) {
    return { valid: false, message: "จำนวนสต็อกต้องเป็นตัวเลขไม่ติดลบ" };
  }
  return { valid: true };
}

test("formatMoney formats numbers into Thai Baht currency string", () => {
  assert.equal(formatMoney(150), "150.00 ฿");
  assert.equal(formatMoney(0), "0.00 ฿");
  assert.equal(formatMoney(1234.5), "1,234.50 ฿");
});

test("validateProductInput checks product data correctly", () => {
  assert.deepEqual(validateProductInput("ดินสอ 2B", 15, 100), { valid: true });
  assert.deepEqual(validateProductInput("", 15, 100), {
    valid: false,
    message: "ชื่อสินค้าห้ามเป็นค่าว่าง",
  });
  assert.deepEqual(validateProductInput("ปากกา", -5, 100), {
    valid: false,
    message: "ราคาต้องมากกว่าหรือเท่ากับ 0",
  });
});
