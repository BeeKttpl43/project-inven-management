const express = require("express");
const path = require("path");
const session = require("express-session");
const { Pool } = require("pg");
const bcrypt = require("bcrypt");
require("dotenv").config();
const app = express();
const isProduction = process.env.NODE_ENV === "production";
const { resolveInventoryMismatch } = require("./stock-utils");

if (isProduction && !process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET is required in production");
}

app.use(express.json({ limit: "100kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.path.endsWith(".html") || req.path === "/") {
    res.setHeader(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    res.setHeader("Pragma", "no-cache");
  }
  next();
});
app.use(
  session({
    secret: process.env.SESSION_SECRET || "local-development-session-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 24 * 60 * 60 * 1000,
    },
  }),
);

// PostgreSQL Connection Config
if (isProduction && !process.env.DB_PASSWORD) {
  throw new Error("DB_PASSWORD is required in production");
}
const pool = new Pool({
  user: process.env.DB_USER || "postgres",
  host: process.env.DB_HOST || "localhost",
  database: process.env.DB_NAME || "inven_project1003db",
  password: process.env.DB_PASSWORD || undefined,
  port: Number(process.env.DB_PORT || 5432),
});
const sidebarEventClients = new Set();

function broadcastSidebarRefresh() {
  for (const client of sidebarEventClients) {
    if (client.destroyed || client.writableEnded) {
      sidebarEventClients.delete(client);
      continue;
    }
    client.write("event: sidebar-refresh\ndata: {}\n\n");
  }
}

function broadcastTeamStatusRefresh() {
  for (const client of sidebarEventClients) {
    if (client.destroyed || client.writableEnded) {
      sidebarEventClients.delete(client);
      continue;
    }
    client.write("event: team-status-refresh\ndata: {}\n\n");
  }
}

app.use((req, res, next) => {
  if (
    !req.path.startsWith("/api/") ||
    req.path === "/api/login" ||
    req.path === "/api/logout" ||
    !req.session?.user
  ) {
    return next();
  }

  pool
    .query("SELECT is_active, is_deleted FROM users WHERE user_id = $1", [
      req.session.user.id,
    ])
    .then((result) => {
      if (result.rows[0]?.is_active && !result.rows[0]?.is_deleted)
        return next();
      req.session.destroy((error) => {
        if (error) {
          return res.status(500).json({ message: "ออกจากระบบไม่สำเร็จ" });
        }
        res.clearCookie("connect.sid", {
          httpOnly: true,
          sameSite: "lax",
          secure: isProduction,
        });
        return res
          .status(401)
          .json({ message: "บัญชีนี้ถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ" });
      });
    })
    .catch((error) => {
      console.error("Active user check failed:", error.message);
      res.status(500).json({ message: "ไม่สามารถตรวจสอบสถานะผู้ใช้ได้" });
    });
});

app.use((req, res, next) => {
  const isManualAsset =
    req.path === "/user-manual.html" ||
    req.path === "/user-manual.css" ||
    req.path === "/user-manual.pdf" ||
    req.path.startsWith("/manual-screenshots/");
  if (!isManualAsset) return next();

  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, private",
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Cookie");

  if (!req.session?.user) return res.redirect("/login.html");

  pool
    .query(
      `SELECT 1
         FROM users
         WHERE user_id = $1
           AND LOWER(role) = 'admin'
           AND is_active = true
           AND is_deleted = false`,
      [req.session.user.id],
    )
    .then((result) => {
      if (result.rows.length > 0) return next();
      return res
        .status(403)
        .type("text")
        .send("ไม่มีสิทธิ์เข้าถึงหน้านี้ (เฉพาะ Admin เท่านั้น)");
    })
    .catch((error) => {
      console.error("Manual page permission check failed:", error.message);
      res.status(500).type("text").send("ไม่สามารถตรวจสอบสิทธิ์ได้");
    });
});

app.use(
  express.static("public", {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith(".html")) {
        res.setHeader(
          "Cache-Control",
          "no-store, no-cache, must-revalidate, private",
        );
        res.setHeader("Pragma", "no-cache");
      }
    },
  }),
);

async function ensureSalesSellerColumn() {
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(100) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(100) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS avatar_emoji VARCHAR(16),
    ADD COLUMN IF NOT EXISTS avatar_image BYTEA,
    ADD COLUMN IF NOT EXISTS avatar_mime_type VARCHAR(40),
    ADD COLUMN IF NOT EXISTS avatar_color VARCHAR(20) NOT NULL DEFAULT 'sage',
    ADD COLUMN IF NOT EXISTS work_status VARCHAR(16) NOT NULL DEFAULT 'working',
    ADD COLUMN IF NOT EXISTS is_protected BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS disabled_reason VARCHAR(500)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_presence (
      user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      session_id VARCHAR(128) NOT NULL,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, session_id)
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS user_presence_last_seen_idx
    ON user_presence (last_seen_at)
  `);
  await pool.query(`
    ALTER TABLE products
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_images (
      product_id INTEGER PRIMARY KEY REFERENCES products(product_id) ON DELETE CASCADE,
      image BYTEA NOT NULL,
      mime_type VARCHAR(40) NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    UPDATE users
    SET is_protected = true
    WHERE LOWER(username) = 'admin'
  `);
  await pool.query(`
    ALTER TABLE roles
    ADD COLUMN IF NOT EXISTS can_manage_purchasing BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS can_submit_stocktake BOOLEAN NOT NULL DEFAULT false
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_migrations (
      migration_key VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const permissionMigration = await pool.connect();
  try {
    await permissionMigration.query("BEGIN");
    const claimed = await permissionMigration.query(
      `INSERT INTO app_migrations (migration_key)
       VALUES ('role-can-submit-stocktake-v1')
       ON CONFLICT (migration_key) DO NOTHING
       RETURNING migration_key`,
    );
    if (claimed.rows.length) {
      await permissionMigration.query(
        `UPDATE roles SET can_submit_stocktake = true
         WHERE LOWER(role_name) IN ('cashier', 'staff')`,
      );
    }
    await permissionMigration.query("COMMIT");
  } catch (err) {
    await permissionMigration.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    permissionMigration.release();
  }
  const staffRoleMigration = await pool.connect();
  try {
    await staffRoleMigration.query("BEGIN");
    const claimed = await staffRoleMigration.query(
      `INSERT INTO app_migrations (migration_key)
       VALUES ('create-staff-stocktake-role-v1')
       ON CONFLICT (migration_key) DO NOTHING
       RETURNING migration_key`,
    );
    if (claimed.rows.length) {
      await staffRoleMigration.query(
        `INSERT INTO roles
         (role_name, can_manage_inventory, can_manage_purchasing,
          can_manage_users, can_use_pos, can_view_sales, can_submit_stocktake)
         VALUES ('staff', false, false, false, false, false, true)
         ON CONFLICT DO NOTHING`,
      );
      await staffRoleMigration.query(
        `UPDATE roles SET can_submit_stocktake = true
         WHERE LOWER(role_name) = 'staff'`,
      );
    }
    await staffRoleMigration.query("COMMIT");
  } catch (err) {
    await staffRoleMigration.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    staffRoleMigration.release();
  }
  await pool.query(`
    ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL
  `);
  await pool.query(`
    ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(supplier_id),
    ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(160),
    ADD COLUMN IF NOT EXISTS supplier_contact VARCHAR(160),
    ADD COLUMN IF NOT EXISTS document_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS shipping_cost NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (shipping_cost >= 0),
    ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS received_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL
  `);
  await pool
    .query(
      `
    ALTER TABLE purchase_orders
    DROP CONSTRAINT IF EXISTS purchase_orders_status_check
  `,
    )
    .catch(() => {});
  await pool
    .query(
      `
    ALTER TABLE purchase_orders
    ADD CONSTRAINT purchase_orders_status_check
    CHECK (status IN ('pending', 'partially_received', 'received', 'cancelled'))
  `,
    )
    .catch(() => {});
  await pool.query(`
    ALTER TABLE sale_items
    ADD COLUMN IF NOT EXISTS cost_price NUMERIC(12,2) NOT NULL DEFAULT 0
  `);
  await pool.query(`
    ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS returned_amount NUMERIC(12,2) NOT NULL DEFAULT 0
  `);
  await pool.query(`
    ALTER TABLE purchase_order_items
    ADD COLUMN IF NOT EXISTS quantity_received INTEGER NOT NULL DEFAULT 0
  `);
  await pool.query(`
    UPDATE purchase_order_items poi
    SET quantity_received = poi.quantity
    FROM purchase_orders po
    WHERE poi.po_id = po.po_id AND po.status = 'received' AND (poi.quantity_received IS NULL OR poi.quantity_received = 0)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inventory_lots (
      lot_id BIGSERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
      purchase_order_id INTEGER REFERENCES purchase_orders(po_id) ON DELETE SET NULL,
      quantity_received INTEGER NOT NULL CHECK (quantity_received > 0),
      quantity_remaining INTEGER NOT NULL CHECK (quantity_remaining >= 0),
      unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
      stock_condition VARCHAR(20) NOT NULL DEFAULT 'normal'
        CHECK (stock_condition IN ('normal', 'damaged')),
      sell_price NUMERIC(12,2) CHECK (sell_price IS NULL OR sell_price >= 0),
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    ALTER TABLE inventory_lots
    ADD COLUMN IF NOT EXISTS stock_condition VARCHAR(20) NOT NULL DEFAULT 'normal'
      CHECK (stock_condition IN ('normal', 'damaged')),
    ADD COLUMN IF NOT EXISTS sell_price NUMERIC(12,2)
  `);
  await pool.query(`
    ALTER TABLE sale_items
    ADD COLUMN IF NOT EXISTS stock_condition VARCHAR(20) NOT NULL DEFAULT 'normal'
      CHECK (stock_condition IN ('normal', 'damaged'))
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sale_item_lots (
      sale_item_lot_id BIGSERIAL PRIMARY KEY,
      sale_item_id BIGINT NOT NULL REFERENCES sale_items(item_id) ON DELETE CASCADE,
      lot_id BIGINT NOT NULL REFERENCES inventory_lots(lot_id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0)
    )
  `);
  await pool.query(`
    ALTER TABLE sale_items
    ADD COLUMN IF NOT EXISTS returned_quantity INTEGER NOT NULL DEFAULT 0
  `);
  await pool.query(`
    ALTER TABLE sale_item_lots
    ADD COLUMN IF NOT EXISTS returned_quantity INTEGER NOT NULL DEFAULT 0
  `);
  await pool.query(`
    INSERT INTO inventory_lots (product_id, quantity_received, quantity_remaining, unit_cost, received_at)
    SELECT p.product_id, p.current_stock, p.current_stock, p.cost_price, NOW()
    FROM products p
    WHERE p.current_stock > 0
      AND NOT EXISTS (
        SELECT 1 FROM inventory_lots l WHERE l.product_id = p.product_id
      )
  `);
  await pool.query(`
    ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'completed',
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancelled_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      log_id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      action VARCHAR(80) NOT NULL,
      entity_type VARCHAR(80),
      entity_id VARCHAR(80),
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sale_return_requests (
      request_id BIGSERIAL PRIMARY KEY,
      sale_id INTEGER NOT NULL REFERENCES sales(sale_id) ON DELETE RESTRICT,
      requested_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
      decided_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
      items JSONB NOT NULL,
      reason VARCHAR(200) NOT NULL,
      decision_note VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      decided_at TIMESTAMPTZ
    )
  `);
  await pool.query(`
    ALTER TABLE sale_return_requests
    ADD COLUMN IF NOT EXISTS requester_seen_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS decision_details JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_delete_requests (
      request_id BIGSERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL,
      requested_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
      decided_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      product_snapshot JSONB NOT NULL,
      reason VARCHAR(200) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
      decision_note VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      decided_at TIMESTAMPTZ,
      requester_seen_at TIMESTAMPTZ
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS product_delete_requests_one_pending
    ON product_delete_requests (product_id) WHERE status = 'pending'
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stocktake_requests (
      request_id BIGSERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL,
      requested_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
      decided_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      product_name VARCHAR(200) NOT NULL,
      sku VARCHAR(50) NOT NULL,
      previous_stock INTEGER NOT NULL,
      lot_stock INTEGER NOT NULL,
      counted_stock INTEGER NOT NULL CHECK (counted_stock >= 0),
      note VARCHAR(200) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
      decision_note VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      decided_at TIMESTAMPTZ,
      requester_seen_at TIMESTAMPTZ
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS stocktake_requests_one_pending
    ON stocktake_requests (product_id) WHERE status = 'pending'
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stocktake_sessions (
      session_id BIGSERIAL PRIMARY KEY,
      title VARCHAR(120) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'needs_recount', 'submitted', 'approved', 'rejected', 'cancelled')),
      created_by INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
      submitted_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      decided_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      decision_note VARCHAR(200),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      decided_at TIMESTAMPTZ,
      requester_seen_at TIMESTAMPTZ
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS stocktake_sessions_one_active
    ON stocktake_sessions ((true))
    WHERE status IN ('draft', 'needs_recount', 'submitted')
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stocktake_session_items (
      item_id BIGSERIAL PRIMARY KEY,
      session_id BIGINT NOT NULL REFERENCES stocktake_sessions(session_id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL,
      sku VARCHAR(50) NOT NULL,
      product_name VARCHAR(200) NOT NULL,
      previous_stock INTEGER NOT NULL,
      lot_stock INTEGER NOT NULL,
      counted_stock INTEGER CHECK (counted_stock IS NULL OR counted_stock >= 0),
      note VARCHAR(200) NOT NULL DEFAULT '',
      updated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      counted_at TIMESTAMPTZ,
      recount_reason VARCHAR(200),
      is_required BOOLEAN NOT NULL DEFAULT true,
      UNIQUE (session_id, product_id)
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS stocktake_session_items_session_idx
    ON stocktake_session_items (session_id, product_name, product_id)
  `);
  await pool.query(`
    UPDATE roles
    SET can_use_pos = true, can_view_sales = true
    WHERE LOWER(role_name) = 'cashier'
  `);
  await pool.query(`
    UPDATE roles
    SET can_manage_purchasing = true
    WHERE LOWER(role_name) IN ('admin', 'manager', 'inventory')
  `);
  // Shop profile settings – single-row table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_settings (
      id SERIAL PRIMARY KEY,
      shop_name VARCHAR(160) NOT NULL DEFAULT 'ALLin Shop',
      tax_id VARCHAR(40) NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone VARCHAR(40) NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Seed the single settings row if absent
  await pool.query(`
    INSERT INTO shop_settings (shop_name, tax_id, address, phone)
    SELECT 'ALLin Shop', '', '', ''
    WHERE NOT EXISTS (SELECT 1 FROM shop_settings)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS supplier_product_prices (
      supplier_id INTEGER NOT NULL REFERENCES suppliers(supplier_id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
      supplier_sku VARCHAR(80),
      unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
      min_order_quantity INTEGER NOT NULL DEFAULT 1 CHECK (min_order_quantity > 0),
      lead_time_days INTEGER CHECK (lead_time_days IS NULL OR lead_time_days >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (supplier_id, product_id)
    )
  `);
  await pool.query(`
    INSERT INTO suppliers (supplier_name)
    SELECT DISTINCT TRIM(supplier_name)
    FROM purchase_orders
    WHERE NULLIF(TRIM(supplier_name), '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM suppliers s
        WHERE LOWER(TRIM(s.supplier_name)) = LOWER(TRIM(purchase_orders.supplier_name))
      )
  `);
  await pool.query(`
    UPDATE purchase_orders po
    SET supplier_id = (
      SELECT s.supplier_id
      FROM suppliers s
      WHERE LOWER(TRIM(s.supplier_name)) = LOWER(TRIM(po.supplier_name))
      ORDER BY s.supplier_id
      LIMIT 1
    )
    WHERE po.supplier_id IS NULL
      AND NULLIF(TRIM(po.supplier_name), '') IS NOT NULL
  `);
  await pool.query(`
    INSERT INTO supplier_product_prices
      (supplier_id, product_id, unit_cost, updated_at)
    SELECT DISTINCT ON (po.supplier_id, poi.product_id)
      po.supplier_id, poi.product_id, poi.unit_cost, po.order_date
    FROM purchase_orders po
    JOIN purchase_order_items poi ON poi.po_id = po.po_id
    WHERE po.supplier_id IS NOT NULL
    ORDER BY po.supplier_id, poi.product_id, po.order_date DESC, po.po_id DESC
    ON CONFLICT (supplier_id, product_id) DO NOTHING
  `);
}

pool.on("error", (err) =>
  console.error("Unexpected PostgreSQL error:", err.message),
);

const ROLE_VALUES = ["admin", "manager", "staff", "cashier", "inventory"];
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = Number(process.env.LOGIN_WINDOW_MS) || 1 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = Number(process.env.LOGIN_MAX_ATTEMPTS) || 20;

function loginAttemptKey(req, username) {
  return `${req.ip}:${username.toLowerCase()}`;
}

function isLoginBlocked(key) {
  const attempt = loginAttempts.get(key);
  if (!attempt || attempt.blockedUntil <= Date.now()) {
    if (attempt) loginAttempts.delete(key);
    return false;
  }
  return true;
}

function recordLoginFailure(key) {
  const now = Date.now();
  const current = loginAttempts.get(key);
  const attempt =
    current && current.expiresAt > now
      ? current
      : { count: 0, expiresAt: now + LOGIN_WINDOW_MS };
  attempt.count += 1;
  if (attempt.count >= LOGIN_MAX_ATTEMPTS) {
    attempt.blockedUntil = now + LOGIN_WINDOW_MS;
  }
  loginAttempts.set(key, attempt);
}

function clearLoginAttemptsForUsername(username) {
  const suffix = `:${String(username).toLowerCase()}`;
  for (const key of loginAttempts.keys()) {
    if (key.endsWith(suffix)) loginAttempts.delete(key);
  }
}

async function writeAuditLog(
  executor,
  { userId, action, entityType, entityId, details = {} },
) {
  await executor.query(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      userId || null,
      action,
      entityType || null,
      entityId ? String(entityId) : null,
      JSON.stringify(details),
    ],
  );
}

async function reconcileProductStock(client, productId, userId = null) {
  const product = await client.query(
    `SELECT product_id, product_name, current_stock
     FROM products WHERE product_id = $1 FOR UPDATE`,
    [productId],
  );

  if (product.rows.length === 0) {
    return { found: false };
  }

  const lots = await client.query(
    `SELECT quantity_remaining
     FROM inventory_lots
     WHERE product_id = $1 AND stock_condition = 'normal'`,
    [productId],
  );

  const result = resolveInventoryMismatch(
    product.rows[0].current_stock,
    lots.rows,
  );

  if (result.mismatch) {
    await client.query(
      "UPDATE products SET current_stock = $1 WHERE product_id = $2",
      [result.lotStock, productId],
    );
    const stockDifference =
      Number(result.lotStock) - Number(result.currentStock);
    await client.query(
      `INSERT INTO stock_movements
       (product_id, movement_type, quantity, reference_no, note, user_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        productId,
        stockDifference > 0 ? "IN" : "OUT",
        Math.abs(stockDifference),
        `RECONCILE-${productId}-${Date.now()}`,
        "ปรับยอดให้ตรงกับจำนวนคงเหลือในล็อต FIFO",
        userId,
      ],
    );
    await writeAuditLog(client, {
      userId,
      action: "stock.reconciled",
      entityType: "product",
      entityId: productId,
      details: {
        productName: product.rows[0].product_name,
        previousStock: result.currentStock,
        correctedStock: result.lotStock,
      },
    });
  }

  return { found: true, ...result };
}

function parseProductInput(body) {
  const sku = String(body.sku || "").trim();
  const productName = String(body.product_name || "").trim();
  const costPrice = Number(body.cost_price);
  const sellPrice = Number(body.sell_price);
  const currentStock = Number(body.current_stock);
  const reorderPoint = Number(body.reorder_point ?? 10);
  const categoryId =
    body.category_id === "" || body.category_id == null
      ? null
      : Number(body.category_id);

  if (!sku || sku.length > 50 || !productName || productName.length > 200) {
    return { error: "กรุณาระบุ SKU และชื่อสินค้าให้ถูกต้อง" };
  }
  if (!Number.isFinite(sellPrice) || sellPrice < 0) {
    return { error: "ราคาขายต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" };
  }
  if (!Number.isFinite(costPrice) || costPrice < 0) {
    return { error: "ราคาต้นทุนต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" };
  }
  if (!Number.isInteger(currentStock) || currentStock < 0) {
    return { error: "จำนวนสต็อกต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป" };
  }
  if (!Number.isInteger(reorderPoint) || reorderPoint < 0) {
    return { error: "จุดสั่งซื้อต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป" };
  }
  if (
    categoryId !== null &&
    (!Number.isInteger(categoryId) || categoryId <= 0)
  ) {
    return { error: "หมวดหมู่สินค้าไม่ถูกต้อง" };
  }
  return {
    sku,
    productName,
    categoryId,
    costPrice,
    sellPrice,
    currentStock,
    reorderPoint,
  };
}

// Middleware เช็กการเข้าสู่ระบบ
function requireLogin(req, res, next) {
  if (req.session && req.session.user) {
    return next();
  }
  return res.status(401).json({ message: "กรุณาเข้าสู่ระบบก่อนใช้งาน" });
}

const sidebarRefreshPaths = [
  /^\/api\/products\/[^/]+\/(?:delete-requests|order)$/,
  /^\/api\/product-delete-requests\/[^/]+\/(?:approve|reject)$/,
  /^\/api\/stocktake-sessions\/[^/]+\/(?:submit|approve|reject)$/,
  /^\/api\/products\/[^/]+\/stocktake-requests$/,
  /^\/api\/stocktake-requests(?:\/[^/]+\/(?:approve|reject))?$/,
  /^\/api\/sales\/[^/]+\/return-requests$/,
  /^\/api\/sale-return-requests\/[^/]+\/(?:approve|reject)$/,
  /^\/api\/purchase-orders$/,
  /^\/api\/purchase-orders\/[^/]+\/(?:receive|cancel-remaining)$/,
];

app.use((req, res, next) => {
  if (
    req.method === "POST" &&
    sidebarRefreshPaths.some((route) => route.test(req.path))
  ) {
    res.once("finish", () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        broadcastSidebarRefresh();
      }
    });
  }
  next();
});

app.get("/api/sidebar-events", requireLogin, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  sidebarEventClients.add(res);

  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(": keepalive\n\n");
  }, 25000);
  heartbeat.unref?.();

  res.on("close", () => {
    clearInterval(heartbeat);
    sidebarEventClients.delete(res);
  });
});

async function requirePos(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({ message: "กรุณาเข้าสู่ระบบก่อนใช้งาน" });
  }
  try {
    const result = await pool.query(
      `SELECT r.can_use_pos
       FROM users u
       LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
       WHERE u.user_id = $1`,
      [req.session.user.id],
    );
    if (result.rows[0]?.can_use_pos) return next();
    return res.status(403).json({ message: "Role นี้ไม่มีสิทธิ์ใช้ POS" });
  } catch (err) {
    console.error("POS permission check failed:", err.message);
    return res.status(500).json({ message: "ไม่สามารถตรวจสอบสิทธิ์ POS ได้" });
  }
}

// สิทธิ์จัดการสินค้าและสต็อก
async function requireManager(req, res, next) {
  if (req.session?.user) {
    const result = await pool.query(
      `SELECT r.can_manage_inventory
       FROM users u
       LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
       WHERE u.user_id = $1`,
      [req.session.user.id],
    );
    if (result.rows[0]?.can_manage_inventory) {
      return next();
    }
  }
  return res.status(403).json({
    message:
      "ไม่มีสิทธิ์เข้าถึง (เฉพาะ Admin, Manager หรือ Inventory เท่านั้น)",
  });
}

async function requireStocktakeSubmitter(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({ message: "กรุณาเข้าสู่ระบบก่อนใช้งาน" });
  }
  try {
    const result = await pool.query(
      `SELECT r.can_submit_stocktake, r.can_manage_inventory
       FROM users u
       LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
       WHERE u.user_id = $1`,
      [req.session.user.id],
    );
    if (
      result.rows[0]?.can_submit_stocktake ||
      result.rows[0]?.can_manage_inventory
    ) {
      return next();
    }
    return res
      .status(403)
      .json({ message: "Role นี้ไม่มีสิทธิ์ส่งผลตรวจนับสต็อก" });
  } catch (err) {
    console.error("Stocktake permission check failed:", err.message);
    return res
      .status(500)
      .json({ message: "ไม่สามารถตรวจสอบสิทธิ์ตรวจนับสต็อกได้" });
  }
}

async function requireStocktakeAccess(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({ message: "กรุณาเข้าสู่ระบบก่อนใช้งาน" });
  }
  try {
    const result = await pool.query(
      `SELECT r.can_submit_stocktake, r.can_manage_inventory
       FROM users u
       LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
       WHERE u.user_id = $1`,
      [req.session.user.id],
    );
    if (
      result.rows[0]?.can_submit_stocktake ||
      result.rows[0]?.can_manage_inventory
    ) {
      return next();
    }
    return res.status(403).json({ message: "Role นี้ไม่มีสิทธิ์ตรวจนับสต็อก" });
  } catch (err) {
    console.error("Stocktake access check failed:", err.message);
    return res
      .status(500)
      .json({ message: "ไม่สามารถตรวจสอบสิทธิ์ตรวจนับสต็อกได้" });
  }
}

async function requirePurchasing(req, res, next) {
  const result = await pool.query(
    `SELECT r.can_manage_purchasing
     FROM users u
     LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
     WHERE u.user_id = $1`,
    [req.session?.user?.id || 0],
  );
  if (result.rows[0]?.can_manage_purchasing) return next();
  return res.status(403).json({ message: "Role นี้ไม่มีสิทธิ์ใช้งานจัดซื้อ" });
}

async function requireAdmin(req, res, next) {
  const result = await pool.query(
    `SELECT r.can_manage_users
     FROM users u
     LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
     WHERE u.user_id = $1`,
    [req.session?.user?.id || 0],
  );
  if (result.rows[0]?.can_manage_users) return next();
  return res
    .status(403)
    .json({ message: "ไม่มีสิทธิ์เข้าถึง (เฉพาะ Admin เท่านั้น)" });
}

async function requireSalesViewer(req, res, next) {
  const result = await pool.query(
    `SELECT r.can_view_sales
     FROM users u
     LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
     WHERE u.user_id = $1`,
    [req.session?.user?.id || 0],
  );
  if (result.rows[0]?.can_view_sales) return next();
  return res.status(403).json({ message: "Role นี้ไม่มีสิทธิ์ดูยอดขาย" });
}

// ==========================================
// --- Auth APIs ---
// ==========================================

// เข้าสู่ระบบ (ปรับปรุง SQL ให้ค้นหาผ่านคอลัมน์ password_hash)
app.post("/api/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!username || !password) {
    return res
      .status(400)
      .json({ message: "Please enter your username and password." });
  }
  const attemptKey = loginAttemptKey(req, username);
  if (isLoginBlocked(attemptKey)) {
    const retryMinutes = Math.max(1, Math.ceil(LOGIN_WINDOW_MS / 60000));
    return res.status(429).json({
      message: `Too many sign-in attempts. Please wait ${retryMinutes} ${retryMinutes === 1 ? "minute" : "minutes"} before trying again.`,
    });
  }
  try {
    const result = await pool.query(
      "SELECT user_id, username, first_name, last_name, password_hash, role FROM users WHERE LOWER(username) = LOWER($1) AND is_active = true AND is_deleted = false",
      [username],
    );
    if (result.rows.length > 0) {
      const user = result.rows[0];
      let passwordMatches = false;
      try {
        passwordMatches = await bcrypt.compare(password, user.password_hash);
      } catch {
        passwordMatches = false;
      }
      if (!passwordMatches && user.password_hash === password) {
        const passwordHash = await bcrypt.hash(password, 12);
        await pool.query(
          "UPDATE users SET password_hash = $1 WHERE user_id = $2",
          [passwordHash, user.user_id],
        );
        passwordMatches = true;
      }
      if (!passwordMatches) {
        recordLoginFailure(attemptKey);
        return res
          .status(401)
          .json({ message: "Incorrect username or password." });
      }
      req.session.user = {
        id: user.user_id,
        username: user.username,
        first_name: user.first_name,
        last_name: user.last_name,
        role: user.role,
      };
      await touchUserPresence(user.user_id, req.sessionID);
      broadcastTeamStatusRefresh();
      loginAttempts.delete(attemptKey);
      return res.json({
        message: "Signed in successfully.",
        user: req.session.user,
      });
    }
    recordLoginFailure(attemptKey);
    return res.status(401).json({ message: "Incorrect username or password." });
  } catch (err) {
    console.error("Database Error:", err.message);
    res.status(500).json({
      message: "Unable to sign in due to a server error. Please try again.",
    });
  }
});

app.get("/api/me", async (req, res) => {
  if (req.session.user) {
    try {
      const result = await pool.query(
        `SELECT u.user_id, u.username, u.first_name, u.last_name, u.role,
          u.avatar_emoji, u.avatar_color,
          (u.avatar_image IS NOT NULL) AS has_avatar,
          u.work_status,
                r.can_manage_inventory, r.can_manage_purchasing, r.can_manage_users,
                r.can_use_pos, r.can_view_sales, r.can_submit_stocktake
         FROM users u
         LEFT JOIN roles r ON LOWER(r.role_name) = LOWER(u.role)
         WHERE u.user_id = $1`,
        [req.session.user.id],
      );
      if (result.rows.length === 0) {
        return req.session.destroy(() => res.json({ loggedIn: false }));
      }
      const currentUser = result.rows[0];
      req.session.user = {
        id: currentUser.user_id,
        username: currentUser.username,
        first_name: currentUser.first_name,
        last_name: currentUser.last_name,
        role: currentUser.role,
        avatar_emoji: currentUser.avatar_emoji,
        avatar_color: currentUser.avatar_color,
        has_avatar: currentUser.has_avatar,
        work_status: currentUser.work_status,
      };
      return res.json({
        loggedIn: true,
        user: req.session.user,
        permissions: {
          can_manage_inventory: currentUser.can_manage_inventory,
          can_manage_purchasing: currentUser.can_manage_purchasing,
          can_manage_users: currentUser.can_manage_users,
          can_use_pos: currentUser.can_use_pos,
          can_view_sales: currentUser.can_view_sales,
          can_submit_stocktake: currentUser.can_submit_stocktake,
        },
      });
    } catch (err) {
      console.error("Session user lookup failed:", err.message);
      return res.status(500).json({ message: "ไม่สามารถตรวจสอบผู้ใช้ได้" });
    }
  } else {
    res.json({ loggedIn: false });
  }
});

const PROFILE_AVATAR_EMOJIS = new Set([
  "✨",
  "🎨",
  "🚀",
  "🎮",
  "📚",
  "💎",
  "🎧",
  "☕",
  "🌟",
  "🧋",
  "🌈",
  "🪩",
]);
const PROFILE_AVATAR_COLORS = new Set([
  "sage",
  "teal",
  "blue",
  "amber",
  "coral",
  "slate",
]);

function isSupportedImage(image, mimeType, maxBytes) {
  if (
    !Buffer.isBuffer(image) ||
    image.length === 0 ||
    image.length > maxBytes
  ) {
    return false;
  }

  if (mimeType === "image/png") {
    return image
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === "image/jpeg") {
    return image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      image.length >= 12 &&
      image.toString("ascii", 0, 4) === "RIFF" &&
      image.toString("ascii", 8, 12) === "WEBP"
    );
  }
  return false;
}

function isSupportedAvatarImage(image, mimeType) {
  return isSupportedImage(image, mimeType, 512 * 1024);
}

function isSupportedProductImage(image, mimeType) {
  return isSupportedImage(image, mimeType, 2 * 1024 * 1024);
}

const PROFILE_WORK_STATUSES = new Set(["working", "break", "meeting", "away"]);
const PRESENCE_TIMEOUT = "3 minutes";

async function touchUserPresence(userId, sessionId) {
  await pool.query(
    `DELETE FROM user_presence
     WHERE user_id = $1 AND session_id <> $2
       AND last_seen_at < NOW() - INTERVAL '${PRESENCE_TIMEOUT}'`,
    [userId, sessionId],
  );
  await pool.query(
    `INSERT INTO user_presence (user_id, session_id, last_seen_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (user_id, session_id)
     DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`,
    [userId, sessionId],
  );
}

app.post("/api/me/presence", requireLogin, async (req, res) => {
  try {
    await touchUserPresence(req.session.user.id, req.sessionID);
    res.json({ online: true });
  } catch (err) {
    console.error("User presence update failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถอัปเดตสถานะออนไลน์ได้" });
  }
});

app.put("/api/me/status", requireLogin, async (req, res) => {
  const workStatus = req.body?.work_status;
  if (
    typeof workStatus !== "string" ||
    !PROFILE_WORK_STATUSES.has(workStatus)
  ) {
    return res.status(400).json({ message: "กรุณาเลือกสถานะที่รองรับ" });
  }
  try {
    const result = await pool.query(
      `UPDATE users SET work_status = $1
       WHERE user_id = $2
       RETURNING work_status`,
      [workStatus, req.session.user.id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: "ไม่พบบัญชีผู้ใช้" });
    }
    await touchUserPresence(req.session.user.id, req.sessionID);
    req.session.user.work_status = result.rows[0].work_status;
    broadcastTeamStatusRefresh();
    res.json({ work_status: result.rows[0].work_status });
  } catch (err) {
    console.error("Profile work status update failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถบันทึกสถานะได้" });
  }
});

app.get("/api/team-status", requireLogin, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
              COALESCE(
                NULLIF(BTRIM(CONCAT_WS(' ', NULLIF(first_name, ''), NULLIF(last_name, ''))), ''),
                username
              ) AS display_name,
              role,
              CASE WHEN presence.last_seen_at IS NULL THEN 'offline'
                   ELSE COALESCE(work_status, 'working')
              END AS work_status,
              avatar_emoji, avatar_color
       FROM users
       LEFT JOIN (
         SELECT user_id, MAX(last_seen_at) AS last_seen_at
         FROM user_presence
         WHERE last_seen_at >= NOW() - INTERVAL '${PRESENCE_TIMEOUT}'
         GROUP BY user_id
       ) AS presence ON presence.user_id = users.user_id
       WHERE is_active = true AND is_deleted = false
       ORDER BY (presence.last_seen_at IS NULL), display_name`,
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Team work status lookup failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถโหลดสถานะทีมได้" });
  }
});

app.get("/api/me/avatar", requireLogin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT avatar_image, avatar_mime_type FROM users WHERE user_id = $1",
      [req.session.user.id],
    );
    const avatar = result.rows[0];
    if (!avatar?.avatar_image || !avatar.avatar_mime_type) {
      return res.status(404).json({ message: "ยังไม่มีรูปโปรไฟล์" });
    }
    res.setHeader("Content-Type", avatar.avatar_mime_type);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(avatar.avatar_image);
  } catch (err) {
    console.error("Profile avatar lookup failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถโหลดรูปโปรไฟล์ได้" });
  }
});

app.put("/api/me/avatar/color", requireLogin, async (req, res) => {
  const color = req.body?.color;
  if (typeof color !== "string" || !PROFILE_AVATAR_COLORS.has(color)) {
    return res.status(400).json({ message: "กรุณาเลือกสีอวาตาร์ที่รองรับ" });
  }
  try {
    const result = await pool.query(
      `UPDATE users
       SET avatar_color = $1, avatar_emoji = NULL
       WHERE user_id = $2
       RETURNING avatar_emoji, avatar_color,
                 (avatar_image IS NOT NULL) AS has_avatar`,
      [color, req.session.user.id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: "ไม่พบบัญชีผู้ใช้" });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error("Profile avatar color update failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถบันทึกสีอวาตาร์ได้" });
  }
});

app.put("/api/me/avatar", requireLogin, async (req, res) => {
  const emoji = req.body?.emoji;
  if (typeof emoji !== "string" || !PROFILE_AVATAR_EMOJIS.has(emoji)) {
    return res.status(400).json({ message: "กรุณาเลือกอีโมจิที่รองรับ" });
  }
  try {
    const result = await pool.query(
      `UPDATE users
       SET avatar_emoji = $1, avatar_image = NULL, avatar_mime_type = NULL
       WHERE user_id = $2
      RETURNING avatar_emoji, avatar_color`,
      [emoji, req.session.user.id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: "ไม่พบบัญชีผู้ใช้" });
    }
    res.json({
      avatar_emoji: result.rows[0].avatar_emoji,
      avatar_color: result.rows[0].avatar_color,
      has_avatar: false,
    });
  } catch (err) {
    console.error("Profile emoji update failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถบันทึกอีโมจิได้" });
  }
});

app.put(
  "/api/me/avatar/image",
  requireLogin,
  (req, res, next) => {
    express.raw({
      type: ["image/png", "image/jpeg", "image/webp"],
      limit: "512kb",
    })(req, res, (err) => {
      if (err) {
        return res.status(err.status || 400).json({
          message: "รูปต้องเป็น PNG, JPEG หรือ WebP และมีขนาดไม่เกิน 512KB",
        });
      }
      next();
    });
  },
  async (req, res) => {
    const mimeType = req.get("content-type");
    if (!isSupportedAvatarImage(req.body, mimeType)) {
      return res.status(400).json({
        message: "รูปต้องเป็น PNG, JPEG หรือ WebP และมีขนาดไม่เกิน 512KB",
      });
    }
    try {
      const result = await pool.query(
        `UPDATE users
         SET avatar_emoji = NULL, avatar_image = $1, avatar_mime_type = $2
         WHERE user_id = $3
         RETURNING user_id, avatar_color`,
        [req.body, mimeType, req.session.user.id],
      );
      if (!result.rows.length) {
        return res.status(404).json({ message: "ไม่พบบัญชีผู้ใช้" });
      }
      res.json({
        avatar_emoji: null,
        avatar_color: result.rows[0].avatar_color,
        has_avatar: true,
      });
    } catch (err) {
      console.error("Profile image update failed:", err.message);
      res.status(500).json({ message: "ไม่สามารถบันทึกรูปโปรไฟล์ได้" });
    }
  },
);

app.delete("/api/me/avatar", requireLogin, async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE users
         SET avatar_emoji = NULL, avatar_image = NULL,
           avatar_mime_type = NULL, avatar_color = 'sage'
       WHERE user_id = $1
         RETURNING user_id, avatar_color`,
      [req.session.user.id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: "ไม่พบบัญชีผู้ใช้" });
    }
    res.json({
      avatar_emoji: null,
      avatar_color: result.rows[0].avatar_color,
      has_avatar: false,
    });
  } catch (err) {
    console.error("Profile avatar reset failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถลบรูปโปรไฟล์ได้" });
  }
});

app.post("/api/logout", (req, res) => {
  const destroySession = () =>
    req.session.destroy((error) => {
      if (error) {
        return res.status(500).json({ message: "ออกจากระบบไม่สำเร็จ" });
      }
      res.clearCookie("connect.sid", {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction,
      });
      res.setHeader(
        "Cache-Control",
        "no-store, no-cache, must-revalidate, private",
      );
      res.json({ message: "ออกจากระบบสำเร็จ" });
    });
  if (!req.session.user?.id) return destroySession();
  pool
    .query("DELETE FROM user_presence WHERE user_id = $1 AND session_id = $2", [
      req.session.user.id,
      req.sessionID,
    ])
    .then(() => broadcastTeamStatusRefresh())
    .catch((err) => console.error("User presence logout failed:", err.message))
    .finally(destroySession);
});

// ==========================================
// --- Product APIs ---
// ==========================================

app.get("/api/products/:id/image", requireLogin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT image, mime_type FROM product_images WHERE product_id = $1",
      [req.params.id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: "สินค้านี้ยังไม่มีรูปภาพ" });
    }
    res.type(result.rows[0].mime_type);
    res.set("Cache-Control", "private, max-age=300");
    res.send(result.rows[0].image);
  } catch (err) {
    console.error("Product image load failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถโหลดรูปสินค้าได้" });
  }
});

app.put(
  "/api/products/:id/image",
  requireLogin,
  requireManager,
  (req, res, next) => {
    express.raw({
      type: ["image/png", "image/jpeg", "image/webp"],
      limit: "2mb",
    })(req, res, (err) => {
      if (err) {
        return res.status(err.status || 400).json({
          message: "รูปต้องเป็น PNG, JPEG หรือ WebP และมีขนาดไม่เกิน 2MB",
        });
      }
      next();
    });
  },
  async (req, res) => {
    const mimeType = req.get("content-type");
    if (!isSupportedProductImage(req.body, mimeType)) {
      return res.status(400).json({
        message: "รูปต้องเป็น PNG, JPEG หรือ WebP และมีขนาดไม่เกิน 2MB",
      });
    }
    try {
      const product = await pool.query(
        "SELECT product_id FROM products WHERE product_id = $1 AND is_deleted = false",
        [req.params.id],
      );
      if (!product.rows.length) {
        return res.status(404).json({ message: "ไม่พบสินค้าที่ต้องการ" });
      }
      await pool.query(
        `INSERT INTO product_images (product_id, image, mime_type, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (product_id)
         DO UPDATE SET image = EXCLUDED.image, mime_type = EXCLUDED.mime_type,
           updated_at = NOW()`,
        [req.params.id, req.body, mimeType],
      );
      res.json({ has_image: true });
    } catch (err) {
      console.error("Product image update failed:", err.message);
      res.status(500).json({ message: "ไม่สามารถบันทึกรูปสินค้าได้" });
    }
  },
);

app.delete(
  "/api/products/:id/image",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        "DELETE FROM product_images WHERE product_id = $1 RETURNING product_id",
        [req.params.id],
      );
      if (!result.rows.length) {
        return res.status(404).json({ message: "ไม่พบรูปสินค้าที่ต้องการลบ" });
      }
      res.json({ has_image: false });
    } catch (err) {
      console.error("Product image delete failed:", err.message);
      res.status(500).json({ message: "ไม่สามารถลบรูปสินค้าได้" });
    }
  },
);

// ดูรายการสินค้า
app.get("/api/products", requireLogin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT p.*, c.category_name,
        (pi.product_id IS NOT NULL) AS has_image,
        pi.updated_at AS image_updated_at,
        COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object('sell_price', damaged.sell_price, 'quantity', damaged.quantity)
            ORDER BY damaged.sell_price
          )
          FROM (
            SELECT sell_price, SUM(quantity_remaining)::int AS quantity
            FROM inventory_lots
            WHERE product_id = p.product_id
              AND stock_condition = 'damaged'
              AND quantity_remaining > 0
            GROUP BY sell_price
          ) damaged
        ), '[]'::jsonb) AS damaged_offers
      FROM products p 
      LEFT JOIN categories c ON p.category_id = c.category_id 
      LEFT JOIN product_images pi ON pi.product_id = p.product_id
      ${
        req.query.include_inactive === "true"
          ? "WHERE p.is_deleted = false"
          : "WHERE p.is_active = true AND p.is_deleted = false"
      }
      ORDER BY p.product_id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// ดูรายละเอียดล็อต FIFO ของสินค้า
app.get(
  "/api/products/:id/lots",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT lot_id, purchase_order_id, quantity_received,
                quantity_remaining, quantity_received - quantity_remaining AS quantity_sold,
                unit_cost, stock_condition, sell_price, received_at
         FROM inventory_lots
         WHERE product_id = $1
         ORDER BY received_at ASC, lot_id ASC`,
        [req.params.id],
      );
      res.json(result.rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

// เพิ่มสินค้า
app.post("/api/products", requireLogin, requireManager, async (req, res) => {
  const product = parseProductInput(req.body);
  if (product.error) return res.status(400).json({ message: product.error });
  try {
    const result = await pool.query(
      "INSERT INTO products (sku, product_name, category_id, cost_price, sell_price, current_stock, reorder_point) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *",
      [
        product.sku,
        product.productName,
        product.categoryId,
        product.costPrice,
        product.sellPrice,
        product.currentStock,
        product.reorderPoint,
      ],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "ไม่พบสินค้า" });
    }
    if (product.currentStock > 0) {
      await pool.query(
        `INSERT INTO inventory_lots
         (product_id, quantity_received, quantity_remaining, unit_cost)
         VALUES ($1, $2, $2, $3)`,
        [result.rows[0].product_id, product.currentStock, product.costPrice],
      );
    }
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "product.created",
      entityType: "product",
      entityId: result.rows[0].product_id,
      details: { sku: product.sku, productName: product.productName },
    });
    res.json(result.rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      const existing = await pool.query(
        "SELECT is_active, is_deleted FROM products WHERE sku = $1",
        [product.sku],
      );
      const message = existing.rows[0]?.is_deleted
        ? "SKU นี้เคยถูกลบออกจากแคตตาล็อกแล้ว กรุณาใช้ SKU ใหม่"
        : existing.rows[0]?.is_active === false
          ? "SKU นี้เป็นสินค้าที่ถูกซ่อนไว้ กรุณาเปิดขายจากหน้าแก้ไขสินค้า หรือใช้ SKU ใหม่"
          : "SKU นี้มีอยู่แล้ว กรุณาใช้ SKU อื่น";
      return res.status(409).json({ message });
    }
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// แก้ไขสินค้า
app.put("/api/products/:id", requireLogin, requireManager, async (req, res) => {
  const { id } = req.params;
  const product = parseProductInput(req.body);
  if (product.error) return res.status(400).json({ message: product.error });
  const requestedStockNote = String(req.body.stock_note || "")
    .trim()
    .slice(0, 200);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const previous = await client.query(
      "SELECT current_stock, is_deleted FROM products WHERE product_id = $1 FOR UPDATE",
      [id],
    );
    if (previous.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "ไม่พบสินค้า" });
    }
    if (previous.rows[0].is_deleted) {
      await client.query("ROLLBACK");
      return res
        .status(409)
        .json({ message: "สินค้านี้ถูกลบออกจากแคตตาล็อกแล้ว" });
    }
    const reconciled = await reconcileProductStock(
      client,
      id,
      req.session.user.id,
    );
    const effectivePreviousStock =
      reconciled.found && reconciled.mismatch
        ? reconciled.lotStock
        : Number(previous.rows[0].current_stock);
    const stockDifference = product.currentStock - effectivePreviousStock;
    if (stockDifference !== 0 && !requestedStockNote) {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({ message: "กรุณาระบุเหตุผลเมื่อมีการปรับจำนวนสต็อก" });
    }
    const result = await client.query(
      "UPDATE products SET sku = $1, product_name = $2, category_id = $3, cost_price = $4, sell_price = $5, current_stock = $6, reorder_point = $7 WHERE product_id = $8 RETURNING *",
      [
        product.sku,
        product.productName,
        product.categoryId,
        product.costPrice,
        product.sellPrice,
        product.currentStock,
        product.reorderPoint,
        id,
      ],
    );
    if (stockDifference !== 0) {
      const adjustmentReference = `ADJUST-${Date.now()}`;
      await client.query(
        `INSERT INTO stock_movements
         (product_id, movement_type, quantity, reference_no, note, user_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          id,
          stockDifference > 0 ? "IN" : "OUT",
          Math.abs(stockDifference),
          adjustmentReference,
          requestedStockNote,
          req.session.user.id,
        ],
      );
      if (stockDifference > 0) {
        await client.query(
          `INSERT INTO inventory_lots
           (product_id, quantity_received, quantity_remaining, unit_cost)
           VALUES ($1, $2, $2, $3)`,
          [id, stockDifference, product.costPrice],
        );
      } else {
        let remaining = Math.abs(stockDifference);
        const lots = await client.query(
          `SELECT lot_id, quantity_remaining
           FROM inventory_lots
           WHERE product_id = $1 AND stock_condition = 'normal'
             AND quantity_remaining > 0
           ORDER BY received_at ASC, lot_id ASC
           FOR UPDATE`,
          [id],
        );
        for (const lot of lots.rows) {
          if (remaining <= 0) break;
          const deducted = Math.min(remaining, Number(lot.quantity_remaining));
          await client.query(
            "UPDATE inventory_lots SET quantity_remaining = quantity_remaining - $1 WHERE lot_id = $2",
            [deducted, lot.lot_id],
          );
          remaining -= deducted;
        }
        if (remaining > 0) {
          throw new Error(
            "ไม่สามารถลดสต็อกได้ เพราะจำนวนในล็อต FIFO ไม่เพียงพอ กรุณาตรวจนับสต็อกก่อน",
          );
        }
      }
    }
    await writeAuditLog(client, {
      userId: req.session.user.id,
      action: "product.updated",
      entityType: "product",
      entityId: id,
      details: {
        sku: product.sku,
        productName: product.productName,
        previousStock: effectivePreviousStock,
        currentStock: product.currentStock,
        stockReason: requestedStockNote || null,
      },
    });
    await client.query("COMMIT");
    res.json(result.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  } finally {
    client.release();
  }
});

app.post(
  "/api/products/:id/delete-requests",
  requireLogin,
  requireManager,
  async (req, res) => {
    const reason = String(req.body.reason || "")
      .trim()
      .slice(0, 200);
    if (!reason) {
      return res.status(400).json({ message: "กรุณาระบุเหตุผลที่ขอลบสินค้า" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const product = await client.query(
        `SELECT product_id, sku, product_name, current_stock, is_deleted
         FROM products WHERE product_id = $1 FOR UPDATE`,
        [req.params.id],
      );
      if (!product.rows.length) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      if (product.rows[0].is_deleted) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ message: "สินค้านี้ถูกลบออกจากแคตตาล็อกแล้ว" });
      }
      const pending = await client.query(
        `SELECT request_id FROM product_delete_requests
         WHERE product_id = $1 AND status = 'pending'`,
        [req.params.id],
      );
      if (pending.rows.length) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ message: "สินค้านี้มีคำขอลบที่รออนุมัติอยู่แล้ว" });
      }
      const snapshot = product.rows[0];
      const history = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM sale_items WHERE product_id = $1) AS sale_items,
           (SELECT COUNT(*)::int FROM purchase_order_items WHERE product_id = $1) AS purchase_items,
           (SELECT COUNT(*)::int FROM stock_movements WHERE product_id = $1) AS stock_movements`,
        [req.params.id],
      );
      snapshot.history = history.rows[0];
      const request = await client.query(
        `INSERT INTO product_delete_requests
         (product_id, requested_by, product_snapshot, reason)
         VALUES ($1, $2, $3::jsonb, $4) RETURNING request_id`,
        [req.params.id, req.session.user.id, JSON.stringify(snapshot), reason],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "product.delete_requested",
        entityType: "product_delete_request",
        entityId: request.rows[0].request_id,
        details: {
          productId: snapshot.product_id,
          sku: snapshot.sku,
          productName: snapshot.product_name,
          reason,
        },
      });
      await client.query("COMMIT");
      res.status(201).json({
        message: "ส่งคำขอลบสินค้าแล้ว รอผู้มีสิทธิ์ Inventory คนอื่นอนุมัติ",
        request_id: request.rows[0].request_id,
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "23505") {
        return res
          .status(409)
          .json({ message: "สินค้านี้มีคำขอลบที่รออนุมัติอยู่แล้ว" });
      }
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

app.get(
  "/api/product-delete-requests",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT r.request_id, r.product_id, r.product_snapshot, r.reason,
                r.created_at, u.username AS requested_by
         FROM product_delete_requests r
         JOIN users u ON u.user_id = r.requested_by
         WHERE r.status = 'pending'
         ORDER BY r.created_at ASC, r.request_id ASC`,
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดคำขอลบสินค้าไม่สำเร็จ" });
    }
  },
);

app.get(
  "/api/my-product-delete-notifications",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT request_id, product_snapshot, reason, status, decision_note,
                decided_at
         FROM product_delete_requests
         WHERE requested_by = $1
           AND status IN ('approved', 'rejected')
           AND requester_seen_at IS NULL
         ORDER BY decided_at ASC, request_id ASC`,
        [req.session.user.id],
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดผลคำขอลบสินค้าไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/my-product-delete-notifications/:id/read",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        `UPDATE product_delete_requests SET requester_seen_at = NOW()
         WHERE request_id = $1 AND requested_by = $2
           AND status IN ('approved', 'rejected') AND requester_seen_at IS NULL
         RETURNING request_id`,
        [req.params.id, req.session.user.id],
      );
      if (!result.rows.length) {
        return res.status(404).json({ message: "ไม่พบการแจ้งเตือนนี้" });
      }
      res.json({ message: "อ่านการแจ้งเตือนแล้ว" });
    } catch (err) {
      res.status(500).json({ message: "บันทึกการแจ้งเตือนไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/product-delete-requests/:id/approve",
  requireLogin,
  requireManager,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const request = await client.query(
        `SELECT request_id, product_id, requested_by, product_snapshot
         FROM product_delete_requests
         WHERE request_id = $1 AND status = 'pending' FOR UPDATE`,
        [req.params.id],
      );
      if (!request.rows.length) throw new Error("ไม่พบคำขอที่รออนุมัติ");
      const deletion = request.rows[0];
      if (Number(deletion.requested_by) === Number(req.session.user.id)) {
        throw new Error("ผู้ส่งคำขอไม่สามารถอนุมัติคำขอของตัวเองได้");
      }
      const product = await client.query(
        `SELECT product_id, sku, product_name, current_stock, is_deleted
         FROM products WHERE product_id = $1 FOR UPDATE`,
        [deletion.product_id],
      );
      if (!product.rows.length) throw new Error("ไม่พบสินค้า อาจถูกลบไปแล้ว");
      if (product.rows[0].is_deleted) {
        throw new Error("สินค้านี้ถูกลบออกจากแคตตาล็อกแล้ว");
      }
      const currentHistory = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM sale_items WHERE product_id = $1) AS sale_items,
           (SELECT COUNT(*)::int FROM purchase_order_items WHERE product_id = $1) AS purchase_items,
           (SELECT COUNT(*)::int FROM stock_movements WHERE product_id = $1) AS stock_movements`,
        [deletion.product_id],
      );
      const original = deletion.product_snapshot;
      const current = product.rows[0];
      const originalHistory = original.history;
      const latestHistory = currentHistory.rows[0];
      if (
        current.sku !== original.sku ||
        current.product_name !== original.product_name ||
        Number(current.current_stock) !== Number(original.current_stock) ||
        Number(latestHistory.sale_items) !==
          Number(originalHistory.sale_items) ||
        Number(latestHistory.purchase_items) !==
          Number(originalHistory.purchase_items) ||
        Number(latestHistory.stock_movements) !==
          Number(originalHistory.stock_movements)
      ) {
        throw new Error(
          "ข้อมูลหรือประวัติสินค้ามีการเปลี่ยนแปลง กรุณาส่งคำขอลบใหม่",
        );
      }
      await reconcileProductStock(
        client,
        deletion.product_id,
        req.session.user.id,
      );
      const remainingStock = await client.query(
        `SELECT current_stock FROM products WHERE product_id = $1`,
        [deletion.product_id],
      );
      const writtenOff = Number(remainingStock.rows[0]?.current_stock || 0);
      await client.query(
        `SELECT lot_id FROM inventory_lots
         WHERE product_id = $1 AND stock_condition = 'normal'
           AND quantity_remaining > 0 FOR UPDATE`,
        [deletion.product_id],
      );
      await client.query(
        `UPDATE inventory_lots SET quantity_remaining = 0
         WHERE product_id = $1 AND stock_condition = 'normal'
           AND quantity_remaining > 0`,
        [deletion.product_id],
      );
      if (writtenOff > 0) {
        await client.query(
          `INSERT INTO stock_movements
           (product_id, movement_type, quantity, reference_no, note, user_id)
           VALUES ($1, 'OUT', $2, $3, $4, $5)`,
          [
            deletion.product_id,
            writtenOff,
            `DELETE-${deletion.product_id}`,
            "ตัดสต็อกคงเหลือเมื่อลบสินค้าออกจากแคตตาล็อก",
            req.session.user.id,
          ],
        );
      }
      await client.query(
        `UPDATE products
         SET is_deleted = true, is_active = false, current_stock = 0
         WHERE product_id = $1`,
        [deletion.product_id],
      );
      await client.query(
        `UPDATE product_delete_requests
         SET status = 'approved', decided_by = $1, decided_at = NOW()
         WHERE request_id = $2`,
        [req.session.user.id, req.params.id],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "product.deleted",
        entityType: "product_delete_request",
        entityId: req.params.id,
        details: {
          productId: deletion.product_id,
          product: deletion.product_snapshot,
          catalogRemoved: true,
          historyPreserved: true,
          writtenOffStock: writtenOff,
        },
      });
      await client.query("COMMIT");
      res.json({
        message: "อนุมัติและลบสินค้าออกจากแคตตาล็อกแล้ว ประวัติการขายยังคงไว้",
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/product-delete-requests/:id/reject",
  requireLogin,
  requireManager,
  async (req, res) => {
    const note = String(req.body.note || "")
      .trim()
      .slice(0, 200);
    if (!note) {
      return res.status(400).json({ message: "กรุณาระบุเหตุผลที่ไม่อนุมัติ" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `UPDATE product_delete_requests
         SET status = 'rejected', decided_by = $1, decision_note = $2,
             decided_at = NOW()
         WHERE request_id = $3 AND status = 'pending'
         RETURNING request_id, product_id, product_snapshot`,
        [req.session.user.id, note, req.params.id],
      );
      if (!result.rows.length) throw new Error("ไม่พบคำขอที่รออนุมัติ");
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "product.delete_rejected",
        entityType: "product_delete_request",
        entityId: req.params.id,
        details: { productId: result.rows[0].product_id, note },
      });
      await client.query("COMMIT");
      res.json({ message: "ไม่อนุมัติคำขอลบสินค้าแล้ว" });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.patch(
  "/api/products/:id/status",
  requireLogin,
  requireManager,
  async (req, res) => {
    if (typeof req.body.is_active !== "boolean") {
      return res.status(400).json({ message: "สถานะสินค้าไม่ถูกต้อง" });
    }
    try {
      const existing = await pool.query(
        "SELECT is_deleted FROM products WHERE product_id = $1",
        [req.params.id],
      );
      if (!existing.rows.length) {
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      if (existing.rows[0].is_deleted) {
        return res
          .status(409)
          .json({ message: "สินค้านี้ถูกลบออกจากแคตตาล็อกแล้ว" });
      }
      const result = await pool.query(
        "UPDATE products SET is_active = $1 WHERE product_id = $2 AND is_deleted = false RETURNING *",
        [req.body.is_active, req.params.id],
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      res.json({
        message: req.body.is_active
          ? "เปิดการขายสินค้าแล้ว"
          : "ปิดการขายสินค้าแล้ว",
        product: result.rows[0],
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get("/api/stocktake-session", requireStocktakeAccess, async (req, res) => {
  try {
    const session = await pool.query(
      `SELECT session_id, title, status, created_by, submitted_by,
                created_at, submitted_at, decision_note
         FROM stocktake_sessions
         WHERE status IN ('draft', 'needs_recount', 'submitted')
         ORDER BY session_id DESC LIMIT 1`,
    );
    if (!session.rows.length) return res.json({ session: null, items: [] });
    const items = await pool.query(
      `SELECT item_id, product_id, sku, product_name, previous_stock,
                lot_stock, counted_stock, note, counted_at, recount_reason,
                is_required
         FROM stocktake_session_items
         WHERE session_id = $1
         ORDER BY product_name ASC, product_id ASC`,
      [session.rows[0].session_id],
    );
    res.json({ session: session.rows[0], items: items.rows });
  } catch (err) {
    res.status(500).json({ message: "โหลดรอบตรวจนับไม่สำเร็จ" });
  }
});

app.post(
  "/api/stocktake-sessions",
  requireStocktakeSubmitter,
  async (req, res) => {
    const title = String(req.body.title || "")
      .trim()
      .slice(0, 120);
    if (!title)
      return res.status(400).json({ message: "กรุณาระบุชื่อรอบตรวจนับ" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const legacyPending = await client.query(
        "SELECT 1 FROM stocktake_requests WHERE status = 'pending' LIMIT 1",
      );
      if (legacyPending.rows.length) {
        throw new Error(
          "มีคำขอตรวจนับรายสินค้ารออนุมัติ กรุณาปิดคำขอเดิมก่อนเริ่มรอบใหม่",
        );
      }
      const session = await client.query(
        `INSERT INTO stocktake_sessions (title, created_by)
         VALUES ($1, $2) RETURNING session_id`,
        [title, req.session.user.id],
      );
      const sessionId = session.rows[0].session_id;
      const items = await client.query(
        `INSERT INTO stocktake_session_items
         (session_id, product_id, sku, product_name, previous_stock, lot_stock)
         SELECT $1, p.product_id, p.sku, p.product_name, p.current_stock,
                COALESCE(l.lot_stock, 0)::int
         FROM products p
         LEFT JOIN (
           SELECT product_id, SUM(quantity_remaining)::int AS lot_stock
           FROM inventory_lots
           WHERE stock_condition = 'normal'
           GROUP BY product_id
         ) l ON l.product_id = p.product_id
         WHERE p.is_active = true AND p.is_deleted = false
         ORDER BY p.product_name ASC, p.product_id ASC`,
        [sessionId],
      );
      if (!items.rowCount) throw new Error("ไม่มีสินค้าเปิดขายให้ตรวจนับ");
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stocktake.session_created",
        entityType: "stocktake_session",
        entityId: sessionId,
        details: { title, productCount: items.rowCount },
      });
      await client.query("COMMIT");
      res.status(201).json({
        message: "เริ่มรอบตรวจนับแล้ว",
        session_id: sessionId,
        product_count: items.rowCount,
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "23505") {
        return res
          .status(409)
          .json({ message: "มีรอบตรวจนับที่ยังไม่ปิดอยู่แล้ว" });
      }
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.put(
  "/api/stocktake-sessions/:id/items",
  requireStocktakeSubmitter,
  async (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const normalized = [];
    const seen = new Set();
    for (const item of items) {
      const itemId = Number(item.item_id);
      const countedStock =
        item.counted_stock === null || item.counted_stock === ""
          ? null
          : Number(item.counted_stock);
      const note = String(item.note || "")
        .trim()
        .slice(0, 200);
      if (!Number.isInteger(itemId) || seen.has(itemId)) {
        return res
          .status(400)
          .json({ message: "รายการสินค้าที่ส่งมาไม่ถูกต้อง" });
      }
      if (
        countedStock !== null &&
        (!Number.isInteger(countedStock) || countedStock < 0)
      ) {
        return res
          .status(400)
          .json({ message: "จำนวนที่นับได้ต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป" });
      }
      seen.add(itemId);
      normalized.push({ itemId, countedStock, note });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const session = await client.query(
        `SELECT status, created_by FROM stocktake_sessions
         WHERE session_id = $1 FOR UPDATE`,
        [req.params.id],
      );
      if (!session.rows.length) throw new Error("ไม่พบรอบตรวจนับ");
      if (Number(session.rows[0].created_by) !== Number(req.session.user.id)) {
        throw new Error("เฉพาะผู้สร้างรอบเท่านั้นที่แก้ไขฉบับร่างได้");
      }
      if (!["draft", "needs_recount"].includes(session.rows[0].status)) {
        throw new Error("รอบตรวจนับถูกส่งให้อนุมัติแล้ว ไม่สามารถแก้ไขได้");
      }
      const storedItems = await client.query(
        `SELECT item_id
         FROM stocktake_session_items
         WHERE session_id = $1 AND is_required = true
           AND item_id = ANY($2::bigint[])`,
        [req.params.id, normalized.map((item) => item.itemId)],
      );
      if (storedItems.rows.length !== normalized.length) {
        throw new Error("มีรายการที่ไม่อยู่ในรอบตรวจนับนี้");
      }
      for (const item of normalized) {
        await client.query(
          `UPDATE stocktake_session_items
             SET counted_stock = $1::integer, note = $2, updated_by = $3,
               counted_at = CASE WHEN $1::integer IS NULL THEN NULL ELSE NOW() END,
               recount_reason = CASE WHEN $1::integer IS NULL THEN recount_reason ELSE NULL END
           WHERE session_id = $4 AND item_id = $5`,
          [
            item.countedStock,
            item.note,
            req.session.user.id,
            req.params.id,
            item.itemId,
          ],
        );
      }
      await client.query("COMMIT");
      res.json({ message: "บันทึกร่างผลตรวจนับแล้ว" });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/stocktake-sessions/:id/submit",
  requireStocktakeSubmitter,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const session = await client.query(
        `SELECT session_id, title, status, created_by FROM stocktake_sessions
         WHERE session_id = $1 FOR UPDATE`,
        [req.params.id],
      );
      if (!session.rows.length) throw new Error("ไม่พบรอบตรวจนับ");
      if (Number(session.rows[0].created_by) !== Number(req.session.user.id)) {
        throw new Error("เฉพาะผู้สร้างรอบเท่านั้นที่ส่งผลตรวจนับได้");
      }
      if (!["draft", "needs_recount"].includes(session.rows[0].status)) {
        throw new Error("รอบตรวจนับนี้ไม่อยู่ในสถานะที่ส่งได้");
      }
      const missing = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM stocktake_session_items
         WHERE session_id = $1 AND is_required = true AND counted_stock IS NULL`,
        [req.params.id],
      );
      if (missing.rows[0].count) {
        throw new Error(`ยังนับไม่ครบ ${missing.rows[0].count} รายการ`);
      }
      await client.query(
        `UPDATE stocktake_sessions
         SET status = 'submitted', submitted_by = $1, submitted_at = NOW(),
             decision_note = NULL
         WHERE session_id = $2`,
        [req.session.user.id, req.params.id],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stocktake.session_submitted",
        entityType: "stocktake_session",
        entityId: req.params.id,
        details: { title: session.rows[0].title },
      });
      await client.query("COMMIT");
      res.json({
        message: "ส่งผลตรวจนับทั้งรอบให้ Inventory หรือ Manager แล้ว",
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/stocktake-sessions/:id/cancel",
  requireStocktakeSubmitter,
  async (req, res) => {
    const result = await pool.query(
      `UPDATE stocktake_sessions
       SET status = 'cancelled'
       WHERE session_id = $1 AND created_by = $2
         AND status IN ('draft', 'needs_recount')
       RETURNING session_id, title`,
      [req.params.id, req.session.user.id],
    );
    if (!result.rows.length) {
      return res.status(409).json({
        message: "ยกเลิกรอบนี้ไม่ได้ อาจถูกส่งอนุมัติแล้วหรือไม่ใช่ผู้สร้างรอบ",
      });
    }
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "stocktake.session_cancelled",
      entityType: "stocktake_session",
      entityId: req.params.id,
      details: { title: result.rows[0].title },
    });
    res.json({ message: "ยกเลิกรอบตรวจนับแล้ว" });
  },
);

app.get(
  "/api/stocktake-session-history",
  requireStocktakeAccess,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT s.session_id, s.title, s.status, s.created_at,
                s.submitted_at, s.decided_at, s.decision_note,
                creator.username AS created_by,
                submitter.username AS submitted_by,
                approver.username AS decided_by,
                COUNT(i.item_id) FILTER (WHERE i.is_required = true)::int AS product_count,
                COUNT(i.item_id) FILTER (
                  WHERE i.is_required = true AND i.counted_stock <> i.lot_stock
                )::int AS variance_count
         FROM stocktake_sessions s
         LEFT JOIN users creator ON creator.user_id = s.created_by
         LEFT JOIN users submitter ON submitter.user_id = s.submitted_by
         LEFT JOIN users approver ON approver.user_id = s.decided_by
         LEFT JOIN stocktake_session_items i ON i.session_id = s.session_id
         WHERE s.status IN ('approved', 'rejected', 'cancelled')
         GROUP BY s.session_id, creator.username, submitter.username, approver.username
         ORDER BY COALESCE(s.decided_at, s.created_at) DESC, s.session_id DESC
         LIMIT 50`,
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดประวัติรอบตรวจนับไม่สำเร็จ" });
    }
  },
);

app.get(
  "/api/stocktake-session-history/:id",
  requireStocktakeAccess,
  async (req, res) => {
    try {
      const session = await pool.query(
        `SELECT s.session_id, s.title, s.status, s.created_at,
                s.submitted_at, s.decided_at, s.decision_note,
                creator.username AS created_by,
                submitter.username AS submitted_by,
                approver.username AS decided_by
         FROM stocktake_sessions s
         LEFT JOIN users creator ON creator.user_id = s.created_by
         LEFT JOIN users submitter ON submitter.user_id = s.submitted_by
         LEFT JOIN users approver ON approver.user_id = s.decided_by
         WHERE s.session_id = $1
           AND s.status IN ('approved', 'rejected', 'cancelled')`,
        [req.params.id],
      );
      if (!session.rows.length) {
        return res.status(404).json({ message: "ไม่พบประวัติรอบตรวจนับ" });
      }
      const items = await pool.query(
        `SELECT product_id, sku, product_name, previous_stock, lot_stock,
                counted_stock, counted_stock - lot_stock AS difference,
                note, recount_reason, is_required
         FROM stocktake_session_items
         WHERE session_id = $1
         ORDER BY product_name ASC, product_id ASC`,
        [req.params.id],
      );
      res.json({ session: session.rows[0], items: items.rows });
    } catch (err) {
      res.status(500).json({ message: "โหลดรายละเอียดประวัติไม่สำเร็จ" });
    }
  },
);

app.get(
  "/api/stocktake-approval-sessions",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const sessions = await pool.query(
        `SELECT s.session_id, s.title, s.created_at, s.submitted_at,
                u.username AS submitted_by,
                COUNT(i.item_id) FILTER (WHERE i.is_required = true)::int AS product_count,
                COUNT(i.item_id) FILTER (WHERE i.is_required = true AND i.counted_stock <> i.lot_stock)::int AS variance_count
         FROM stocktake_sessions s
         JOIN users u ON u.user_id = s.submitted_by
         JOIN stocktake_session_items i ON i.session_id = s.session_id
         WHERE s.status = 'submitted'
         GROUP BY s.session_id, s.title, s.created_at, s.submitted_at, u.username
         ORDER BY s.submitted_at ASC, s.session_id ASC`,
      );
      for (const session of sessions.rows) {
        const items = await pool.query(
          `SELECT item_id, product_id, sku, product_name, previous_stock,
                  lot_stock, counted_stock, note
           FROM stocktake_session_items
           WHERE session_id = $1 AND is_required = true
           ORDER BY product_name ASC, product_id ASC`,
          [session.session_id],
        );
        session.items = items.rows;
      }
      res.json(sessions.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดรอบตรวจนับที่รออนุมัติไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/stocktake-sessions/:id/approve",
  requireLogin,
  requireManager,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT * FROM stocktake_sessions
         WHERE session_id = $1 AND status = 'submitted' FOR UPDATE`,
        [req.params.id],
      );
      if (!result.rows.length) throw new Error("ไม่พบรอบตรวจนับที่รออนุมัติ");
      const session = result.rows[0];
      if (Number(session.submitted_by) === Number(req.session.user.id)) {
        throw new Error("ผู้ส่งผลตรวจนับไม่สามารถอนุมัติรอบของตัวเองได้");
      }
      const itemsResult = await client.query(
        `SELECT * FROM stocktake_session_items
         WHERE session_id = $1 AND is_required = true
         ORDER BY product_id ASC FOR UPDATE`,
        [req.params.id],
      );
      const items = itemsResult.rows;
      if (items.some((item) => item.counted_stock === null)) {
        throw new Error("รอบตรวจนับมีรายการไม่ครบ กรุณาส่งผลใหม่");
      }
      const productIds = items.map((item) => item.product_id);
      const products = await client.query(
        `SELECT product_id, product_name, current_stock, cost_price, is_active
         FROM products WHERE product_id = ANY($1::int[])
         ORDER BY product_id ASC FOR UPDATE`,
        [productIds],
      );
      const productMap = new Map(
        products.rows.map((product) => [product.product_id, product]),
      );
      const lots = await client.query(
        `SELECT product_id, lot_id, quantity_remaining
         FROM inventory_lots
         WHERE product_id = ANY($1::int[]) AND stock_condition = 'normal'
         ORDER BY product_id ASC, received_at ASC, lot_id ASC
         FOR UPDATE`,
        [productIds],
      );
      const lotsByProduct = new Map();
      for (const lot of lots.rows) {
        if (!lotsByProduct.has(lot.product_id))
          lotsByProduct.set(lot.product_id, []);
        if (Number(lot.quantity_remaining) > 0) {
          lotsByProduct.get(lot.product_id).push(lot);
        }
      }
      const staleItems = [];
      for (const item of items) {
        const product = productMap.get(item.product_id);
        const productLots = lotsByProduct.get(item.product_id) || [];
        const currentLotStock = productLots.reduce(
          (sum, lot) => sum + Number(lot.quantity_remaining),
          0,
        );
        if (
          !product ||
          !product.is_active ||
          Number(product.current_stock) !== Number(item.previous_stock) ||
          currentLotStock !== Number(item.lot_stock)
        ) {
          staleItems.push({ item, product, currentLotStock });
        }
      }
      if (staleItems.length) {
        for (const stale of staleItems) {
          if (!stale.product || !stale.product.is_active) {
            await client.query(
              `UPDATE stocktake_session_items
               SET is_required = false, counted_stock = NULL, note = '',
                   recount_reason = 'สินค้าไม่เปิดขายหรือถูกลบระหว่างรอบตรวจนับ',
                   updated_by = NULL, counted_at = NULL
               WHERE item_id = $1`,
              [stale.item.item_id],
            );
          } else {
            await client.query(
              `UPDATE stocktake_session_items
               SET previous_stock = $1, lot_stock = $2, counted_stock = NULL,
                   note = '', recount_reason = 'ยอดสต็อกเคลื่อนไหวระหว่างนับ กรุณานับรายการนี้ใหม่',
                   updated_by = NULL, counted_at = NULL
               WHERE item_id = $3`,
              [
                stale.product.current_stock,
                stale.currentLotStock,
                stale.item.item_id,
              ],
            );
          }
        }
        const staleNames = staleItems.map(({ item }) => item.product_name);
        await client.query(
          `UPDATE stocktake_sessions
           SET status = 'needs_recount', submitted_by = NULL, submitted_at = NULL,
               decision_note = 'มีรายการที่ต้องตรวจนับใหม่ เนื่องจากสต็อกเปลี่ยนระหว่างรอบ'
           WHERE session_id = $1`,
          [req.params.id],
        );
        await writeAuditLog(client, {
          userId: req.session.user.id,
          action: "stocktake.recount_requested",
          entityType: "stocktake_session",
          entityId: req.params.id,
          details: { title: session.title, products: staleNames },
        });
        await client.query("COMMIT");
        return res.status(409).json({
          message: `สต็อกเปลี่ยนระหว่างนับ กรุณานับใหม่ ${staleNames.length} รายการ: ${staleNames.join(", ")}`,
        });
      }
      let varianceCount = 0;
      let addedUnits = 0;
      let removedUnits = 0;
      for (const item of items) {
        const product = productMap.get(item.product_id);
        const productLots = lotsByProduct.get(item.product_id) || [];
        const difference = Number(item.counted_stock) - Number(item.lot_stock);
        if (difference !== 0) varianceCount += 1;
        if (difference > 0) addedUnits += difference;
        if (difference < 0) removedUnits += Math.abs(difference);
        if (difference < 0) {
          let remaining = Math.abs(difference);
          for (const lot of productLots) {
            if (remaining <= 0) break;
            const deducted = Math.min(
              remaining,
              Number(lot.quantity_remaining),
            );
            await client.query(
              "UPDATE inventory_lots SET quantity_remaining = quantity_remaining - $1 WHERE lot_id = $2",
              [deducted, lot.lot_id],
            );
            remaining -= deducted;
          }
        } else if (difference > 0) {
          await client.query(
            `INSERT INTO inventory_lots
             (product_id, quantity_received, quantity_remaining, unit_cost)
             VALUES ($1, $2, $2, $3)`,
            [item.product_id, difference, product.cost_price],
          );
        }
        await client.query(
          "UPDATE products SET current_stock = $1 WHERE product_id = $2",
          [item.counted_stock, item.product_id],
        );
        if (difference !== 0) {
          await client.query(
            `INSERT INTO stock_movements
             (product_id, movement_type, quantity, reference_no, note, user_id)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              item.product_id,
              difference > 0 ? "IN" : "OUT",
              Math.abs(difference),
              `STOCKTAKE-${session.session_id}-${item.product_id}`,
              item.note || session.title,
              req.session.user.id,
            ],
          );
        }
      }
      await client.query(
        `UPDATE stocktake_sessions
         SET status = 'approved', decided_by = $1, decided_at = NOW()
         WHERE session_id = $2`,
        [req.session.user.id, req.params.id],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stocktake.session_approved",
        entityType: "stocktake_session",
        entityId: req.params.id,
        details: {
          title: session.title,
          productCount: items.length,
          varianceCount,
          addedUnits,
          removedUnits,
        },
      });
      await client.query("COMMIT");
      res.json({
        message: `อนุมัติรอบตรวจนับ ${session.title} แล้ว ปรับยอด ${items.length} รายการ`,
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/stocktake-sessions/:id/reject",
  requireLogin,
  requireManager,
  async (req, res) => {
    const note = String(req.body.note || "")
      .trim()
      .slice(0, 200);
    if (!note)
      return res.status(400).json({ message: "กรุณาระบุเหตุผลที่ไม่อนุมัติ" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `UPDATE stocktake_sessions
         SET status = 'rejected', decided_by = $1, decision_note = $2,
             decided_at = NOW()
         WHERE session_id = $3 AND status = 'submitted'
         RETURNING title`,
        [req.session.user.id, note, req.params.id],
      );
      if (!result.rows.length) throw new Error("ไม่พบรอบตรวจนับที่รออนุมัติ");
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stocktake.session_rejected",
        entityType: "stocktake_session",
        entityId: req.params.id,
        details: { title: result.rows[0].title, note },
      });
      await client.query("COMMIT");
      res.json({ message: "ไม่อนุมัติรอบตรวจนับแล้ว" });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.get("/api/stocktake", requireLogin, requireManager, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.product_id, p.sku, p.product_name, p.current_stock,
                p.cost_price, p.is_active,
                COALESCE(SUM(l.quantity_remaining), 0)::int AS lot_stock,
                EXISTS (
                  SELECT 1 FROM stocktake_requests r
                  WHERE r.product_id = p.product_id AND r.status = 'pending'
                ) AS has_pending
         FROM products p
         LEFT JOIN inventory_lots l
           ON l.product_id = p.product_id AND l.stock_condition = 'normal'
        WHERE p.is_active = true AND p.is_deleted = false
         GROUP BY p.product_id, p.sku, p.product_name, p.current_stock,
                  p.cost_price, p.is_active
         ORDER BY p.product_name ASC, p.product_id ASC`,
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: "ไม่สามารถโหลดข้อมูลตรวจนับสต็อกได้" });
  }
});

app.post(
  "/api/products/:id/stocktake-requests",
  requireStocktakeSubmitter,
  async (req, res) => {
    const countedStock = Number(req.body.counted_stock);
    const note = String(req.body.note || "")
      .trim()
      .slice(0, 200);
    if (!Number.isInteger(countedStock) || countedStock < 0) {
      return res.status(400).json({ message: "จำนวนที่นับได้ไม่ถูกต้อง" });
    }
    if (!note) {
      return res.status(400).json({ message: "กรุณาระบุหมายเหตุการตรวจนับ" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const activeRound = await client.query(
        `SELECT 1
         FROM stocktake_sessions s
         JOIN stocktake_session_items i ON i.session_id = s.session_id
         WHERE s.status IN ('draft', 'needs_recount', 'submitted')
           AND i.product_id = $1 AND i.is_required = true
         LIMIT 1`,
        [req.params.id],
      );
      if (activeRound.rows.length) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          message: "สินค้านี้อยู่ในรอบตรวจนับทั้งคลังที่กำลังดำเนินการ",
        });
      }
      const product = await client.query(
        `SELECT product_id, sku, product_name, current_stock, is_active, is_deleted
         FROM products WHERE product_id = $1`,
        [req.params.id],
      );
      if (product.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      if (!product.rows[0].is_active || product.rows[0].is_deleted) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "สินค้านี้ถูกซ่อนอยู่" });
      }
      const pending = await client.query(
        `SELECT request_id FROM stocktake_requests
         WHERE product_id = $1 AND status = 'pending'`,
        [req.params.id],
      );
      if (pending.rows.length) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ message: "สินค้านี้มีผลตรวจนับที่รออนุมัติอยู่แล้ว" });
      }
      const lots = await client.query(
        `SELECT COALESCE(SUM(quantity_remaining), 0)::int AS lot_stock
         FROM inventory_lots
         WHERE product_id = $1 AND stock_condition = 'normal'`,
        [req.params.id],
      );
      const request = await client.query(
        `INSERT INTO stocktake_requests
         (product_id, requested_by, product_name, sku, previous_stock,
          lot_stock, counted_stock, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING request_id`,
        [
          req.params.id,
          req.session.user.id,
          product.rows[0].product_name,
          product.rows[0].sku,
          product.rows[0].current_stock,
          lots.rows[0].lot_stock,
          countedStock,
          note,
        ],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stocktake.requested",
        entityType: "product",
        entityId: req.params.id,
        details: {
          productName: product.rows[0].product_name,
          sku: product.rows[0].sku,
          previousStock: Number(product.rows[0].current_stock),
          lotStock: Number(lots.rows[0].lot_stock),
          countedStock,
          note,
          requestId: request.rows[0].request_id,
        },
      });
      await client.query("COMMIT");
      res.status(201).json({
        message: "ส่งผลตรวจนับแล้ว รอ Inventory หรือ Manager อนุมัติ",
        request_id: request.rows[0].request_id,
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "23505") {
        return res
          .status(409)
          .json({ message: "สินค้านี้มีผลตรวจนับที่รออนุมัติอยู่แล้ว" });
      }
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

app.get(
  "/api/stocktake-requests",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT r.request_id, r.product_id, r.product_name, r.sku,
                r.previous_stock, r.lot_stock, r.counted_stock, r.note,
                r.created_at, u.username AS requested_by
         FROM stocktake_requests r
         JOIN users u ON u.user_id = r.requested_by
         WHERE r.status = 'pending'
         ORDER BY r.created_at ASC, r.request_id ASC`,
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดผลตรวจนับที่รออนุมัติไม่สำเร็จ" });
    }
  },
);

app.get(
  "/api/my-stocktake-notifications",
  requireStocktakeAccess,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT session_id, title, status, decision_note, decided_at,
          (SELECT COUNT(*)::int FROM stocktake_session_items i
           WHERE i.session_id = s.session_id AND i.is_required = true) AS product_count
         FROM stocktake_sessions s
         WHERE submitted_by = $1 AND status IN ('approved', 'rejected')
           AND requester_seen_at IS NULL
         ORDER BY decided_at ASC, session_id ASC`,
        [req.session.user.id],
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดผลอนุมัติ Stocktake ไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/my-stocktake-notifications/:id/read",
  requireStocktakeAccess,
  async (req, res) => {
    try {
      const result = await pool.query(
        `UPDATE stocktake_sessions SET requester_seen_at = NOW()
         WHERE session_id = $1 AND submitted_by = $2
           AND status IN ('approved', 'rejected') AND requester_seen_at IS NULL
         RETURNING session_id`,
        [req.params.id, req.session.user.id],
      );
      if (!result.rows.length) {
        return res.status(404).json({ message: "ไม่พบการแจ้งเตือนนี้" });
      }
      res.json({ message: "อ่านการแจ้งเตือนแล้ว" });
    } catch (err) {
      res.status(500).json({ message: "บันทึกการแจ้งเตือนไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/stocktake-requests/:id/approve",
  requireLogin,
  requireManager,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const request = await client.query(
        `SELECT * FROM stocktake_requests
         WHERE request_id = $1 AND status = 'pending' FOR UPDATE`,
        [req.params.id],
      );
      if (!request.rows.length) throw new Error("ไม่พบผลตรวจนับที่รออนุมัติ");
      const stocktake = request.rows[0];
      if (Number(stocktake.requested_by) === Number(req.session.user.id)) {
        throw new Error("ผู้ส่งผลตรวจนับไม่สามารถอนุมัติรายการของตัวเองได้");
      }
      const product = await client.query(
        `SELECT product_id, product_name, current_stock, cost_price, is_active, is_deleted
         FROM products WHERE product_id = $1 FOR UPDATE`,
        [stocktake.product_id],
      );
      if (
        !product.rows.length ||
        !product.rows[0].is_active ||
        product.rows[0].is_deleted
      ) {
        const note = !product.rows.length
          ? "ไม่พบสินค้าแล้ว กรุณาตรวจนับรายการอื่น"
          : "สินค้านี้ถูกปิดขายแล้ว กรุณาตรวจสอบกับ Inventory";
        await client.query(
          `UPDATE stocktake_requests
           SET status = 'rejected', decided_by = $1, decision_note = $2,
               decided_at = NOW()
           WHERE request_id = $3`,
          [req.session.user.id, note, req.params.id],
        );
        await client.query("COMMIT");
        return res.status(409).json({ message: note });
      }
      const lots = await client.query(
        `SELECT lot_id, quantity_remaining
         FROM inventory_lots
         WHERE product_id = $1 AND stock_condition = 'normal'
           AND quantity_remaining > 0
         ORDER BY received_at ASC, lot_id ASC
         FOR UPDATE`,
        [stocktake.product_id],
      );
      const currentLotStock = lots.rows.reduce(
        (sum, lot) => sum + Number(lot.quantity_remaining),
        0,
      );
      if (
        Number(product.rows[0].current_stock) !==
          Number(stocktake.previous_stock) ||
        currentLotStock !== Number(stocktake.lot_stock)
      ) {
        const note = "ยอดสต็อกเปลี่ยนระหว่างรออนุมัติ กรุณาตรวจนับและส่งผลใหม่";
        await client.query(
          `UPDATE stocktake_requests
           SET status = 'rejected', decided_by = $1, decision_note = $2,
               decided_at = NOW()
           WHERE request_id = $3`,
          [req.session.user.id, note, req.params.id],
        );
        await writeAuditLog(client, {
          userId: req.session.user.id,
          action: "stocktake.rejected",
          entityType: "product",
          entityId: stocktake.product_id,
          details: {
            productName: stocktake.product_name,
            note,
            requestId: req.params.id,
          },
        });
        await client.query("COMMIT");
        return res.status(409).json({ message: note });
      }
      const difference = Number(stocktake.counted_stock) - currentLotStock;
      if (difference < 0) {
        let remaining = Math.abs(difference);
        for (const lot of lots.rows) {
          if (remaining <= 0) break;
          const deducted = Math.min(remaining, Number(lot.quantity_remaining));
          await client.query(
            "UPDATE inventory_lots SET quantity_remaining = quantity_remaining - $1 WHERE lot_id = $2",
            [deducted, lot.lot_id],
          );
          remaining -= deducted;
        }
      } else if (difference > 0) {
        await client.query(
          `INSERT INTO inventory_lots
           (product_id, quantity_received, quantity_remaining, unit_cost)
           VALUES ($1, $2, $2, $3)`,
          [stocktake.product_id, difference, product.rows[0].cost_price],
        );
      }
      await client.query(
        "UPDATE products SET current_stock = $1 WHERE product_id = $2",
        [stocktake.counted_stock, stocktake.product_id],
      );
      if (difference !== 0) {
        await client.query(
          `INSERT INTO stock_movements
           (product_id, movement_type, quantity, reference_no, note, user_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            stocktake.product_id,
            difference > 0 ? "IN" : "OUT",
            Math.abs(difference),
            `STOCKTAKE-${stocktake.request_id}`,
            stocktake.note,
            req.session.user.id,
          ],
        );
      }
      await client.query(
        `UPDATE stocktake_requests
         SET status = 'approved', decided_by = $1, decided_at = NOW()
         WHERE request_id = $2`,
        [req.session.user.id, req.params.id],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stock.counted",
        entityType: "product",
        entityId: stocktake.product_id,
        details: {
          productName: stocktake.product_name,
          previousStock: Number(stocktake.previous_stock),
          lotStock: currentLotStock,
          countedStock: Number(stocktake.counted_stock),
          difference,
          note: stocktake.note,
          requestId: stocktake.request_id,
          requestedBy: stocktake.requested_by,
        },
      });
      await client.query("COMMIT");
      res.json({ message: "อนุมัติผลตรวจนับและปรับยอดสต็อกแล้ว" });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/stocktake-requests/:id/reject",
  requireLogin,
  requireManager,
  async (req, res) => {
    const note = String(req.body.note || "")
      .trim()
      .slice(0, 200);
    if (!note)
      return res.status(400).json({ message: "กรุณาระบุเหตุผลที่ไม่อนุมัติ" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `UPDATE stocktake_requests
         SET status = 'rejected', decided_by = $1, decision_note = $2,
             decided_at = NOW()
         WHERE request_id = $3 AND status = 'pending'
         RETURNING product_id, product_name`,
        [req.session.user.id, note, req.params.id],
      );
      if (!result.rows.length) throw new Error("ไม่พบผลตรวจนับที่รออนุมัติ");
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stocktake.rejected",
        entityType: "product",
        entityId: result.rows[0].product_id,
        details: {
          productName: result.rows[0].product_name,
          note,
          requestId: req.params.id,
        },
      });
      await client.query("COMMIT");
      res.json({ message: "ไม่อนุมัติผลตรวจนับแล้ว" });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

// เติมสต็อกสินค้า
app.patch(
  "/api/products/:id/restock",
  requireLogin,
  requireManager,
  async (req, res) => {
    const { id } = req.params;
    const addStock = Number(req.body.add_stock);
    if (!Number.isInteger(addStock) || addStock <= 0) {
      return res
        .status(400)
        .json({ message: "จำนวนสต็อกต้องเป็นจำนวนเต็มที่มากกว่า 0" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT product_id FROM products WHERE product_id = $1 FOR UPDATE",
        [id],
      );
      if (existing.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      await reconcileProductStock(client, id, req.session.user.id);
      const result = await client.query(
        "UPDATE products SET current_stock = current_stock + $1 WHERE product_id = $2 RETURNING *",
        [addStock, id],
      );
      await client.query(
        `INSERT INTO inventory_lots
         (product_id, quantity_received, quantity_remaining, unit_cost)
         VALUES ($1, $2, $2, $3)`,
        [id, addStock, Number(result.rows[0].cost_price || 0)],
      );
      await client.query(
        `INSERT INTO stock_movements
         (product_id, movement_type, quantity, reference_no, note, user_id)
         VALUES ($1, 'IN', $2, $3, $4, $5)`,
        [
          id,
          addStock,
          `RESTOCK-${Date.now()}`,
          "เติมสต็อกสินค้า",
          req.session.user.id,
        ],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "stock.restocked",
        entityType: "product",
        entityId: id,
        details: { quantity: addStock, reference: `RESTOCK-${Date.now()}` },
      });
      await client.query("COMMIT");
      res.json({ message: "เติมสต็อกสำเร็จ", product: result.rows[0] });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

// สร้างคำสั่งซื้อเติมสต็อก โดยยังไม่เพิ่มจำนวนในคลังจนกว่าจะรับสินค้า
async function executeSaleReturn(
  client,
  saleId,
  items,
  reason,
  userId,
  dispositions = [],
) {
  const requested = new Map();
  const dispositionByItem = new Map();
  for (const disposition of dispositions) {
    const itemId = Number(disposition.item_id);
    if (!Number.isInteger(itemId) || dispositionByItem.has(itemId)) {
      throw new Error("วิธีจัดการสินค้าคืนไม่ถูกต้อง");
    }
    dispositionByItem.set(itemId, disposition);
  }
  for (const item of items) {
    const itemId = Number(item.item_id);
    const quantity = Number(item.quantity);
    if (
      !Number.isInteger(itemId) ||
      itemId <= 0 ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      throw new Error("รายการคืนสินค้าไม่ถูกต้อง");
    }
    requested.set(itemId, (requested.get(itemId) || 0) + quantity);
  }
  for (const itemId of dispositionByItem.keys()) {
    if (!requested.has(itemId)) {
      throw new Error("พบผลตรวจสภาพของสินค้าที่ไม่ได้อยู่ในรายการคืน");
    }
  }
  const sale = await client.query(
    `SELECT sale_id, status FROM sales WHERE sale_id = $1 FOR UPDATE`,
    [saleId],
  );
  if (sale.rows.length === 0) throw new Error("ไม่พบบิลขาย");
  if (!["completed", "partially_returned"].includes(sale.rows[0].status)) {
    throw new Error("บิลนี้ไม่สามารถคืนสินค้าเพิ่มได้");
  }
  const saleItems = await client.query(
    `SELECT si.item_id, si.product_id, si.quantity, si.returned_quantity,
            si.unit_price, si.stock_condition, p.product_name
     FROM sale_items si JOIN products p ON p.product_id = si.product_id
     WHERE si.sale_id = $1 FOR UPDATE`,
    [saleId],
  );
  const itemById = new Map(saleItems.rows.map((item) => [item.item_id, item]));
  let returnAmount = 0;
  let returnQuantity = 0;
  const dispositionSummary = [];
  for (const [itemId, quantity] of requested) {
    const item = itemById.get(itemId);
    const available = item
      ? Number(item.quantity) - Number(item.returned_quantity)
      : 0;
    if (!item || quantity > available) {
      throw new Error(
        `จำนวนคืนของ ${item?.product_name || "รายการสินค้า"} เกินจำนวนที่คืนได้`,
      );
    }
    const disposition = dispositionByItem.get(itemId) || {
      condition: "normal",
    };
    const condition = disposition.condition || "normal";
    const damagedSellPrice = Number(disposition.sell_price);
    if (!["normal", "damaged", "discard"].includes(condition)) {
      throw new Error(`วิธีจัดการสินค้าคืนของ ${item.product_name} ไม่ถูกต้อง`);
    }
    if (
      condition === "damaged" &&
      (!Number.isFinite(damagedSellPrice) ||
        damagedSellPrice < 0 ||
        damagedSellPrice >= Number(item.unit_price) ||
        Number(damagedSellPrice.toFixed(2)) !== damagedSellPrice)
    ) {
      throw new Error(
        `ราคาขายสินค้าตำหนิของ ${item.product_name} ต้องต่ำกว่าราคาขายเดิม`,
      );
    }
    const allocations = await client.query(
      `SELECT sil.sale_item_lot_id, sil.lot_id, sil.quantity,
              sil.returned_quantity, sil.unit_cost
       FROM sale_item_lots sil
       WHERE sil.sale_item_id = $1 AND sil.quantity > sil.returned_quantity
       ORDER BY sil.sale_item_lot_id DESC
       FOR UPDATE`,
      [itemId],
    );
    let remaining = quantity;
    for (const allocation of allocations.rows) {
      if (remaining <= 0) break;
      const availableAllocation =
        Number(allocation.quantity) - Number(allocation.returned_quantity);
      const returnedFromLot = Math.min(remaining, availableAllocation);
      await client.query(
        "UPDATE sale_item_lots SET returned_quantity = returned_quantity + $1 WHERE sale_item_lot_id = $2",
        [returnedFromLot, allocation.sale_item_lot_id],
      );
      if (condition !== "discard") {
        await client.query(
          `INSERT INTO inventory_lots
           (product_id, quantity_received, quantity_remaining, unit_cost,
            stock_condition, sell_price)
           VALUES ($1, $2, $2, $3, $4, $5)`,
          [
            item.product_id,
            returnedFromLot,
            allocation.unit_cost,
            condition,
            condition === "damaged" ? damagedSellPrice : null,
          ],
        );
      }
      remaining -= returnedFromLot;
    }
    if (remaining > 0) {
      throw new Error(`ไม่พบล็อตต้นทุนสำหรับคืน ${item.product_name}`);
    }
    await client.query(
      "UPDATE sale_items SET returned_quantity = returned_quantity + $1 WHERE item_id = $2",
      [quantity, itemId],
    );
    if (condition === "normal") {
      await client.query(
        "UPDATE products SET current_stock = current_stock + $1 WHERE product_id = $2",
        [quantity, item.product_id],
      );
    }
    if (condition !== "discard") {
      await client.query(
        `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_no, note, user_id)
         VALUES ($1, 'IN', $2, $3, $4, $5)`,
        [
          item.product_id,
          quantity,
          `RETURN-SALE-${saleId}`,
          condition === "normal"
            ? `คืนสภาพปกติจากบิล #${saleId}: ${reason}`
            : `คืนเข้าคลังสินค้าตำหนิจากบิล #${saleId}: ${reason}`,
          userId,
        ],
      );
    }
    returnQuantity += quantity;
    returnAmount += Number(item.unit_price) * quantity;
    dispositionSummary.push({
      itemId,
      productName: item.product_name,
      quantity,
      condition,
      ...(condition === "damaged" ? { sellPrice: damagedSellPrice } : {}),
    });
  }
  const totalQuantity = saleItems.rows.reduce(
    (sum, item) =>
      sum +
      Number(item.quantity) -
      Number(item.returned_quantity) -
      (requested.get(item.item_id) || 0),
    0,
  );
  const nextStatus = totalQuantity === 0 ? "returned" : "partially_returned";
  await client.query(
    "UPDATE sales SET returned_amount = returned_amount + $1, status = $2 WHERE sale_id = $3",
    [returnAmount.toFixed(2), nextStatus, saleId],
  );
  return {
    returnQuantity,
    returnAmount,
    status: nextStatus,
    dispositions: dispositionSummary,
  };
}

app.post(
  "/api/purchase-orders",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const items = Array.isArray(req.body.items)
      ? req.body.items.map((item) => ({
          productId: Number(item?.product_id),
          quantity: Number(item?.quantity),
          unitCost: Number(item?.unit_cost),
        }))
      : [
          {
            productId: Number(req.body.product_id),
            quantity: Number(req.body.quantity),
            unitCost: Number(req.body.unit_cost),
          },
        ];
    const shippingCost = Number(req.body.shipping_cost ?? 0);
    const supplierId = Number(req.body.supplier_id);
    const supplierName = String(req.body.supplier_name || "").trim();
    const supplierContact = String(req.body.supplier_contact || "").trim();
    const documentNo = String(req.body.document_no || "").trim();
    const notes = String(req.body.notes || "").trim();
    if (
      !items.length ||
      items.some(
        (item) =>
          !Number.isInteger(item.productId) ||
          item.productId <= 0 ||
          !Number.isInteger(item.quantity) ||
          item.quantity <= 0 ||
          item.quantity > 2147483647 ||
          !Number.isFinite(item.unitCost) ||
          item.unitCost < 0 ||
          item.unitCost > 9999999999.99 ||
          Number(item.unitCost.toFixed(2)) !== item.unitCost,
      ) ||
      new Set(items.map((item) => item.productId)).size !== items.length
    ) {
      return res.status(400).json({ message: "กรุณาเลือกสินค้า" });
    }
    if (
      !Number.isFinite(shippingCost) ||
      shippingCost < 0 ||
      shippingCost > 9999999999.99 ||
      Number(shippingCost.toFixed(2)) !== shippingCost ||
      documentNo.length > 80 ||
      supplierContact.length > 160
    ) {
      return res.status(400).json({
        message: "กรุณาตรวจสอบค่าขนส่งและเลขอ้างอิงเอกสาร",
      });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      let resolvedSupplierId = Number.isInteger(supplierId) && supplierId > 0
        ? supplierId
        : null;
      let resolvedSupplierName = supplierName;
      let resolvedSupplierContact = supplierContact;

      if (resolvedSupplierId) {
        const supplier = await client.query(
          `SELECT supplier_id, supplier_name, contact_name, phone
           FROM suppliers WHERE supplier_id = $1 FOR UPDATE`,
          [resolvedSupplierId],
        );
        if (!supplier.rows.length) {
          await client.query("ROLLBACK");
          return res.status(404).json({ message: "ไม่พบซัพพลายเออร์" });
        }
        resolvedSupplierName = supplier.rows[0].supplier_name;
        resolvedSupplierContact =
          supplier.rows[0].contact_name || supplier.rows[0].phone || "";
      } else if (supplierName) {
        const supplier = await client.query(
          `SELECT supplier_id, supplier_name, contact_name, phone
           FROM suppliers
           WHERE LOWER(TRIM(supplier_name)) = LOWER(TRIM($1))
           ORDER BY supplier_id LIMIT 1 FOR UPDATE`,
          [supplierName],
        );
        if (supplier.rows.length) {
          resolvedSupplierId = supplier.rows[0].supplier_id;
          resolvedSupplierName = supplier.rows[0].supplier_name;
          resolvedSupplierContact =
            supplier.rows[0].contact_name || supplier.rows[0].phone || supplierContact;
        } else {
          const supplierInsert = await client.query(
            `INSERT INTO suppliers (supplier_name, contact_name)
             VALUES ($1, NULLIF($2, '')) RETURNING supplier_id`,
            [supplierName, supplierContact],
          );
          resolvedSupplierId = supplierInsert.rows[0].supplier_id;
        }
      } else {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "กรุณาเลือกซัพพลายเออร์" });
      }

      const productsResult = await client.query(
        `SELECT product_id, product_name, sku, is_deleted
         FROM products WHERE product_id = ANY($1::int[]) FOR UPDATE`,
        [items.map((item) => item.productId)],
      );
      const productsById = new Map(
        productsResult.rows.map((product) => [product.product_id, product]),
      );
      if (
        productsResult.rows.length !== items.length ||
        productsResult.rows.some((product) => product.is_deleted)
      ) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบสินค้าบางรายการ" });
      }

      const supplierPrices = await client.query(
        `SELECT product_id, min_order_quantity
         FROM supplier_product_prices
         WHERE supplier_id = $1 AND product_id = ANY($2::int[])`,
        [resolvedSupplierId, items.map((item) => item.productId)],
      );
      const minimumByProduct = new Map(
        supplierPrices.rows.map((price) => [
          price.product_id,
          Number(price.min_order_quantity),
        ]),
      );
      const belowMinimum = items.find(
        (item) => item.quantity < (minimumByProduct.get(item.productId) || 1),
      );
      if (belowMinimum) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          message: `จำนวนสินค้าต่ำกว่าขั้นต่ำ (${minimumByProduct.get(belowMinimum.productId)} ชิ้น)`,
        });
      }

      const order = await client.query(
        `INSERT INTO purchase_orders
         (supplier_id, created_by, status, supplier_name, supplier_contact, document_no, notes, shipping_cost)
         VALUES ($1, $2, 'pending', $3, $4, $5, $6, $7)
         RETURNING po_id, status, order_date, supplier_name, document_no, shipping_cost`,
        [
          resolvedSupplierId,
          req.session.user.id,
          resolvedSupplierName,
          resolvedSupplierContact || null,
          documentNo || null,
          notes || null,
          shippingCost,
        ],
      );
      for (const item of items) {
        await client.query(
          `INSERT INTO purchase_order_items
           (po_id, product_id, quantity, unit_cost)
           VALUES ($1, $2, $3, $4)`,
          [order.rows[0].po_id, item.productId, item.quantity, item.unitCost],
        );
        await client.query(
          `INSERT INTO supplier_product_prices (supplier_id, product_id, unit_cost, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (supplier_id, product_id)
           DO UPDATE SET unit_cost = EXCLUDED.unit_cost, updated_at = NOW()`,
          [resolvedSupplierId, item.productId, item.unitCost],
        );
      }
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "purchase.created",
        entityType: "purchase_order",
        entityId: order.rows[0].po_id,
        details: {
          supplierName: resolvedSupplierName,
          documentNo,
          items: items.map((item) => ({
            productName: productsById.get(item.productId).product_name,
            quantity: item.quantity,
            unitCost: item.unitCost,
          })),
          shippingCost,
        },
      });
      await client.query("COMMIT");
      res
        .status(201)
        .json({
          message: `สร้างใบสั่งซื้อ #${order.rows[0].po_id} จำนวน ${items.length} รายการสำเร็จ`,
          order: order.rows[0],
        });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Create purchase order failed:", err.message);
      res.status(500).json({ message: "ไม่สามารถสร้างรายการสั่งซื้อได้" });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/products/:id/order",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const { id } = req.params;
    const quantity = Number(req.body.quantity);
    const shippingCost = Number(req.body.shipping_cost ?? 0);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return res
        .status(400)
        .json({ message: "จำนวนที่สั่งต้องเป็นจำนวนเต็มที่มากกว่า 0" });
    }
    if (!Number.isFinite(shippingCost) || shippingCost < 0) {
      return res.status(400).json({ message: "ค่าขนส่งต้องไม่ติดลบ" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const product = await client.query(
        "SELECT product_id, product_name, cost_price, is_deleted FROM products WHERE product_id = $1",
        [id],
      );
      if (product.rows.length === 0 || product.rows[0].is_deleted) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      const order = await client.query(
        "INSERT INTO purchase_orders (created_by, status, shipping_cost) VALUES ($1, 'pending', $2) RETURNING po_id, status, order_date, shipping_cost",
        [req.session.user.id, shippingCost],
      );
      await client.query(
        "INSERT INTO purchase_order_items (po_id, product_id, quantity, unit_cost) VALUES ($1, $2, $3, $4)",
        [order.rows[0].po_id, id, quantity, product.rows[0].cost_price || 0],
      );
      await client.query("COMMIT");
      res.json({
        message: `สร้างคำสั่งซื้อ ${quantity} ชิ้นสำเร็จ รอรับสินค้าเข้าคลัง`,
        order: order.rows[0],
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

app.get(
  "/api/products/:id/supplier-offers",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ message: "รหัสสินค้าไม่ถูกต้อง" });
    }
    try {
      const product = await pool.query(
        "SELECT product_id FROM products WHERE product_id = $1 AND is_deleted = false",
        [productId],
      );
      if (!product.rows.length) {
        return res.status(404).json({ message: "ไม่พบสินค้า" });
      }
      const offers = await pool.query(
        `WITH latest_purchase AS (
          SELECT DISTINCT ON (po.supplier_id, poi.product_id)
            po.supplier_id, poi.product_id, poi.unit_cost, po.order_date
          FROM purchase_orders po
          JOIN purchase_order_items poi ON poi.po_id = po.po_id
          WHERE po.supplier_id IS NOT NULL
            AND po.status <> 'cancelled'
            AND poi.product_id = $1
          ORDER BY po.supplier_id, poi.product_id, po.order_date DESC, po.po_id DESC
        )
        SELECT s.supplier_id, s.supplier_name, s.contact_name, s.phone,
          spp.supplier_sku,
          COALESCE(spp.unit_cost, latest.unit_cost) AS unit_cost,
          COALESCE(spp.min_order_quantity, 1) AS min_order_quantity,
          spp.lead_time_days,
          CASE
            WHEN spp.unit_cost IS NOT NULL THEN 'catalog'
            WHEN latest.unit_cost IS NOT NULL THEN 'history'
            ELSE 'unset'
          END AS price_source,
          COALESCE(spp.updated_at, latest.order_date) AS price_updated_at
        FROM suppliers s
        LEFT JOIN supplier_product_prices spp
          ON spp.supplier_id = s.supplier_id AND spp.product_id = $1
        LEFT JOIN latest_purchase latest
          ON latest.supplier_id = s.supplier_id
         AND latest.product_id = $1
        ORDER BY
          (COALESCE(spp.unit_cost, latest.unit_cost) IS NULL),
          COALESCE(spp.unit_cost, latest.unit_cost),
          s.supplier_name`,
        [productId],
      );
      res.json(offers.rows);
    } catch (err) {
      console.error("Load product supplier offers failed:", err.message);
      res.status(500).json({ message: "โหลดราคาจากซัพพลายเออร์ไม่สำเร็จ" });
    }
  },
);

app.get(
  "/api/purchase-orders",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const status = String(req.query.status || "pending").toLowerCase();
    if (
      !["pending", "partially_received", "received", "all"].includes(status)
    ) {
      return res.status(400).json({ message: "สถานะคำสั่งซื้อไม่ถูกต้อง" });
    }
    try {
      let whereClause = "";
      let params = [];
      if (status === "pending") {
        whereClause = "WHERE po.status IN ('pending', 'partially_received')";
      } else if (status !== "all") {
        whereClause = "WHERE po.status = $1";
        params = [status];
      }
      const result = await pool.query(
        `SELECT po.po_id, po.supplier_id, po.status, po.order_date, po.received_at, po.supplier_name,
            po.supplier_contact, po.document_no, po.notes,
            po.shipping_cost,
            p.product_id, p.product_name, p.cost_price, p.sku,
            poi.po_item_id,
            poi.quantity AS quantity_ordered,
            COALESCE(poi.quantity_received, 0) AS quantity_received,
            GREATEST(0, poi.quantity - COALESCE(poi.quantity_received, 0)) AS quantity_remaining,
            COALESCE(po.shipping_cost / NULLIF((SELECT SUM(poi_total.quantity) FROM purchase_order_items poi_total WHERE poi_total.po_id = po.po_id), 0), 0) AS shipping_per_unit,
            poi.unit_cost, u.username AS created_by_name, u2.username AS received_by_name
       FROM purchase_orders po
       JOIN purchase_order_items poi ON poi.po_id = po.po_id
       JOIN products p ON p.product_id = poi.product_id
       LEFT JOIN users u ON u.user_id = po.created_by
       LEFT JOIN users u2 ON u2.user_id = po.received_by
       ${whereClause}
       ORDER BY po.order_date DESC, po.po_id DESC`,
        params,
      );
      const rows = result.rows.map((r) => ({
        ...r,
        quantity: Number(r.quantity_ordered),
        quantity_ordered: Number(r.quantity_ordered),
        quantity_received: Number(r.quantity_received),
        quantity_remaining: Number(r.quantity_remaining),
      }));
      res.json(rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get("/api/suppliers", requireLogin, requirePurchasing, async (req, res) => {
  try {
    const result = await pool.query(`
        SELECT s.supplier_id, s.supplier_name, s.contact_name, s.phone, s.email,
          s.address, COUNT(DISTINCT po.po_id)::int AS order_count,
          COUNT(DISTINCT spp.product_id)::int AS product_count,
          MAX(po.order_date) AS last_order_date
        FROM suppliers s
        LEFT JOIN purchase_orders po ON po.supplier_id = s.supplier_id
        LEFT JOIN supplier_product_prices spp ON spp.supplier_id = s.supplier_id
        GROUP BY s.supplier_id
        ORDER BY s.supplier_name
      `);
    res.json(
      result.rows.map((row) => ({
        ...row,
        supplier_contact: row.contact_name || row.phone || "",
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.post("/api/suppliers", requireLogin, requirePurchasing, async (req, res) => {
  const supplierName = String(req.body?.supplier_name || "").trim();
  const contactName = String(req.body?.contact_name || "").trim();
  const phone = String(req.body?.phone || "").trim();
  const email = String(req.body?.email || "").trim();
  const address = String(req.body?.address || "").trim();
  if (
    !supplierName ||
    supplierName.length > 150 ||
    contactName.length > 100 ||
    phone.length > 20 ||
    email.length > 100
  ) {
    return res.status(400).json({ message: "กรุณาระบุชื่อซัพพลายเออร์ไม่เกิน 150 ตัวอักษร" });
  }
  const client = await pool.connect();
  try {
  await client.query("BEGIN");
  const duplicate = await client.query(
    "SELECT 1 FROM suppliers WHERE LOWER(TRIM(supplier_name)) = LOWER(TRIM($1)) LIMIT 1",
    [supplierName],
  );
  if (duplicate.rows.length) {
    await client.query("ROLLBACK");
    return res.status(409).json({ message: "มีซัพพลายเออร์ชื่อนี้อยู่แล้ว" });
  }
  const result = await client.query(
    `INSERT INTO suppliers (supplier_name, contact_name, phone, email, address)
     VALUES ($1, NULLIF($2, ''), NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''))
     RETURNING supplier_id, supplier_name, contact_name, phone, email, address`,
    [supplierName, contactName, phone, email, address],
  );
  await writeAuditLog(client, {
    userId: req.session.user.id,
    action: "supplier.created",
    entityType: "supplier",
    entityId: result.rows[0].supplier_id,
    details: { supplierName },
  });
  await client.query("COMMIT");
  res.status(201).json({ supplier: result.rows[0], message: "เพิ่มซัพพลายเออร์แล้ว" });
  } catch (err) {
  await client.query("ROLLBACK");
  console.error("Create supplier failed:", err.message);
  res.status(500).json({ message: "ไม่สามารถเพิ่มซัพพลายเออร์ได้" });
  } finally {
  client.release();
  }
});

app.get(
  "/api/suppliers/:id/products",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const supplierId = Number(req.params.id);
    if (!Number.isInteger(supplierId) || supplierId <= 0) {
      return res.status(400).json({ message: "รหัสซัพพลายเออร์ไม่ถูกต้อง" });
    }
    try {
      const supplier = await pool.query(
        "SELECT 1 FROM suppliers WHERE supplier_id = $1",
        [supplierId],
      );
      if (!supplier.rows.length) {
        return res.status(404).json({ message: "ไม่พบซัพพลายเออร์" });
      }
      const result = await pool.query(
        `SELECT p.product_id, p.sku, p.product_name, p.current_stock,
          spp.supplier_sku, spp.unit_cost, spp.min_order_quantity,
          spp.lead_time_days, spp.updated_at
         FROM products p
         LEFT JOIN supplier_product_prices spp
           ON spp.product_id = p.product_id AND spp.supplier_id = $1
         WHERE p.is_deleted = false
         ORDER BY p.product_name`,
        [supplierId],
      );
      res.json(result.rows);
    } catch (err) {
      console.error("Load supplier product prices failed:", err.message);
      res.status(500).json({ message: "โหลดราคาสินค้าของซัพพลายเออร์ไม่สำเร็จ" });
    }
  },
);

app.put(
  "/api/suppliers/:id/products/:productId",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const supplierId = Number(req.params.id);
    const productId = Number(req.params.productId);
    const unitCost = Number(req.body?.unit_cost);
    const minimum = Number(req.body?.min_order_quantity ?? 1);
    const leadTime =
      req.body?.lead_time_days === "" || req.body?.lead_time_days == null
        ? null
        : Number(req.body.lead_time_days);
    const supplierSku = String(req.body?.supplier_sku || "").trim();
    if (
      !Number.isInteger(supplierId) ||
      supplierId <= 0 ||
      !Number.isInteger(productId) ||
      productId <= 0 ||
      !Number.isFinite(unitCost) ||
      unitCost < 0 ||
      unitCost > 9999999999.99 ||
      Number(unitCost.toFixed(2)) !== unitCost ||
      !Number.isInteger(minimum) ||
      minimum < 1 ||
      minimum > 2147483647 ||
      supplierSku.length > 80 ||
      (leadTime !== null &&
        (!Number.isInteger(leadTime) ||
          leadTime < 0 ||
          leadTime > 2147483647))
    ) {
      return res.status(400).json({ message: "กรุณาตรวจสอบราคา จำนวนสั่งขั้นต่ำ และระยะเวลาจัดส่ง" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `INSERT INTO supplier_product_prices
         (supplier_id, product_id, supplier_sku, unit_cost, min_order_quantity, lead_time_days, updated_at)
         SELECT $1, p.product_id, NULLIF($3, ''), $4, $5, $6, NOW()
         FROM products p
         WHERE p.product_id = $2 AND p.is_deleted = false
           AND EXISTS (SELECT 1 FROM suppliers s WHERE s.supplier_id = $1)
         ON CONFLICT (supplier_id, product_id)
         DO UPDATE SET supplier_sku = EXCLUDED.supplier_sku,
           unit_cost = EXCLUDED.unit_cost,
           min_order_quantity = EXCLUDED.min_order_quantity,
           lead_time_days = EXCLUDED.lead_time_days,
           updated_at = NOW()
         RETURNING *`,
        [supplierId, productId, supplierSku, unitCost, minimum, leadTime],
      );
      if (!result.rows.length) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบซัพพลายเออร์หรือสินค้า" });
      }
      const names = await client.query(
        `SELECT s.supplier_name, p.product_name
         FROM suppliers s CROSS JOIN products p
         WHERE s.supplier_id = $1 AND p.product_id = $2`,
        [supplierId, productId],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "supplier.product_price_updated",
        entityType: "supplier",
        entityId: supplierId,
        details: {
          supplierName: names.rows[0].supplier_name,
          productName: names.rows[0].product_name,
          unitCost,
          minOrderQuantity: minimum,
          leadTimeDays: leadTime,
        },
      });
      await client.query("COMMIT");
      res.json({ price: result.rows[0], message: "บันทึกราคาซัพพลายเออร์แล้ว" });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Save supplier product price failed:", err.message);
      res.status(500).json({ message: "บันทึกราคาซัพพลายเออร์ไม่สำเร็จ" });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/purchase-orders/:id/receive",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const requestedItems = Array.isArray(req.body?.receive_items)
      ? req.body.receive_items
      : null;
    const bodyQty = req.body?.receive_quantity;
    const receiveQtyReq =
      bodyQty !== undefined && bodyQty !== "" && bodyQty !== null
        ? Number(bodyQty)
        : null;
    const closeRemaining = Boolean(req.body?.close_remaining);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const order = await client.query(
        `SELECT po.po_id, po.status, po.supplier_name, po.document_no,
          poi.po_item_id, poi.product_id,
          poi.quantity AS quantity_ordered, COALESCE(poi.quantity_received, 0) AS quantity_received,
          poi.unit_cost,
          COALESCE(po.shipping_cost / NULLIF((SELECT SUM(poi_total.quantity) FROM purchase_order_items poi_total WHERE poi_total.po_id = po.po_id), 0), 0) AS shipping_per_unit,
          p.product_name, p.is_deleted
       FROM purchase_orders po
       JOIN purchase_order_items poi ON poi.po_id = po.po_id
       JOIN products p ON p.product_id = poi.product_id
       WHERE po.po_id = $1 AND po.status IN ('pending', 'partially_received') FOR UPDATE`,
        [req.params.id],
      );
      if (order.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบคำสั่งซื้อที่รอรับเข้า" });
      }
      if (order.rows.some((item) => item.is_deleted)) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          message: "ไม่สามารถรับสินค้าที่ถูกลบออกจากแคตตาล็อกแล้ว",
        });
      }
      if (receiveQtyReq !== null && order.rows.length !== 1 && !requestedItems) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          message: "ใบสั่งซื้อนี้มีหลายรายการ กรุณาระบุจำนวนรับแยกตามสินค้า",
        });
      }

      const receiveByItem = new Map();
      if (requestedItems) {
        for (const item of requestedItems) {
          const itemId = Number(item.po_item_id);
          const quantity = Number(item.receive_quantity);
          if (
            !Number.isInteger(itemId) ||
            !Number.isInteger(quantity) ||
            quantity < 0 ||
            receiveByItem.has(itemId)
          ) {
            await client.query("ROLLBACK");
            return res.status(400).json({
              message: "จำนวนรับเข้าแยกตามรายการไม่ถูกต้อง",
            });
          }
          receiveByItem.set(itemId, quantity);
        }
        if (
          [...receiveByItem.keys()].some(
            (itemId) => !order.rows.some((item) => item.po_item_id === itemId),
          )
        ) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: "พบรายการสินค้าที่ไม่ได้อยู่ในใบสั่งซื้อนี้",
          });
        }
      }
      if (
        requestedItems &&
        !closeRemaining &&
        [...receiveByItem.values()].every((quantity) => quantity === 0)
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          message: "กรุณาระบุจำนวนรับอย่างน้อยหนึ่งรายการ",
        });
      }

      let fullyCompleted = true;
      let totalReceivedThisSession = 0;
      const receivedItems = [];

      for (const item of order.rows) {
        const remaining =
          Number(item.quantity_ordered) - Number(item.quantity_received);
        if (remaining <= 0) continue;

        const receiveQuantity = requestedItems
          ? (receiveByItem.get(item.po_item_id) ?? 0)
          : receiveQtyReq !== null
            ? receiveQtyReq
            : remaining;
        if (!Number.isInteger(receiveQuantity) || receiveQuantity < 0) {
          await client.query("ROLLBACK");
          return res
            .status(400)
            .json({ message: "จำนวนที่รับเข้าต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป" });
        }
        if (receiveQuantity === 0) {
          fullyCompleted = false;
          continue;
        }
        if (receiveQuantity > remaining) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: `จำนวนที่รับเข้า (${receiveQuantity} ชิ้น) เกินจำนวนที่ค้างส่งอยู่ (${remaining} ชิ้น)`,
          });
        }

        const newReceivedTotal =
          Number(item.quantity_received) + receiveQuantity;
        totalReceivedThisSession += receiveQuantity;
        const landedUnitCost =
          Number(item.unit_cost) + Number(item.shipping_per_unit || 0);
        receivedItems.push({
          productName: item.product_name,
          quantity: receiveQuantity,
          unitCost: landedUnitCost,
        });

        await client.query(
          "UPDATE purchase_order_items SET quantity_received = $1 WHERE po_item_id = $2",
          [newReceivedTotal, item.po_item_id],
        );

        await reconcileProductStock(
          client,
          item.product_id,
          req.session.user.id,
        );
        await client.query(
          "UPDATE products SET current_stock = current_stock + $1, cost_price = $2 WHERE product_id = $3",
          [receiveQuantity, landedUnitCost, item.product_id],
        );
        await client.query(
          `INSERT INTO inventory_lots
           (product_id, purchase_order_id, quantity_received, quantity_remaining, unit_cost)
           VALUES ($1, $2, $3, $3, $4)`,
          [item.product_id, req.params.id, receiveQuantity, landedUnitCost],
        );

        const isPartial =
          newReceivedTotal < Number(item.quantity_ordered) && !closeRemaining;
        if (isPartial) {
          fullyCompleted = false;
        }

        const noteText = isPartial
          ? `รับสินค้าบางส่วน (${receiveQuantity} ชิ้น, สะสม ${newReceivedTotal}/${item.quantity_ordered}) จาก ${item.supplier_name || "ซัพพลายเออร์"}${item.document_no ? ` · เอกสาร ${item.document_no}` : ""}`
          : `รับสินค้าจาก ${item.supplier_name || "ซัพพลายเออร์"}${item.document_no ? ` · เอกสาร ${item.document_no}` : ""}`;

        await client.query(
          `INSERT INTO stock_movements (product_id, movement_type, quantity, reference_no, note, user_id)
         VALUES ($1, 'IN', $2, $3, $4, $5)`,
          [
            item.product_id,
            receiveQuantity,
            `PO-${req.params.id}`,
            noteText,
            req.session.user.id,
          ],
        );
      }

      const finalStatus =
        fullyCompleted || closeRemaining ? "received" : "partially_received";
      await client.query(
        "UPDATE purchase_orders SET status = $1, received_at = NOW(), received_by = $2 WHERE po_id = $3",
        [finalStatus, req.session.user.id, req.params.id],
      );

      await writeAuditLog(client, {
        userId: req.session.user.id,
        action:
          finalStatus === "received"
            ? "purchase.received"
            : "purchase.partially_received",
        entityType: "purchase_order",
        entityId: req.params.id,
        details: {
          supplierName: order.rows[0].supplier_name,
          documentNo: order.rows[0].document_no,
          receivedThisSession: totalReceivedThisSession,
          receivedItems,
          finalStatus,
        },
      });

      await client.query("COMMIT");

      const returnMessage =
        finalStatus === "received"
          ? "รับสินค้าเข้าสต็อกสมบูรณ์เรียบร้อยแล้ว"
          : `รับสินค้าบางส่วนเข้าสต็อกสำเร็จ (${totalReceivedThisSession} ชิ้น)`;

      res.json({ message: returnMessage, status: finalStatus });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/purchase-orders/:id/cancel-remaining",
  requireLogin,
  requirePurchasing,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const order = await client.query(
        `SELECT po.po_id, po.status, po.supplier_name
         FROM purchase_orders po
         WHERE po.po_id = $1 AND po.status IN ('pending', 'partially_received') FOR UPDATE`,
        [req.params.id],
      );
      if (order.rows.length === 0) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ message: "ไม่พบคำสั่งซื้อที่อยู่ในสถานะค้างรับ" });
      }
      await client.query(
        "UPDATE purchase_orders SET status = 'received', notes = COALESCE(notes, '') || ' [ปิดยอดค้างส่งโดยผู้ใช้]' WHERE po_id = $1",
        [req.params.id],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "purchase.cancelled_remaining",
        entityType: "purchase_order",
        entityId: req.params.id,
        details: {
          supplierName: order.rows[0].supplier_name,
        },
      });
      await client.query("COMMIT");
      res.json({
        message: "ยกเลิกยอดสินค้าค้างส่งและปิดคำสั่งซื้อเรียบร้อยแล้ว",
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

// ==========================================
// --- Category APIs ---
// ==========================================

app.get("/api/categories", requireLogin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.category_id, c.category_name,
              COUNT(p.product_id) FILTER (WHERE p.is_active = true AND p.is_deleted = false)::int AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.category_id
       GROUP BY c.category_id, c.category_name
       ORDER BY c.category_name ASC`,
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.post("/api/categories", requireLogin, requireManager, async (req, res) => {
  const categoryName = String(req.body.category_name || "").trim();
  if (!categoryName) {
    return res.status(400).json({ message: "กรุณาระบุชื่อหมวดหมู่" });
  }
  try {
    const result = await pool.query(
      "INSERT INTO categories (category_name) VALUES ($1) RETURNING category_id, category_name",
      [categoryName],
    );
    await pool.query(
      "SELECT setval('categories_category_id_seq', GREATEST((SELECT MAX(category_id) FROM categories), (SELECT last_value FROM categories_category_id_seq)), true)",
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      if (err.constraint === "categories_category_name_key") {
        return res.status(409).json({ message: "หมวดหมู่นี้มีอยู่แล้ว" });
      }
      return res.status(409).json({ message: "รหัสหมวดหมู่ซ้ำ กรุณาลองใหม่" });
    }
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.put(
  "/api/categories/:id",
  requireLogin,
  requireManager,
  async (req, res) => {
    const categoryName = String(req.body.category_name || "").trim();
    if (!categoryName) {
      return res.status(400).json({ message: "กรุณาระบุชื่อหมวดหมู่" });
    }
    try {
      const result = await pool.query(
        "UPDATE categories SET category_name = $1 WHERE category_id = $2 RETURNING category_id, category_name",
        [categoryName, req.params.id],
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ message: "ไม่พบหมวดหมู่" });
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.delete(
  "/api/categories/:id",
  requireLogin,
  requireManager,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const category = await client.query(
        "SELECT category_id FROM categories WHERE category_id = $1 FOR UPDATE",
        [req.params.id],
      );
      if (category.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบหมวดหมู่" });
      }

      const activeProducts = await client.query(
        "SELECT 1 FROM products WHERE category_id = $1 AND is_active = true AND is_deleted = false LIMIT 1",
        [req.params.id],
      );
      if (activeProducts.rows.length > 0) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({ message: "ไม่สามารถลบหมวดหมู่ที่มีสินค้าเปิดใช้งานอยู่ได้" });
      }

      const detachedProducts = await client.query(
        "UPDATE products SET category_id = NULL WHERE category_id = $1 AND is_active = false",
        [req.params.id],
      );
      await client.query("DELETE FROM categories WHERE category_id = $1", [
        req.params.id,
      ]);
      await client.query("COMMIT");
      res.json({
        message:
          detachedProducts.rowCount > 0
            ? "ลบหมวดหมู่สำเร็จ และยกเลิกหมวดของสินค้าที่ซ่อนไว้แล้ว"
            : "ลบหมวดหมู่สำเร็จ",
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    } finally {
      client.release();
    }
  },
);

// ==========================================
// --- POS API ---
// ==========================================

// บันทึกการขายและตัดสต็อก
app.post("/api/checkout", requireLogin, requirePos, async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (items.length === 0) {
    return res
      .status(400)
      .json({ message: "กรุณาเลือกสินค้าอย่างน้อย 1 รายการ" });
  }

  const quantities = new Map();
  for (const item of items) {
    const productId = Number(item.product_id);
    const quantity = Number(item.quantity);
    const stockCondition = item.stock_condition || "normal";
    const sellPrice =
      stockCondition === "damaged" ? Number(item.sell_price) : null;
    if (
      !Number.isInteger(productId) ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !["normal", "damaged"].includes(stockCondition) ||
      (stockCondition === "damaged" &&
        (!Number.isFinite(sellPrice) ||
          sellPrice < 0 ||
          Number(sellPrice.toFixed(2)) !== sellPrice))
    ) {
      return res.status(400).json({ message: "รายการขายไม่ถูกต้อง" });
    }
    const key = `${productId}:${stockCondition}:${sellPrice ?? ""}`;
    const existing = quantities.get(key);
    quantities.set(key, {
      productId,
      quantity: (existing?.quantity || 0) + quantity,
      stockCondition,
      sellPrice,
    });
  }

  const client = await pool.connect();
  const saleReference = `SALE-${Date.now()}`;
  try {
    await client.query("BEGIN");
    const saleItems = [];
    let totalAmount = 0;
    for (const line of quantities.values()) {
      const { productId, quantity, stockCondition, sellPrice } = line;
      const result = await client.query(
        `SELECT product_id, current_stock, product_name, sell_price, is_active, is_deleted
         FROM products WHERE product_id = $1 FOR UPDATE`,
        [productId],
      );
      if (result.rows.length === 0) {
        throw new Error(`ไม่พบสินค้า ID ${productId}`);
      }
      if (stockCondition === "normal") {
        const reconciled = await reconcileProductStock(
          client,
          productId,
          req.session.user.id,
        );
        if (reconciled.found && reconciled.mismatch) {
          result.rows[0].current_stock = reconciled.lotStock;
        }
      }
      const product = result.rows[0];
      if (!product.is_active || product.is_deleted) {
        throw new Error(`สินค้า ${product.product_name} ถูกปิดการขาย`);
      }
      if (
        stockCondition === "normal" &&
        Number(product.current_stock) < quantity
      ) {
        throw new Error(
          `สินค้า ${product.product_name} มีสต็อกไม่พอ (เหลือ ${product.current_stock} ชิ้น)`,
        );
      }

      const lots = await client.query(
        `SELECT lot_id, quantity_remaining, unit_cost, sell_price
         FROM inventory_lots
         WHERE product_id = $1 AND stock_condition = $2
           AND ($2 = 'normal' OR sell_price = $3)
           AND quantity_remaining > 0
         ORDER BY received_at ASC, lot_id ASC
         FOR UPDATE`,
        [productId, stockCondition, sellPrice],
      );
      const availableStock = lots.rows.reduce(
        (sum, lot) => sum + Number(lot.quantity_remaining),
        0,
      );
      if (availableStock < quantity) {
        throw new Error(
          stockCondition === "damaged"
            ? `สินค้าตำหนิ ${product.product_name} ราคา ${sellPrice} บาท มีสต็อกไม่พอ`
            : `สินค้า ${product.product_name} มีสต็อกไม่พอ (เหลือ ${availableStock} ชิ้น)`,
        );
      }
      let remaining = quantity;
      let totalCost = 0;
      const allocations = [];
      for (const lot of lots.rows) {
        if (remaining <= 0) break;
        const allocated = Math.min(remaining, Number(lot.quantity_remaining));
        await client.query(
          "UPDATE inventory_lots SET quantity_remaining = quantity_remaining - $1 WHERE lot_id = $2",
          [allocated, lot.lot_id],
        );
        allocations.push({
          lotId: lot.lot_id,
          quantity: allocated,
          unitCost: Number(lot.unit_cost),
        });
        totalCost += allocated * Number(lot.unit_cost);
        remaining -= allocated;
      }
      if (remaining > 0) {
        throw new Error(
          `สินค้า ${product.product_name} ยังไม่มีล็อตต้นทุนเพียงพอสำหรับขาย`,
        );
      }
      if (stockCondition === "normal") {
        await client.query(
          "UPDATE products SET current_stock = current_stock - $1 WHERE product_id = $2",
          [quantity, productId],
        );
      }
      const unitPrice =
        stockCondition === "damaged" ? sellPrice : Number(product.sell_price);
      const costPrice = totalCost / quantity;
      const subtotal = unitPrice * quantity;
      totalAmount += subtotal;
      saleItems.push({
        productId,
        quantity,
        stockCondition,
        unitPrice,
        costPrice,
        subtotal,
        allocations,
      });
      await client.query(
        `INSERT INTO stock_movements
         (product_id, movement_type, quantity, reference_no, note, user_id)
         VALUES ($1, 'OUT', $2, $3, $4, $5)`,
        [
          productId,
          quantity,
          saleReference,
          stockCondition === "damaged"
            ? "ขายสินค้าตำหนิราคาพิเศษ"
            : "ขายสินค้า",
          req.session.user.id,
        ],
      );
    }
    const sale = await client.query(
      "INSERT INTO sales (total_amount, user_id) VALUES ($1, $2) RETURNING sale_id, total_amount, created_at",
      [totalAmount.toFixed(2), req.session.user.id],
    );
    for (const item of saleItems) {
      const saleItem = await client.query(
        `INSERT INTO sale_items
         (sale_id, product_id, quantity, unit_price, cost_price, subtotal, stock_condition)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING item_id`,
        [
          sale.rows[0].sale_id,
          item.productId,
          item.quantity,
          item.unitPrice,
          item.costPrice,
          item.subtotal,
          item.stockCondition,
        ],
      );
      for (const allocation of item.allocations) {
        await client.query(
          `INSERT INTO sale_item_lots (sale_item_id, lot_id, quantity, unit_cost)
           VALUES ($1, $2, $3, $4)`,
          [
            saleItem.rows[0].item_id,
            allocation.lotId,
            allocation.quantity,
            allocation.unitCost,
          ],
        );
      }
    }
    await writeAuditLog(client, {
      userId: req.session.user.id,
      action: "checkout.completed",
      entityType: "sale",
      entityId: sale.rows[0].sale_id,
      details: {
        totalAmount: Number(totalAmount.toFixed(2)),
        itemCount: saleItems.length,
        totalQuantity: saleItems.reduce((sum, item) => sum + item.quantity, 0),
      },
    });
    await client.query("COMMIT");
    res.json({
      message: "บันทึกการขายและตัดสต็อกในฐานข้อมูลสำเร็จ",
      sale: sale.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.post(
  "/api/sales/:id/return-items",
  requireLogin,
  requireManager,
  async (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const reason = String(req.body.reason || "")
      .trim()
      .slice(0, 200);
    if (!items.length || !reason) {
      return res
        .status(400)
        .json({ message: "กรุณาเลือกรายการคืนและระบุเหตุผล" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await executeSaleReturn(
        client,
        req.params.id,
        items,
        reason,
        req.session.user.id,
        Array.isArray(req.body.dispositions) ? req.body.dispositions : [],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "sale.items_returned",
        entityType: "sale",
        entityId: req.params.id,
        details: { ...result, reason },
      });
      await client.query("COMMIT");
      res.json({
        message: "บันทึกผลตรวจสภาพและจัดการสินค้าคืนเรียบร้อยแล้ว",
        status: result.status,
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.get(
  "/api/sale-return-requests",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT r.request_id, r.sale_id, r.reason, r.status,
                r.created_at, r.decision_details, u.username AS requested_by,
                COALESCE(
                  (
                    SELECT jsonb_agg(
                      jsonb_build_object(
                        'item_id', (requested.item->>'item_id')::bigint,
                        'product_name', p.product_name,
                        'sku', p.sku,
                        'quantity', (requested.item->>'quantity')::integer,
                        'unit_price', si.unit_price,
                        'stock_condition', si.stock_condition
                      )
                      ORDER BY (requested.item->>'item_id')::bigint
                    )
                    FROM jsonb_array_elements(r.items) AS requested(item)
                    LEFT JOIN sale_items si
                      ON si.item_id = (requested.item->>'item_id')::bigint
                    LEFT JOIN products p ON p.product_id = si.product_id
                  ),
                  '[]'::jsonb
                ) AS items
         FROM sale_return_requests r
         JOIN users u ON u.user_id = r.requested_by
         WHERE r.status = 'pending'
         ORDER BY r.created_at ASC, r.request_id ASC`,
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดคำขอคืนสินค้าไม่สำเร็จ" });
    }
  },
);

app.get(
  "/api/my-return-notifications",
  requireLogin,
  requirePos,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT request_id, sale_id, status, reason, decision_note,
                decision_details, decided_at,
                COALESCE(
                  (
                    SELECT jsonb_agg(
                      jsonb_build_object(
                        'item_id', (requested.item->>'item_id')::bigint,
                        'product_name', p.product_name,
                        'sku', p.sku,
                        'quantity', (requested.item->>'quantity')::integer
                      )
                      ORDER BY (requested.item->>'item_id')::bigint
                    )
                    FROM jsonb_array_elements(r.items) AS requested(item)
                    LEFT JOIN sale_items si
                      ON si.item_id = (requested.item->>'item_id')::bigint
                    LEFT JOIN products p ON p.product_id = si.product_id
                  ),
                  '[]'::jsonb
                ) AS items
         FROM sale_return_requests r
         WHERE requested_by = $1
           AND status IN ('approved', 'rejected')
           AND requester_seen_at IS NULL
         ORDER BY decided_at ASC, request_id ASC`,
        [req.session.user.id],
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ message: "โหลดผลคำขอคืนสินค้าไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/my-return-notifications/:id/read",
  requireLogin,
  requirePos,
  async (req, res) => {
    try {
      const result = await pool.query(
        `UPDATE sale_return_requests
         SET requester_seen_at = NOW()
         WHERE request_id = $1
           AND requested_by = $2
           AND status IN ('approved', 'rejected')
           AND requester_seen_at IS NULL
         RETURNING request_id`,
        [req.params.id, req.session.user.id],
      );
      if (!result.rows.length) {
        return res.status(404).json({ message: "ไม่พบการแจ้งเตือนนี้" });
      }
      res.json({ message: "อ่านการแจ้งเตือนแล้ว" });
    } catch (err) {
      res.status(500).json({ message: "บันทึกสถานะการแจ้งเตือนไม่สำเร็จ" });
    }
  },
);

app.post(
  "/api/sales/:id/return-requests",
  requireLogin,
  requirePos,
  async (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const reason = String(req.body.reason || "")
      .trim()
      .slice(0, 200);
    if (!items.length || !reason) {
      return res
        .status(400)
        .json({ message: "กรุณาเลือกรายการคืนและระบุเหตุผล" });
    }
    try {
      const sale = await pool.query(
        "SELECT status FROM sales WHERE sale_id = $1",
        [req.params.id],
      );
      if (!sale.rows.length) {
        return res.status(404).json({ message: "ไม่พบบิลขาย" });
      }
      if (!["completed", "partially_returned"].includes(sale.rows[0].status)) {
        return res
          .status(409)
          .json({ message: "บิลนี้ไม่สามารถขอคืนสินค้าได้" });
      }
      const pending = await pool.query(
        "SELECT 1 FROM sale_return_requests WHERE sale_id = $1 AND status = 'pending' LIMIT 1",
        [req.params.id],
      );
      if (pending.rows.length) {
        return res
          .status(409)
          .json({ message: "บิลนี้มีคำขอคืนสินค้าที่รออนุมัติอยู่แล้ว" });
      }
      const result = await pool.query(
        `INSERT INTO sale_return_requests (sale_id, requested_by, items, reason)
         VALUES ($1, $2, $3::jsonb, $4) RETURNING request_id`,
        [req.params.id, req.session.user.id, JSON.stringify(items), reason],
      );
      await writeAuditLog(pool, {
        userId: req.session.user.id,
        action: "sale.return_requested",
        entityType: "sale",
        entityId: req.params.id,
        details: { requestId: result.rows[0].request_id, reason, items },
      });
      res
        .status(201)
        .json({
          message: "ส่งคำขอคืนสินค้าแล้ว รอผู้มีสิทธิ์อนุมัติ",
          request_id: result.rows[0].request_id,
        });
    } catch (err) {
      res.status(400).json({ message: err.message });
    }
  },
);

app.post(
  "/api/sale-return-requests/:id/approve",
  requireLogin,
  requireManager,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const request = await client.query(
        `SELECT request_id, sale_id, requested_by, items, reason
         FROM sale_return_requests WHERE request_id = $1 AND status = 'pending' FOR UPDATE`,
        [req.params.id],
      );
      if (!request.rows.length) throw new Error("ไม่พบคำขอที่รออนุมัติ");
      if (
        Number(request.rows[0].requested_by) === Number(req.session.user.id)
      ) {
        throw new Error("ผู้ส่งคำขอไม่สามารถอนุมัติคำขอของตัวเองได้");
      }
      const result = await executeSaleReturn(
        client,
        request.rows[0].sale_id,
        request.rows[0].items,
        request.rows[0].reason,
        req.session.user.id,
        Array.isArray(req.body?.dispositions) ? req.body.dispositions : [],
      );
      await client.query(
        `UPDATE sale_return_requests
         SET status = 'approved', decided_by = $1, decided_at = NOW(),
             decision_details = $2::jsonb
         WHERE request_id = $3`,
        [
          req.session.user.id,
          JSON.stringify({ dispositions: result.dispositions }),
          req.params.id,
        ],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "sale.return_approved",
        entityType: "sale_return_request",
        entityId: req.params.id,
        details: result,
      });
      await client.query("COMMIT");
      res.json({ message: "อนุมัติและบันทึกผลตรวจสภาพสินค้าคืนแล้ว" });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(400).json({ message: err.message });
    } finally {
      client.release();
    }
  },
);

app.post(
  "/api/sale-return-requests/:id/reject",
  requireLogin,
  requireManager,
  async (req, res) => {
    const note = String(req.body.note || "")
      .trim()
      .slice(0, 200);
    if (!note)
      return res.status(400).json({ message: "กรุณาระบุเหตุผลที่ไม่อนุมัติ" });
    const result = await pool.query(
      `UPDATE sale_return_requests
       SET status = 'rejected', decided_by = $1, decision_note = $2, decided_at = NOW()
       WHERE request_id = $3 AND status = 'pending' RETURNING request_id`,
      [req.session.user.id, note, req.params.id],
    );
    if (!result.rows.length)
      return res.status(404).json({ message: "ไม่พบคำขอที่รออนุมัติ" });
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "sale.return_rejected",
      entityType: "sale_return_request",
      entityId: req.params.id,
      details: { note },
    });
    res.json({ message: "ไม่อนุมัติคำขอคืนสินค้าแล้ว" });
  },
);

app.post(
  "/api/sales/:id/cancel",
  requireLogin,
  requireManager,
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const sale = await client.query(
        `SELECT sale_id, total_amount, status
         FROM sales
         WHERE sale_id = $1
         FOR UPDATE`,
        [req.params.id],
      );
      if (sale.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "ไม่พบบิลขาย" });
      }
      if (sale.rows[0].status !== "completed") {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "บิลนี้ถูกยกเลิกไปแล้ว" });
      }

      const items = await client.query(
        "SELECT item_id, product_id, quantity, stock_condition, unit_price FROM sale_items WHERE sale_id = $1",
        [req.params.id],
      );
      for (const item of items.rows) {
        if (item.stock_condition === "normal") {
          await reconcileProductStock(
            client,
            item.product_id,
            req.session.user.id,
          );
          await client.query(
            "UPDATE products SET current_stock = current_stock + $1 WHERE product_id = $2",
            [item.quantity, item.product_id],
          );
        }
        await client.query(
          `INSERT INTO stock_movements
           (product_id, movement_type, quantity, reference_no, note, user_id)
           VALUES ($1, 'IN', $2, $3, $4, $5)`,
          [
            item.product_id,
            item.quantity,
            `CANCEL-SALE-${req.params.id}`,
            `คืนสินค้าจากการยกเลิกบิล #${req.params.id}`,
            req.session.user.id,
          ],
        );
        const lots = await client.query(
          `SELECT sil.lot_id, sil.quantity, sil.unit_cost, il.sell_price
           FROM sale_item_lots sil
           JOIN inventory_lots il ON il.lot_id = sil.lot_id
           WHERE sil.sale_item_id = $1`,
          [item.item_id],
        );
        for (const lot of lots.rows) {
          await client.query(
            "UPDATE inventory_lots SET quantity_remaining = quantity_remaining + $1 WHERE lot_id = $2",
            [lot.quantity, lot.lot_id],
          );
        }
        if (lots.rows.length === 0) {
          const product = await client.query(
            "SELECT cost_price FROM products WHERE product_id = $1",
            [item.product_id],
          );
          await client.query(
            `INSERT INTO inventory_lots
             (product_id, quantity_received, quantity_remaining, unit_cost,
              stock_condition, sell_price)
             VALUES ($1, $2, $2, $3, $4, $5)`,
            [
              item.product_id,
              item.quantity,
              Number(product.rows[0]?.cost_price || 0),
              item.stock_condition,
              item.stock_condition === "damaged" ? item.unit_price : null,
            ],
          );
        }
      }
      await client.query(
        `UPDATE sales
         SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = $1
         WHERE sale_id = $2`,
        [req.session.user.id, req.params.id],
      );
      await writeAuditLog(client, {
        userId: req.session.user.id,
        action: "sale.cancelled",
        entityType: "sale",
        entityId: req.params.id,
        details: {
          totalAmount: Number(sale.rows[0].total_amount),
          itemCount: items.rows.length,
        },
      });
      await client.query("COMMIT");
      res.json({ message: `ยกเลิกบิล #${req.params.id} และคืนสินค้าแล้ว` });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Cancel sale failed:", err.message);
      res.status(500).json({ message: "ไม่สามารถยกเลิกบิลได้" });
    } finally {
      client.release();
    }
  },
);

app.get("/api/sales", requireLogin, requireSalesViewer, async (req, res) => {
  const requestedLimit = Number(req.query.limit) || 20;
  const limit = Math.min(Math.max(requestedLimit, 1), 5000);
  const saleId = Number(req.query.sale_id);
  const period = String(req.query.period || "all").toLowerCase();
  const reportDate = parseSalesReportDate(req.query.date);
  if (!["all", "day", "month", "year"].includes(period)) {
    return res.status(400).json({ message: "ช่วงเวลาค้นหาไม่ถูกต้อง" });
  }
  if (reportDate === undefined || (period !== "all" && !reportDate)) {
    return res.status(400).json({ message: "วันที่ค้นหาไม่ถูกต้อง" });
  }
  try {
    const result = await pool.query(
      `SELECT s.sale_id, s.total_amount - s.returned_amount AS total_amount,
          s.status, s.created_at,
          u.username AS seller_username,
            COUNT(si.item_id) FILTER (WHERE si.quantity > si.returned_quantity)::int AS item_count,
            COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS total_quantity
       FROM sales s
       LEFT JOIN sale_items si ON si.sale_id = s.sale_id
        LEFT JOIN users u ON u.user_id = s.user_id
       WHERE ($2::int IS NULL OR s.sale_id = $2)
         AND ($3::text = 'all' OR date_trunc($3, s.created_at) = date_trunc($3, $4::timestamptz))
        GROUP BY s.sale_id, s.total_amount, s.returned_amount, s.status, s.created_at, u.username
       ORDER BY s.created_at DESC, s.sale_id DESC
       LIMIT $1`,
      [
        limit,
        Number.isInteger(saleId) && saleId > 0 ? saleId : null,
        period,
        reportDate ? `${reportDate}T00:00:00.000Z` : null,
      ],
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.get(
  "/api/sales-by-period",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    const period = String(req.query.period || "day").toLowerCase();
    const start = new Date(req.query.start);
    if (
      !["day", "month", "year"].includes(period) ||
      Number.isNaN(start.getTime())
    ) {
      return res.status(400).json({ message: "ช่วงเวลาค้นหาไม่ถูกต้อง" });
    }
    try {
      const result = await pool.query(
        `SELECT s.sale_id, s.total_amount - s.returned_amount AS total_amount, s.created_at,
            u.username AS seller_username,
              COUNT(si.item_id) FILTER (WHERE si.quantity > si.returned_quantity)::int AS item_count,
              COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS total_quantity
          FROM sales s
          LEFT JOIN sale_items si ON si.sale_id = s.sale_id
          LEFT JOIN users u ON u.user_id = s.user_id
         WHERE s.status IN ('completed', 'partially_returned')
           AND date_trunc($1, s.created_at) = $2::timestamptz
          GROUP BY s.sale_id, s.total_amount, s.returned_amount, s.status, s.created_at, u.username
         ORDER BY s.sale_id DESC`,
        [period, start.toISOString()],
      );
      res.json(result.rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

function parseSalesReportDate(value) {
  if (value === undefined || value === null || value === "") return null;
  const date = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    return undefined;
  }
  return date;
}

app.get(
  "/api/sales-summary",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    const period = String(req.query.period || "day").toLowerCase();
    const reportDate = parseSalesReportDate(req.query.date);
    if (!["day", "month", "year"].includes(period)) {
      return res.status(400).json({ message: "ช่วงเวลารายงานไม่ถูกต้อง" });
    }
    if (reportDate === undefined) {
      return res.status(400).json({ message: "วันที่รายงานไม่ถูกต้อง" });
    }
    try {
      const result = await pool.query(
        `WITH sale_totals AS (
          SELECT s.sale_id, s.total_amount - s.returned_amount AS total_amount,
            COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS total_quantity,
            COALESCE(SUM((si.unit_price - si.cost_price) * (si.quantity - si.returned_quantity)), 0)::numeric(12,2) AS total_profit
          FROM sales s
          LEFT JOIN sale_items si ON si.sale_id = s.sale_id
          WHERE s.status IN ('completed', 'partially_returned')
            AND s.created_at >= date_trunc(
              $1, COALESCE($2::date::timestamptz, CURRENT_TIMESTAMP)
            )
            AND s.created_at < date_trunc(
              $1, COALESCE($2::date::timestamptz, CURRENT_TIMESTAMP)
            ) +
              CASE $1
                WHEN 'day' THEN INTERVAL '1 day'
                WHEN 'month' THEN INTERVAL '1 month'
                ELSE INTERVAL '1 year'
              END
          GROUP BY s.sale_id, s.total_amount, s.returned_amount
        )
        SELECT COUNT(*)::int AS bill_count,
               COALESCE(SUM(total_amount), 0)::numeric(12,2) AS total_amount,
               COALESCE(SUM(total_quantity), 0)::int AS total_quantity,
               COALESCE(SUM(total_profit), 0)::numeric(12,2) AS total_profit
        FROM sale_totals`,
        [period, reportDate],
      );
      res.json(result.rows[0]);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/inventory/value",
  requireLogin,
  requireManager,
  async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT COALESCE(SUM(quantity_remaining * unit_cost), 0)::numeric(12,2) AS current_inventory_value
        FROM inventory_lots
        WHERE quantity_remaining > 0 AND stock_condition = 'normal'
      `);
      res.json({
        current_inventory_value: Number(
          result.rows[0].current_inventory_value || 0,
        ),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/reports/financial-overview",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    try {
      const poRes = await pool.query(`
        WITH received_costs AS (
          SELECT poi.unit_cost, poi.quantity_received,
            COALESCE(po.shipping_cost / NULLIF(SUM(poi.quantity) OVER (PARTITION BY po.po_id), 0), 0) AS shipping_per_unit
          FROM purchase_orders po
          JOIN purchase_order_items poi ON poi.po_id = po.po_id
          WHERE po.status IN ('received', 'partially_received')
        )
        SELECT COALESCE(SUM((unit_cost + shipping_per_unit) * quantity_received), 0)::numeric(12,2) AS total_purchasing_cost
        FROM received_costs
      `);
      const invRes = await pool.query(`
        SELECT COALESCE(SUM(quantity_remaining * unit_cost), 0)::numeric(12,2) AS current_inventory_value
        FROM inventory_lots
        WHERE quantity_remaining > 0 AND stock_condition = 'normal'
      `);
      res.json({
        total_purchasing_cost: Number(poRes.rows[0].total_purchasing_cost || 0),
        current_inventory_value: Number(
          invRes.rows[0].current_inventory_value || 0,
        ),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/sales-trend",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    const period = String(req.query.period || "day").toLowerCase();
    const reportDate = parseSalesReportDate(req.query.date);
    if (!["day", "month", "year"].includes(period)) {
      return res.status(400).json({ message: "ช่วงเวลารายงานไม่ถูกต้อง" });
    }
    if (reportDate === undefined) {
      return res.status(400).json({ message: "วันที่รายงานไม่ถูกต้อง" });
    }

    try {
      const result = await pool.query(
        `WITH bounds AS (
           SELECT date_trunc(
                    $1, COALESCE($2::date::timestamptz, CURRENT_TIMESTAMP)
                  ) AS start_at,
                  CASE $1
                    WHEN 'day' THEN INTERVAL '1 day'
                    WHEN 'month' THEN INTERVAL '1 month'
                    ELSE INTERVAL '1 year'
                  END AS span,
                  CASE $1
                    WHEN 'day' THEN INTERVAL '1 hour'
                    WHEN 'month' THEN INTERVAL '1 day'
                    ELSE INTERVAL '1 month'
                  END AS step
         ), buckets AS (
           SELECT generate_series(
             start_at, start_at + span - step, step
           ) AS bucket
           FROM bounds
         ), sale_totals AS (
           SELECT s.sale_id,
                  date_trunc(
                    CASE $1
                      WHEN 'day' THEN 'hour'
                      WHEN 'month' THEN 'day'
                      ELSE 'month'
                    END,
                    s.created_at
                  ) AS bucket,
                  s.total_amount - s.returned_amount AS total_amount,
                  COALESCE(
                    SUM((si.unit_price - si.cost_price) *
                        (si.quantity - si.returned_quantity)),
                    0
                  )::numeric(12,2) AS total_profit
           FROM sales s
           LEFT JOIN sale_items si ON si.sale_id = s.sale_id
           CROSS JOIN bounds b
           WHERE s.status IN ('completed', 'partially_returned')
             AND s.created_at >= b.start_at
             AND s.created_at < b.start_at + b.span
           GROUP BY s.sale_id, s.created_at, s.total_amount, s.returned_amount
         ), period_totals AS (
           SELECT bucket, COUNT(*)::int AS bill_count,
                  COALESCE(SUM(total_amount), 0)::numeric(12,2) AS total_amount,
                  COALESCE(SUM(total_profit), 0)::numeric(12,2) AS total_profit
           FROM sale_totals
           GROUP BY bucket
         )
         SELECT buckets.bucket,
                COALESCE(period_totals.bill_count, 0)::int AS bill_count,
                COALESCE(period_totals.total_amount, 0)::numeric(12,2) AS total_amount,
                COALESCE(period_totals.total_profit, 0)::numeric(12,2) AS total_profit
         FROM buckets
         LEFT JOIN period_totals USING (bucket)
         ORDER BY buckets.bucket ASC`,
        [period, reportDate],
      );
      res.json(result.rows);
    } catch (err) {
      console.error("Error loading sales trend:", err.message);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/dashboard/sales-charts",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    try {
      const days = Math.min(Math.max(Number(req.query.days) || 30, 7), 90);
      const dailyQuery = `
        WITH date_series AS (
          SELECT generate_series(
            CURRENT_DATE - ($1 || ' days')::interval,
            CURRENT_DATE,
            '1 day'::interval
          )::date AS sales_date
        ),
        daily_sales AS (
          SELECT 
            date_trunc('day', s.created_at)::date AS sales_date,
            COUNT(DISTINCT s.sale_id)::int AS bill_count,
            COALESCE(SUM(s.total_amount - s.returned_amount), 0)::numeric(12,2) AS total_amount,
            COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS total_quantity,
            COALESCE(SUM((si.unit_price - si.cost_price) * (si.quantity - si.returned_quantity)), 0)::numeric(12,2) AS total_profit
          FROM sales s
          LEFT JOIN sale_items si ON si.sale_id = s.sale_id
          WHERE s.status IN ('completed', 'partially_returned')
            AND s.created_at >= CURRENT_DATE - ($1 || ' days')::interval
          GROUP BY date_trunc('day', s.created_at)::date
        )
        SELECT 
          ds.sales_date,
          COALESCE(s.bill_count, 0) AS bill_count,
          COALESCE(s.total_amount, 0) AS total_amount,
          COALESCE(s.total_quantity, 0) AS total_quantity,
          COALESCE(s.total_profit, 0) AS total_profit
        FROM date_series ds
        LEFT JOIN daily_sales s ON ds.sales_date = s.sales_date
        ORDER BY ds.sales_date ASC;
      `;

      const monthlyQuery = `
        WITH month_series AS (
          SELECT generate_series(
            date_trunc('month', CURRENT_DATE - INTERVAL '11 months'),
            date_trunc('month', CURRENT_DATE),
            '1 month'::interval
          )::date AS sales_month
        ),
        monthly_sales AS (
          SELECT 
            date_trunc('month', s.created_at)::date AS sales_month,
            COUNT(DISTINCT s.sale_id)::int AS bill_count,
            COALESCE(SUM(s.total_amount - s.returned_amount), 0)::numeric(12,2) AS total_amount,
            COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS total_quantity,
            COALESCE(SUM((si.unit_price - si.cost_price) * (si.quantity - si.returned_quantity)), 0)::numeric(12,2) AS total_profit
          FROM sales s
          LEFT JOIN sale_items si ON si.sale_id = s.sale_id
          WHERE s.status IN ('completed', 'partially_returned')
            AND s.created_at >= date_trunc('month', CURRENT_DATE - INTERVAL '11 months')
          GROUP BY date_trunc('month', s.created_at)::date
        )
        SELECT 
          ms.sales_month,
          COALESCE(s.bill_count, 0) AS bill_count,
          COALESCE(s.total_amount, 0) AS total_amount,
          COALESCE(s.total_quantity, 0) AS total_quantity,
          COALESCE(s.total_profit, 0) AS total_profit
        FROM month_series ms
        LEFT JOIN monthly_sales s ON ms.sales_month = s.sales_month
        ORDER BY ms.sales_month ASC;
      `;

      const [dailyRes, monthlyRes] = await Promise.all([
        pool.query(dailyQuery, [days - 1]),
        pool.query(monthlyQuery),
      ]);

      res.json({
        daily: dailyRes.rows,
        monthly: monthlyRes.rows,
      });
    } catch (err) {
      console.error("Error loading dashboard sales charts:", err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/top-products",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 20);
    const period = String(req.query.period || "day").toLowerCase();
    const reportDate = parseSalesReportDate(req.query.date);
    if (!["day", "month", "year"].includes(period)) {
      return res.status(400).json({ message: "ช่วงเวลาค้นหาไม่ถูกต้อง" });
    }
    if (reportDate === undefined) {
      return res.status(400).json({ message: "วันที่รายงานไม่ถูกต้อง" });
    }
    try {
      const result = await pool.query(
        `SELECT p.product_id, p.product_name, p.sku,
            COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS sold_quantity,
            COALESCE(SUM(si.unit_price * (si.quantity - si.returned_quantity)), 0)::numeric(12,2) AS sales_amount
         FROM sale_items si
         JOIN sales s ON s.sale_id = si.sale_id AND s.status IN ('completed', 'partially_returned')
         JOIN products p ON p.product_id = si.product_id
         WHERE s.created_at >= date_trunc(
                 $1, COALESCE($3::date::timestamptz, CURRENT_TIMESTAMP)
               )
           AND s.created_at < date_trunc(
                 $1, COALESCE($3::date::timestamptz, CURRENT_TIMESTAMP)
               ) + CASE $1
                 WHEN 'day' THEN INTERVAL '1 day'
                 WHEN 'month' THEN INTERVAL '1 month'
                 ELSE INTERVAL '1 year'
               END
         GROUP BY p.product_id, p.product_name, p.sku
         ORDER BY sold_quantity DESC, sales_amount DESC
         LIMIT $2`,
        [period, limit, reportDate],
      );
      res.json(result.rows);
    } catch (err) {
      console.error("Error fetching top products:", err.message);
      res.status(500).json({ message: "ไม่สามารถโหลดสินค้าขายดีได้" });
    }
  },
);

app.get(
  "/api/sales-report",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    const period = String(req.query.period || "day").toLowerCase();
    const reportDate = parseSalesReportDate(req.query.date);
    if (!["day", "month", "year"].includes(period)) {
      return res.status(400).json({ message: "ช่วงเวลารายงานไม่ถูกต้อง" });
    }
    if (reportDate === undefined) {
      return res.status(400).json({ message: "วันที่รายงานไม่ถูกต้อง" });
    }
    try {
      const result = await pool.query(
        `WITH sale_totals AS (
          SELECT s.sale_id, date_trunc($1, s.created_at) AS period,
            s.total_amount - s.returned_amount AS total_amount,
            COALESCE(SUM(si.quantity - si.returned_quantity), 0)::int AS total_quantity,
            COALESCE(SUM((si.unit_price - si.cost_price) * (si.quantity - si.returned_quantity)), 0)::numeric(12,2) AS total_profit
         FROM sales s
         LEFT JOIN sale_items si ON si.sale_id = s.sale_id
         WHERE s.status IN ('completed', 'partially_returned')
           AND (
             $2::date IS NULL OR (
               s.created_at >= date_trunc($1, $2::date::timestamptz)
               AND s.created_at < date_trunc($1, $2::date::timestamptz) +
                 CASE $1
                   WHEN 'day' THEN INTERVAL '1 day'
                   WHEN 'month' THEN INTERVAL '1 month'
                   ELSE INTERVAL '1 year'
                 END
             )
           )
         GROUP BY s.sale_id, s.created_at, s.total_amount, s.returned_amount
       )
       SELECT period, COUNT(*)::int AS bill_count,
              COALESCE(SUM(total_amount), 0)::numeric(12,2) AS total_amount,
              COALESCE(SUM(total_quantity), 0)::int AS total_quantity,
              COALESCE(SUM(total_profit), 0)::numeric(12,2) AS total_profit
       FROM sale_totals
       GROUP BY period
       ORDER BY period DESC
       LIMIT 120`,
        [period, reportDate],
      );
      res.json(result.rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/sales-export",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    const period = String(req.query.period || "day").toLowerCase();
    const reportDate = parseSalesReportDate(req.query.date);
    if (!["day", "month", "year"].includes(period)) {
      return res.status(400).json({ message: "ช่วงเวลาส่งออกไม่ถูกต้อง" });
    }
    if (reportDate === undefined) {
      return res.status(400).json({ message: "วันที่รายงานไม่ถูกต้อง" });
    }
    try {
      const result = await pool.query(
        `WITH report_periods AS (
           SELECT date_trunc($1, s.created_at) AS period
           FROM sales s
           WHERE s.status IN ('completed', 'partially_returned')
             AND (
               $2::date IS NULL OR (
                 s.created_at >= date_trunc($1, $2::date::timestamptz)
                 AND s.created_at < date_trunc($1, $2::date::timestamptz) +
                   CASE $1
                     WHEN 'day' THEN INTERVAL '1 day'
                     WHEN 'month' THEN INTERVAL '1 month'
                     ELSE INTERVAL '1 year'
                   END
               )
             )
           GROUP BY period
           ORDER BY period DESC
           LIMIT 120
         )
          SELECT s.sale_id, s.created_at, u.username AS seller_username,
            p.sku, p.product_name,
            si.quantity - si.returned_quantity AS quantity,
            si.unit_price,
            (si.unit_price * (si.quantity - si.returned_quantity))::numeric(12,2) AS subtotal,
            ((si.unit_price - si.cost_price) * (si.quantity - si.returned_quantity))::numeric(12,2) AS profit
         FROM sales s
         JOIN report_periods rp ON rp.period = date_trunc($1, s.created_at)
         JOIN sale_items si ON si.sale_id = s.sale_id
         JOIN products p ON p.product_id = si.product_id
         LEFT JOIN users u ON u.user_id = s.user_id
         WHERE s.status IN ('completed', 'partially_returned')
           AND si.quantity > si.returned_quantity
         ORDER BY s.created_at DESC, s.sale_id DESC, si.item_id ASC`,
        [period, reportDate],
      );
      res.json(result.rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get(
  "/api/sales/:id",
  requireLogin,
  requireSalesViewer,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT s.sale_id, s.total_amount - s.returned_amount AS total_amount,
              s.total_amount AS gross_total_amount, s.returned_amount,
              s.status, s.created_at,
          u.username AS seller_username,
            si.item_id, si.quantity, si.returned_quantity,
            si.quantity - si.returned_quantity AS available_quantity,
            si.unit_price, si.subtotal, si.stock_condition,
              p.product_name, p.sku
       FROM sales s
       JOIN sale_items si ON si.sale_id = s.sale_id
       JOIN products p ON p.product_id = si.product_id
        LEFT JOIN users u ON u.user_id = s.user_id
      WHERE s.sale_id = $1
       ORDER BY si.item_id ASC`,
        [req.params.id],
      );
      if (result.rows.length === 0)
        return res.status(404).json({ message: "ไม่พบบิลขาย" });
      res.json({
        sale: {
          sale_id: result.rows[0].sale_id,
          total_amount: result.rows[0].total_amount,
          gross_total_amount: result.rows[0].gross_total_amount,
          returned_amount: result.rows[0].returned_amount,
          status: result.rows[0].status,
          created_at: result.rows[0].created_at,
          seller_username: result.rows[0].seller_username,
        },
        items: result.rows,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({
        message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
      });
    }
  },
);

app.get("/api/stock-movements", requireLogin, async (req, res) => {
  const requestedLimit = Number(req.query.limit);
  const limit =
    Number.isSafeInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 5000)
      : 500;
  const productId = String(req.query.product_id || "").trim();
  const fromDate = String(req.query.from_date || "").trim();
  const toDate = String(req.query.to_date || "").trim();
  const isValidDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  };
  if (
    productId &&
    (!/^\d+$/.test(productId) ||
      !Number.isSafeInteger(Number(productId)) ||
      Number(productId) < 1)
  ) {
    return res.status(400).json({ message: "รหัสสินค้าไม่ถูกต้อง" });
  }
  if (
    (fromDate && !isValidDate(fromDate)) ||
    (toDate && !isValidDate(toDate)) ||
    (fromDate && toDate && fromDate > toDate)
  ) {
    return res.status(400).json({ message: "ช่วงวันที่ไม่ถูกต้อง" });
  }
  try {
    const values = [];
    const filters = [];
    if (productId) {
      values.push(Number(productId));
      filters.push(`product_id = $${values.length}`);
    }
    if (fromDate) {
      values.push(fromDate);
      filters.push(`created_at >= $${values.length}::date`);
    }
    if (toDate) {
      values.push(toDate);
      filters.push(`created_at < $${values.length}::date + INTERVAL '1 day'`);
    }
    values.push(limit);
    const result = await pool.query(
      `WITH movement_deltas AS (
         SELECT m.movement_id, m.product_id, m.movement_type, m.quantity,
                CASE m.movement_type
                  WHEN 'IN' THEN m.quantity
                  WHEN 'OUT' THEN -m.quantity
                  ELSE 0
                END AS movement_delta,
                m.reference_no, m.note, m.created_at, p.product_name, p.sku,
                p.current_stock, u.username,
                SUM(CASE m.movement_type
                      WHEN 'IN' THEN m.quantity
                      WHEN 'OUT' THEN -m.quantity
                      ELSE 0
                    END) OVER (
                      PARTITION BY m.product_id
                    ) AS total_delta,
                COALESCE(
                  SUM(CASE m.movement_type
                        WHEN 'IN' THEN m.quantity
                        WHEN 'OUT' THEN -m.quantity
                        ELSE 0
                      END) OVER (
                        PARTITION BY m.product_id
                        ORDER BY m.created_at, m.movement_id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                      ),
                  0
                ) AS preceding_delta
         FROM stock_movements m
         JOIN products p ON p.product_id = m.product_id
         LEFT JOIN users u ON u.user_id = m.user_id
       ), movement_balances AS (
         SELECT *,
                current_stock - total_delta + preceding_delta AS previous_stock,
                current_stock - total_delta + preceding_delta + movement_delta
                  AS new_stock
         FROM movement_deltas
       )
       SELECT movement_id, movement_type, quantity, movement_delta,
              previous_stock, new_stock AS current_stock,
              reference_no, note, created_at, product_name, sku, username
       FROM movement_balances
       ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""}
       ORDER BY created_at DESC, movement_id DESC
       LIMIT $${values.length}`,
      values,
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.get("/api/audit-logs", requireLogin, requireAdmin, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 5000);
  const action = String(req.query.action || "")
    .trim()
    .slice(0, 80);
  const period = String(req.query.period || "all").toLowerCase();
  const date = String(req.query.date || "");
  if (!["all", "day", "month", "year"].includes(period)) {
    return res.status(400).json({ message: "ช่วงเวลาค้นหาไม่ถูกต้อง" });
  }
  let startDate = "";
  if (period === "day") {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(`${date}T00:00:00Z`))
    ) {
      return res.status(400).json({ message: "วันที่ค้นหาไม่ถูกต้อง" });
    }
    startDate = date;
  } else if (period === "month") {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(date)) {
      return res.status(400).json({ message: "เดือนค้นหาไม่ถูกต้อง" });
    }
    startDate = `${date}-01`;
  } else if (period === "year") {
    if (!/^\d{4}$/.test(date)) {
      return res.status(400).json({ message: "ปีค้นหาไม่ถูกต้อง" });
    }
    startDate = `${date}-01-01`;
  }
  try {
    const values = [];
    const conditions = [];
    if (action) {
      values.push(action);
      const actionParam = `$${values.length}`;
      conditions.push(
        action === "stocktake.session_approved"
          ? `(a.action = ${actionParam} OR (a.action = 'stock.counted' AND a.details ? 'sessionId'))`
          : `a.action = ${actionParam}`,
      );
    }
    const targetUserId = Number(req.query.user_id || req.query.userId) || null;
    const targetUsername = String(req.query.username || "").trim();
    if (targetUserId) {
      values.push(targetUserId);
      conditions.push(`a.user_id = $${values.length}`);
    } else if (targetUsername) {
      values.push(targetUsername);
      conditions.push(`u.username = $${values.length}`);
    }
    if (startDate) {
      values.push(startDate);
      const dateParam = `$${values.length}`;
      const interval =
        period === "day" ? "1 day" : period === "month" ? "1 month" : "1 year";
      conditions.push(
        `a.created_at >= (${dateParam}::date::timestamp AT TIME ZONE 'Asia/Bangkok')`,
        `a.created_at < ((${dateParam}::date + INTERVAL '${interval}') AT TIME ZONE 'Asia/Bangkok')`,
      );
    }
    values.push(limit);
    const result = await pool.query(
      `SELECT a.log_id, a.action, a.entity_type, a.entity_id,
              a.details, a.created_at, u.username
       FROM audit_logs a
       LEFT JOIN users u ON u.user_id = a.user_id
       ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
       ORDER BY a.created_at DESC, a.log_id DESC
       LIMIT $${values.length}`,
      values,
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching audit logs:", err.message);
    res.status(500).json({ message: "ไม่สามารถโหลดประวัติการตรวจสอบได้" });
  }
});

// ==========================================
// --- User Management APIs ---
// ==========================================

// ดึงรายชื่อผู้ใช้ทั้งหมด
app.get("/api/users", requireLogin, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT user_id, username, first_name, last_name, role, is_protected, is_active FROM users WHERE is_active = true AND is_deleted = false ORDER BY user_id ASC",
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching users:", err);
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.get("/api/users/disabled", requireLogin, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT user_id, username, first_name, last_name, role,
              disabled_at, disabled_reason
       FROM users
       WHERE is_active = false AND is_deleted = false
       ORDER BY user_id ASC`,
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching disabled users:", err.message);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.get("/api/roles", requireLogin, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.role_name, r.can_manage_inventory, r.can_manage_purchasing,
              r.can_manage_users, r.can_use_pos, r.can_view_sales,
              r.can_submit_stocktake, COUNT(u.user_id)::int AS user_count
       FROM roles r LEFT JOIN users u
         ON LOWER(u.role) = LOWER(r.role_name) AND u.is_active = true AND u.is_deleted = false
            GROUP BY r.role_name, r.can_manage_inventory, r.can_manage_purchasing, r.can_manage_users, r.can_use_pos, r.can_view_sales, r.can_submit_stocktake
       ORDER BY r.role_name ASC`,
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.post("/api/roles", requireLogin, requireAdmin, async (req, res) => {
  const roleName = String(req.body.role_name || "")
    .trim()
    .toLowerCase();
  if (!/^[a-z][a-z0-9_-]{1,19}$/.test(roleName)) {
    return res
      .status(400)
      .json({ message: "ชื่อ role ต้องเป็นภาษาอังกฤษ 2-20 ตัวอักษร" });
  }
  const permissionFields = [
    "can_manage_inventory",
    "can_manage_purchasing",
    "can_manage_users",
    "can_use_pos",
    "can_view_sales",
    "can_submit_stocktake",
  ];
  if (permissionFields.some((field) => typeof req.body[field] !== "boolean")) {
    return res.status(400).json({ message: "รูปแบบสิทธิ์ของ role ไม่ถูกต้อง" });
  }
  try {
    const result = await pool.query(
      `INSERT INTO roles (role_name, can_manage_inventory, can_manage_purchasing, can_manage_users, can_use_pos, can_view_sales, can_submit_stocktake)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        roleName,
        req.body.can_manage_inventory,
        req.body.can_manage_purchasing,
        req.body.can_manage_users,
        req.body.can_use_pos,
        req.body.can_view_sales,
        req.body.can_submit_stocktake,
      ],
    );
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "role.created",
      entityType: "role",
      entityId: roleName,
      details: {
        can_manage_inventory: req.body.can_manage_inventory,
        can_manage_purchasing: req.body.can_manage_purchasing,
        can_manage_users: req.body.can_manage_users,
        can_use_pos: req.body.can_use_pos,
        can_view_sales: req.body.can_view_sales,
        can_submit_stocktake: req.body.can_submit_stocktake,
      },
    });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === "23505")
      return res.status(409).json({ message: "Role นี้มีอยู่แล้ว" });
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.put("/api/roles/:name", requireLogin, requireAdmin, async (req, res) => {
  const oldName = String(req.params.name || "")
    .trim()
    .toLowerCase();
  const roleName = String(req.body.role_name || oldName)
    .trim()
    .toLowerCase();
  if (!/^[a-z][a-z0-9_-]{1,19}$/.test(roleName)) {
    return res.status(400).json({ message: "ชื่อ role ไม่ถูกต้อง" });
  }
  const permissionFields = [
    "can_manage_inventory",
    "can_manage_purchasing",
    "can_manage_users",
    "can_use_pos",
    "can_view_sales",
    "can_submit_stocktake",
  ];
  if (permissionFields.some((field) => typeof req.body[field] !== "boolean")) {
    return res.status(400).json({ message: "รูปแบบสิทธิ์ของ role ไม่ถูกต้อง" });
  }
  if (oldName === String(req.session.user.role || "").toLowerCase()) {
    return res.status(409).json({
      message:
        "ไม่สามารถแก้ไข role ที่กำลังใช้งานอยู่ได้ ให้ผู้ดูแลคนอื่นดำเนินการแทน",
    });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE roles SET role_name = $1, can_manage_inventory = $2,
       can_manage_purchasing = $3, can_manage_users = $4, can_use_pos = $5,
      can_view_sales = $6, can_submit_stocktake = $7 WHERE role_name = $8 RETURNING *`,
      [
        roleName,
        req.body.can_manage_inventory,
        req.body.can_manage_purchasing,
        req.body.can_manage_users,
        req.body.can_use_pos,
        req.body.can_view_sales,
        req.body.can_submit_stocktake,
        oldName,
      ],
    );
    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "ไม่พบ role" });
    }
    if (roleName !== oldName)
      await client.query(
        "UPDATE users SET role = $1 WHERE LOWER(role) = LOWER($2) AND is_deleted = false",
        [roleName, oldName],
      );
    await writeAuditLog(client, {
      userId: req.session.user.id,
      action: "role.updated",
      entityType: "role",
      entityId: roleName,
      details: { previousName: oldName },
    });
    await client.query("COMMIT");
    res.json(result.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    if (err.code === "23505")
      return res.status(409).json({ message: "Role นี้มีอยู่แล้ว" });
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  } finally {
    client.release();
  }
});

app.delete("/api/roles/:name", requireLogin, requireAdmin, async (req, res) => {
  const roleName = String(req.params.name || "")
    .trim()
    .toLowerCase();
  try {
    const used = await pool.query(
      "SELECT COUNT(*)::int AS count FROM users WHERE LOWER(role) = LOWER($1) AND is_deleted = false",
      [roleName],
    );
    if (used.rows[0].count > 0)
      return res
        .status(409)
        .json({ message: "ไม่สามารถลบ role ที่มีผู้ใช้งานอยู่ได้" });
    const result = await pool.query(
      "DELETE FROM roles WHERE role_name = $1 RETURNING role_name",
      [roleName],
    );
    if (result.rows.length === 0)
      return res.status(404).json({ message: "ไม่พบ role" });
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "role.deleted",
      entityType: "role",
      entityId: roleName,
    });
    res.json({ message: "ลบ role สำเร็จ" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// เพิ่มผู้ใช้งานใหม่ (ใช้ password_hash)
app.post("/api/users", requireLogin, requireAdmin, async (req, res) => {
  const {
    user_id: userId,
    username,
    first_name: firstName,
    last_name: lastName,
    password,
    role,
  } = req.body;
  if (
    !Number.isInteger(Number(userId)) ||
    Number(userId) <= 0 ||
    !username ||
    !String(firstName || "").trim() ||
    !String(lastName || "").trim() ||
    !password ||
    !role
  ) {
    return res.status(400).json({
      message:
        "กรุณากรอกชื่อจริง นามสกุล ชื่อผู้ใช้ รหัสผ่าน และ role ให้ครบถ้วน",
    });
  }
  try {
    const roleExists = await pool.query(
      "SELECT 1 FROM roles WHERE role_name = $1",
      [role],
    );
    if (roleExists.rows.length === 0)
      return res.status(400).json({ message: "ไม่พบ role นี้" });
    const passwordHash = await bcrypt.hash(String(password), 12);
    const result = await pool.query(
      "INSERT INTO users (user_id, username, first_name, last_name, password_hash, role) VALUES ($1, $2, $3, $4, $5, $6) RETURNING user_id, username, first_name, last_name, role",
      [
        Number(userId),
        username.trim(),
        firstName.trim(),
        lastName.trim(),
        passwordHash,
        role,
      ],
    );
    await pool.query(
      "SELECT setval('users_user_id_seq', GREATEST((SELECT MAX(user_id) FROM users), (SELECT last_value FROM users_user_id_seq)), true)",
    );
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "user.created",
      entityType: "user",
      entityId: result.rows[0].user_id,
      details: {
        username: result.rows[0].username,
        firstName: result.rows[0].first_name,
        lastName: result.rows[0].last_name,
        role: result.rows[0].role,
      },
    });
    res.json({ message: "เพิ่มผู้ใช้งานสำเร็จ", user: result.rows[0] });
  } catch (err) {
    if (err.code === "23505") {
      return res
        .status(409)
        .json({ message: "User ID หรือ Username นี้มีอยู่แล้ว" });
    }
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// แก้ไขสิทธิ์หรือข้อมูลผู้ใช้ (ใช้ password_hash)
app.put("/api/users/:id", requireLogin, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const {
    username,
    first_name: firstName,
    last_name: lastName,
    password,
    role,
  } = req.body;
  if (
    !username ||
    !String(firstName || "").trim() ||
    !String(lastName || "").trim() ||
    !role
  ) {
    return res.status(400).json({
      message: "กรุณากรอกชื่อจริง นามสกุล ชื่อผู้ใช้ และ role ให้ครบถ้วน",
    });
  }
  try {
    const existingUser = await pool.query(
      "SELECT username, first_name, last_name, role, is_protected, is_deleted FROM users WHERE user_id = $1",
      [id],
    );
    if (!existingUser.rows.length) {
      return res.status(404).json({ message: "ไม่พบผู้ใช้งาน" });
    }
    if (existingUser.rows[0].is_deleted) {
      return res
        .status(409)
        .json({ message: "ไม่สามารถแก้ไขบัญชีที่ลบแล้วได้" });
    }
    if (
      existingUser.rows[0].is_protected &&
      (String(role).toLowerCase() !== "admin" ||
        username.trim().toLowerCase() !==
          String(existingUser.rows[0].username).toLowerCase())
    ) {
      return res.status(409).json({
        message: "ไม่สามารถลดสิทธิ์หรือเปลี่ยนชื่อบัญชี Admin หลักได้",
      });
    }
    const roleExists = await pool.query(
      "SELECT 1 FROM roles WHERE role_name = $1",
      [role],
    );
    if (roleExists.rows.length === 0)
      return res.status(400).json({ message: "ไม่พบ role นี้" });
    let result;
    if (password) {
      const passwordHash = await bcrypt.hash(String(password), 12);
      result = await pool.query(
        "UPDATE users SET username = $1, first_name = $2, last_name = $3, password_hash = $4, role = $5 WHERE user_id = $6 RETURNING user_id, username, first_name, last_name, role",
        [
          username.trim(),
          firstName.trim(),
          lastName.trim(),
          passwordHash,
          role,
          id,
        ],
      );
    } else {
      result = await pool.query(
        "UPDATE users SET username = $1, first_name = $2, last_name = $3, role = $4 WHERE user_id = $5 RETURNING user_id, username, first_name, last_name, role",
        [username.trim(), firstName.trim(), lastName.trim(), role, id],
      );
    }
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "ไม่พบผู้ใช้งาน" });
    }
    const previous = existingUser.rows[0];
    const updatedUser = result.rows[0];
    const changes = {};
    for (const field of ["username", "first_name", "last_name", "role"]) {
      if (previous[field] !== updatedUser[field]) {
        const label = {
          username: "username",
          first_name: "firstName",
          last_name: "lastName",
          role: "role",
        }[field];
        changes[label] = { from: previous[field], to: updatedUser[field] };
      }
    }
    if (password) changes.password = { changed: true };
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "user.updated",
      entityType: "user",
      entityId: id,
      details: {
        username: updatedUser.username,
        firstName: updatedUser.first_name,
        lastName: updatedUser.last_name,
        role: updatedUser.role,
        changes,
      },
    });
    res.json({ message: "แก้ไขข้อมูลผู้ใช้สำเร็จ", user: result.rows[0] });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ message: "Username นี้มีอยู่แล้ว" });
    }
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// ลบผู้ใช้งาน
app.delete("/api/users/:id", requireLogin, requireAdmin, async (req, res) => {
  const { id } = req.params;

  if (parseInt(id) === req.session.user.id) {
    return res
      .status(400)
      .json({ message: "ไม่สามารถลบบัญชีผู้ใช้ที่กำลังใช้งานอยู่ได้" });
  }

  try {
    const result = await pool.query(
      `UPDATE users SET is_active = false, is_deleted = true
       WHERE user_id = $1 AND is_protected = false AND is_deleted = false
       RETURNING user_id, username, role`,
      [id],
    );
    if (result.rows.length === 0) {
      const protectedUser = await pool.query(
        "SELECT 1 FROM users WHERE user_id = $1 AND is_protected = true",
        [id],
      );
      if (protectedUser.rows.length) {
        return res.status(409).json({
          message: "ไม่สามารถลบบัญชี Admin หลักที่ได้รับการป้องกันได้",
        });
      }
      const inactiveUser = await pool.query(
        "SELECT is_deleted FROM users WHERE user_id = $1 AND is_active = false",
        [id],
      );
      if (inactiveUser.rows[0]?.is_deleted) {
        return res.status(409).json({ message: "ผู้ใช้นี้ถูกลบแล้ว" });
      }
      return res.status(404).json({ message: "ไม่พบผู้ใช้งาน" });
    }
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "user.deleted",
      entityType: "user",
      entityId: id,
      details: { username: result.rows[0].username, role: result.rows[0].role },
    });
    res.json({ message: "ลบบัญชีผู้ใช้แล้ว โดยเก็บประวัติที่เกี่ยวข้องไว้" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

app.patch(
  "/api/users/:id/status",
  requireLogin,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    const isActive = req.body?.is_active;
    const disabledReason =
      typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (typeof isActive !== "boolean") {
      return res.status(400).json({ message: "สถานะผู้ใช้ไม่ถูกต้อง" });
    }
    if (!isActive && (!disabledReason || disabledReason.length > 500)) {
      return res.status(400).json({
        message: "กรุณาระบุสาเหตุการปิดบัญชี (ไม่เกิน 500 ตัวอักษร)",
      });
    }
    if (!isActive && Number(id) === req.session.user.id) {
      return res.status(400).json({
        message: "ไม่สามารถปิดใช้งานบัญชีผู้ใช้ที่กำลังใช้งานอยู่ได้",
      });
    }

    try {
      const result = await pool.query(
        `UPDATE users
         SET is_active = $1,
             disabled_at = CASE WHEN $1 = false THEN NOW() ELSE disabled_at END,
             disabled_reason = CASE WHEN $1 = false THEN $3 ELSE disabled_reason END
         WHERE user_id = $2 AND is_protected = false AND is_deleted = false
         RETURNING user_id, username, role, is_active, disabled_at, disabled_reason`,
        [isActive, id, isActive ? null : disabledReason],
      );
      if (!result.rows.length) {
        const existingUser = await pool.query(
          "SELECT is_protected, is_deleted FROM users WHERE user_id = $1",
          [id],
        );
        if (!existingUser.rows.length) {
          return res.status(404).json({ message: "ไม่พบผู้ใช้งาน" });
        }
        if (existingUser.rows[0].is_deleted) {
          return res
            .status(409)
            .json({ message: "ไม่สามารถเปิดใช้งานบัญชีที่ลบแล้วได้" });
        }
        return res.status(409).json({
          message:
            "ไม่สามารถเปลี่ยนสถานะบัญชี Admin หลักที่ได้รับการป้องกันได้",
        });
      }

      const user = result.rows[0];
      if (isActive) clearLoginAttemptsForUsername(user.username);
      await writeAuditLog(pool, {
        userId: req.session.user.id,
        action: isActive ? "user.activated" : "user.deactivated",
        entityType: "user",
        entityId: id,
        details: {
          username: user.username,
          role: user.role,
          ...(isActive ? {} : { reason: user.disabled_reason }),
        },
      });
      res.json({
        message: isActive ? "เปิดใช้งานผู้ใช้แล้ว" : "ปิดใช้งานผู้ใช้แล้ว",
        user,
      });
    } catch (err) {
      console.error("User status update failed:", err.message);
      res.status(500).json({ message: "ไม่สามารถเปลี่ยนสถานะผู้ใช้ได้" });
    }
  },
);

// The public login page only needs the store's display name.
app.get("/api/public-settings", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const result = await pool.query(
      "SELECT shop_name FROM shop_settings LIMIT 1",
    );
    res.json({ shop_name: result.rows[0]?.shop_name || "ALLin shop" });
  } catch (err) {
    console.error("Public shop name lookup failed:", err.message);
    res.status(500).json({ message: "ไม่สามารถโหลดชื่อร้านค้าได้" });
  }
});

// ─── Shop Settings ─────────────────────────────────────────────────────────
// GET: any logged-in user can read (needed for receipts & slips)
app.get("/api/settings", requireLogin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT shop_name, tax_id, address, phone, updated_at FROM shop_settings LIMIT 1`,
    );
    if (!result.rows.length)
      return res.json({
        shop_name: "ALLin shop",
        tax_id: "",
        address: "",
        phone: "",
      });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// PUT: admin only
app.put("/api/settings", requireLogin, requireAdmin, async (req, res) => {
  const shop_name = String(req.body.shop_name || "")
    .trim()
    .slice(0, 160);
  const tax_id = String(req.body.tax_id || "")
    .trim()
    .slice(0, 40);
  const address = String(req.body.address || "")
    .trim()
    .slice(0, 400);
  const phone = String(req.body.phone || "")
    .trim()
    .slice(0, 40);
  if (!shop_name)
    return res.status(400).json({ message: "กรุณากรอกชื่อร้านค้า" });
  try {
    const exists = await pool.query(
      "SELECT id, shop_name, tax_id, address, phone FROM shop_settings LIMIT 1",
    );
    const old = exists.rows[0] || {};
    const changes = {};
    if (old.shop_name !== shop_name)
      changes.shop_name = { from: old.shop_name || "", to: shop_name };
    if (old.tax_id !== tax_id)
      changes.tax_id = { from: old.tax_id || "", to: tax_id };
    if (old.phone !== phone)
      changes.phone = { from: old.phone || "", to: phone };
    if (old.address !== address)
      changes.address = { from: old.address || "", to: address };

    if (exists.rows.length) {
      await pool.query(
        `UPDATE shop_settings SET shop_name=$1, tax_id=$2, address=$3, phone=$4, updated_at=NOW() WHERE id=$5`,
        [shop_name, tax_id, address, phone, exists.rows[0].id],
      );
    } else {
      await pool.query(
        `INSERT INTO shop_settings (shop_name, tax_id, address, phone) VALUES ($1,$2,$3,$4)`,
        [shop_name, tax_id, address, phone],
      );
    }
    await writeAuditLog(pool, {
      userId: req.session.user.id,
      action: "settings.updated",
      entityType: "shop_settings",
      entityId: "1",
      details: { shop_name, tax_id, phone, address, changes },
    });
    res.json({ message: "บันทึกข้อมูลร้านค้าสำเร็จ" });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message,
    });
  }
});

// Catch-all 404 handler (Web Pages & API Endpoints)
app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ message: "ไม่พบ API Endpoint ที่ระบุ" });
  }
  res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
});

// Centralized error handler — ซ่อน internal error ใน production
app.use((err, req, res, _next) => {
  console.error(`[ERROR] ${req.method} ${req.path}:`, err.message);
  const message = isProduction ? "เกิดข้อผิดพลาดภายในระบบ" : err.message;
  res.status(500).json({ message });
});

ensureSalesSellerColumn()
  .then(() =>
    app.listen(Number(process.env.PORT || 3000), "0.0.0.0", () =>
      console.log(
        `Server running on http://localhost:${Number(process.env.PORT || 3000)}`,
      ),
    ),
  )
  .catch((err) => {
    console.error("Database setup error:", err.message);
    process.exitCode = 1;
  });
