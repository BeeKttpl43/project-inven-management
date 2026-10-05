const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const bcrypt = require("bcrypt");
const { Pool } = require("pg");
require("dotenv").config();

const testDatabase =
  process.env.INTEGRATION_TEST_DB ||
  process.env.PRODUCT_DELETION_TEST_DB ||
  process.env.STOCKTAKE_TEST_DB;

function listenOnFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForServer(baseUrl, child, getOutput) {
  const deadline = Date.now() + 15000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Test server exited early: ${getOutput()}`);
    }
    try {
      const response = await fetch(`${baseUrl}/login.html`);
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Test server did not start: ${lastError?.message || getOutput()}`,
  );
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 3000);
      timer.unref();
    }),
  ]);
}

function makeApi(baseUrl, cookie) {
  return async (route, { method = "GET", body } = {}) => {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
}

async function login(baseUrl, username) {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "delete-integration-test" }),
  });
  const payload = await response.json();
  assert.equal(response.status, 200, payload.message);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "login should set a session cookie");
  return setCookie.split(";")[0];
}

test(
  "product deletion request, self-approval guard, rejection, stale invalidation, and catalog removal",
  {
    skip:
      !testDatabase && "Set INTEGRATION_TEST_DB to an isolated *_test database",
  },
  async (t) => {
    assert.match(
      testDatabase,
      /_test$/,
      "Refusing to run integration tests unless test DB ends with _test",
    );

    const pool = new Pool({
      user: process.env.DB_USER || "postgres",
      host: process.env.DB_HOST || "localhost",
      database: testDatabase,
      password: process.env.DB_PASSWORD || "123456",
      port: Number(process.env.DB_PORT || 5432),
    });

    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const prefix = `itdel${suffix}`;
    const roleSuffix = suffix.slice(0, 5);
    const invRole = `it_delmgr_${roleSuffix}`;
    const staff1Name = `${prefix}_staff1`;
    const staff2Name = `${prefix}_staff2`;
    const fixtureUsers = [];
    const fixtureProducts = [];
    let child;
    let serverOutput = "";

    try {
      const roles = await pool.query(
        `INSERT INTO roles
         (role_name, can_manage_inventory, can_manage_purchasing,
          can_manage_users, can_use_pos, can_view_sales, can_submit_stocktake)
         VALUES
         ($1, true, true, true, true, true, true)
         RETURNING role_name`,
        [invRole],
      );
      assert.equal(roles.rows.length, 1);

      const passwordHash = await bcrypt.hash("delete-integration-test", 4);
      for (const username of [staff1Name, staff2Name]) {
        const user = await pool.query(
          `INSERT INTO users (username, password_hash, role, first_name, last_name)
           VALUES ($1, $2, $3, 'Staff', 'DeleteTest') RETURNING user_id`,
          [username, passwordHash, invRole],
        );
        fixtureUsers.push(user.rows[0].user_id);
      }
      const historicalSessionId = (
        await pool.query(
          `INSERT INTO stocktake_sessions (title, status, created_by)
           VALUES ($1, 'approved', $2) RETURNING session_id`,
          [`${prefix} historical stocktake`, fixtureUsers[0]],
        )
      ).rows[0].session_id;

      // Prod 1: For Submit, duplicate check, self-approval guard, rejection flow
      const prod1 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Del Test Product 1', 10, 20, 5, 2) RETURNING product_id`,
          [`${prefix}-P1`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod1);
      await pool.query(
        `INSERT INTO inventory_lots (product_id, quantity_received, quantity_remaining, unit_cost)
         VALUES ($1, 5, 5, 10)`,
        [prod1],
      );

      // Prod 2: For Stale history detection test
      const prod2 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Del Test Product 2', 15, 30, 10, 2) RETURNING product_id`,
          [`${prefix}-P2`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod2);
      await pool.query(
        `INSERT INTO inventory_lots (product_id, quantity_received, quantity_remaining, unit_cost)
         VALUES ($1, 10, 10, 15)`,
        [prod2],
      );

      // Prod 3: For Full Cascade Approval & Cleanup test
      const prod3 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Del Test Product 3', 25, 50, 8, 2) RETURNING product_id`,
          [`${prefix}-P3`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod3);
      await pool.query(
        `INSERT INTO inventory_lots (product_id, quantity_received, quantity_remaining, unit_cost)
         VALUES ($1, 8, 8, 25)`,
        [prod3],
      );

      const port = await listenOnFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, ["app.js"], {
        cwd: path.resolve(__dirname, ".."),
        env: {
          ...process.env,
          DB_NAME: testDatabase,
          PORT: String(port),
          LOGIN_MAX_ATTEMPTS: "1",
          SESSION_SECRET: "delete-integration-test-session",
          NODE_ENV: "development",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (chunk) => {
        serverOutput = `${serverOutput}${chunk}`.slice(-4000);
      });
      child.stderr.on("data", (chunk) => {
        serverOutput = `${serverOutput}${chunk}`.slice(-4000);
      });
      await waitForServer(baseUrl, child, () => serverOutput);

      const staff1Cookie = await login(baseUrl, staff1Name);
      const staff2Cookie = await login(baseUrl, staff2Name);

      const staff1Api = makeApi(baseUrl, staff1Cookie);
      const staff2Api = makeApi(baseUrl, staff2Cookie);

      let deleteReqId1;
      await t.test(
        "staff1 submits deletion request; duplicate and self-approval are blocked",
        async () => {
          // Submit deletion request
          const submitRes = await staff1Api(
            `/api/products/${prod1}/delete-requests`,
            {
              method: "POST",
              body: { reason: "เลิกจำหน่ายถาวร สินค้าตกรุ่น" },
            },
          );
          assert.equal(submitRes.status, 201, submitRes.body.message);
          deleteReqId1 = submitRes.body.request_id;
          assert.ok(deleteReqId1);

          // Duplicate pending request should return 409
          const dupRes = await staff1Api(
            `/api/products/${prod1}/delete-requests`,
            {
              method: "POST",
              body: { reason: "ส่งคำขอลบซ้ำ" },
            },
          );
          assert.equal(dupRes.status, 409);

          // Staff 1 cannot approve own request
          const selfApprove = await staff1Api(
            `/api/product-delete-requests/${deleteReqId1}/approve`,
            { method: "POST" },
          );
          assert.equal(selfApprove.status, 400);
          assert.match(
            selfApprove.body.message,
            /ผู้ส่งคำขอไม่สามารถอนุมัติคำขอของตัวเองได้/,
          );
        },
      );

      await t.test(
        "staff2 rejects deletion request with note; product is preserved and requester notified",
        async () => {
          const rejectRes = await staff2Api(
            `/api/product-delete-requests/${deleteReqId1}/reject`,
            {
              method: "POST",
              body: { note: "ยังมีลูกค้าสอบถามเรื่อยๆ ชะลอการลบไว้ก่อน" },
            },
          );
          assert.equal(rejectRes.status, 200, rejectRes.body.message);

          // Verify product 1 is still in DB
          const p1 = await pool.query(
            "SELECT product_id, current_stock FROM products WHERE product_id = $1",
            [prod1],
          );
          assert.equal(p1.rows.length, 1);

          // Staff 1 gets notification
          const notifRes = await staff1Api(
            "/api/my-product-delete-notifications",
          );
          assert.equal(notifRes.status, 200);
          const found = notifRes.body.find(
            (n) => n.request_id === deleteReqId1,
          );
          assert.ok(found);
          assert.equal(found.status, "rejected");
          assert.equal(
            found.decision_note,
            "ยังมีลูกค้าสอบถามเรื่อยๆ ชะลอการลบไว้ก่อน",
          );

          // Mark as read
          const readRes = await staff1Api(
            `/api/my-product-delete-notifications/${deleteReqId1}/read`,
            { method: "POST" },
          );
          assert.equal(readRes.status, 200);
        },
      );

      await t.test(
        "detects modified product history and aborts stale deletion request",
        async () => {
          // Staff 1 submits delete request for Prod 2
          const submitRes = await staff1Api(
            `/api/products/${prod2}/delete-requests`,
            {
              method: "POST",
              body: { reason: "ต้องการลบเพื่อทดสอบ stale detection" },
            },
          );
          assert.equal(submitRes.status, 201);
          const deleteReqId2 = submitRes.body.request_id;

          // Now a sale occurs on Prod 2, changing stock & history
          const saleRes = await staff1Api("/api/checkout", {
            method: "POST",
            body: {
              items: [{ product_id: prod2, quantity: 2, price: 30 }],
              payment_type: "cash",
              received_amount: 100,
            },
          });
          assert.equal(saleRes.status, 200);

          // Staff 2 tries to approve stale request -> should be rejected
          const staleApprove = await staff2Api(
            `/api/product-delete-requests/${deleteReqId2}/approve`,
            { method: "POST" },
          );
          assert.equal(staleApprove.status, 400);
          assert.match(
            staleApprove.body.message,
            /ข้อมูลหรือประวัติสินค้ามีการเปลี่ยนแปลง/,
          );
        },
      );

      await t.test(
        "staff2 approves valid deletion request; removes product from catalog and keeps sales history",
        async () => {
          // Create PO and Sale for Prod 3 so it has active lots, movements, purchase item, sale item
          const poRes = await staff1Api("/api/purchase-orders", {
            method: "POST",
            body: {
              product_id: prod3,
              quantity: 5,
              unit_cost: 25,
              supplier_name: "Cascade Supplier Co.",
            },
          });
          assert.equal(poRes.status, 201);
          const poId = poRes.body.order.po_id;

          // Receive PO
          const receiveRes = await staff1Api(
            `/api/purchase-orders/${poId}/receive`,
            { method: "POST" },
          );
          assert.equal(receiveRes.status, 200);

          // Perform sale on Prod 3
          const saleRes = await staff1Api("/api/checkout", {
            method: "POST",
            body: {
              items: [{ product_id: prod3, quantity: 3, price: 50 }],
              payment_type: "cash",
              received_amount: 200,
            },
          });
          assert.equal(saleRes.status, 200);
          const saleId = saleRes.body.sale.sale_id;

          // Staff 1 submits deletion request for Prod 3
          const submitRes = await staff1Api(
            `/api/products/${prod3}/delete-requests`,
            {
              method: "POST",
              body: { reason: "เลิกจำหน่ายออกจากแคตตาล็อก" },
            },
          );
          assert.equal(submitRes.status, 201);
          const deleteReqId3 = submitRes.body.request_id;

          // Staff 2 approves
          const approveRes = await staff2Api(
            `/api/product-delete-requests/${deleteReqId3}/approve`,
            { method: "POST" },
          );
          assert.equal(approveRes.status, 200, approveRes.body.message);

          // Product remains in storage as a soft delete, but is hidden from catalog.
          const p3 = await pool.query(
            `SELECT product_id, is_active, is_deleted, current_stock
             FROM products WHERE product_id = $1`,
            [prod3],
          );
          assert.equal(p3.rows.length, 1);
          assert.equal(p3.rows[0].is_active, false);
          assert.equal(p3.rows[0].is_deleted, true);
          assert.equal(Number(p3.rows[0].current_stock), 0);

          const catalogRes = await staff2Api("/api/products");
          assert.equal(catalogRes.status, 200);
          assert.equal(
            catalogRes.body.some((product) => product.product_id === prod3),
            false,
          );

          // Keep historical lots and movements while writing off remaining stock.
          const lots = await pool.query(
            `SELECT lot_id, quantity_remaining FROM inventory_lots
             WHERE product_id = $1`,
            [prod3],
          );
          assert.equal(lots.rows.length, 2);
          assert.ok(
            lots.rows.every((lot) => Number(lot.quantity_remaining) === 0),
          );

          const movements = await pool.query(
            "SELECT movement_id FROM stock_movements WHERE product_id = $1",
            [prod3],
          );
          assert.equal(movements.rows.length, 3);

          const poItems = await pool.query(
            "SELECT COUNT(*)::int AS count FROM purchase_order_items WHERE product_id = $1",
            [prod3],
          );
          assert.equal(poItems.rows[0].count, 1);

          const sItems = await pool.query(
            "SELECT item_id FROM sale_items WHERE product_id = $1",
            [prod3],
          );
          assert.equal(sItems.rows.length, 1);

          // The original bill header remains available with its sale item.
          const sHeader = await pool.query(
            "SELECT sale_id FROM sales WHERE sale_id = $1",
            [saleId],
          );
          assert.equal(sHeader.rows.length, 1);

          // Requester receives approval notification
          const notifRes = await staff1Api(
            "/api/my-product-delete-notifications",
          );
          const found = notifRes.body.find(
            (n) => n.request_id === deleteReqId3,
          );
          assert.ok(found);
          assert.equal(found.status, "approved");

          // Mark notification as read
          await staff1Api(
            `/api/my-product-delete-notifications/${deleteReqId3}/read`,
            { method: "POST" },
          );
        },
      );

      // Verify audit logs
      const auditActions = (
        await pool.query(
          `SELECT action FROM audit_logs WHERE user_id = ANY($1::int[]) ORDER BY log_id ASC`,
          [fixtureUsers],
        )
      ).rows.map((r) => r.action);
      assert.ok(auditActions.includes("product.delete_requested"));
      assert.ok(auditActions.includes("product.delete_rejected"));
      assert.ok(auditActions.includes("product.deleted"));

      await t.test(
        "deactivates and reactivates users separately from soft deletion",
        async () => {
          const targetUserId = fixtureUsers[0];
          const missingReason = await staff2Api(
            `/api/users/${targetUserId}/status`,
            { method: "PATCH", body: { is_active: false } },
          );
          assert.equal(missingReason.status, 400);

          const disabledReason = "ไม่ปฏิบัติตามระเบียบ";
          const deactivate = await staff2Api(
            `/api/users/${targetUserId}/status`,
            {
              method: "PATCH",
              body: { is_active: false, reason: disabledReason },
            },
          );
          assert.equal(deactivate.status, 200, deactivate.body.message);

          const activeUsers = await staff2Api("/api/users");
          assert.equal(
            activeUsers.body.some((user) => user.user_id === targetUserId),
            false,
          );
          const disabledUsers = await staff2Api("/api/users/disabled");
          assert.equal(
            disabledUsers.body.some((user) => user.user_id === targetUserId),
            true,
          );
          const disabledUser = disabledUsers.body.find(
            (user) => user.user_id === targetUserId,
          );
          assert.equal(disabledUser.disabled_reason, disabledReason);
          assert.ok(disabledUser.disabled_at);

          const userState = await pool.query(
            "SELECT is_active, disabled_at, disabled_reason FROM users WHERE user_id = $1",
            [targetUserId],
          );
          assert.equal(userState.rows[0].is_active, false);
          assert.equal(userState.rows[0].disabled_reason, disabledReason);
          assert.ok(userState.rows[0].disabled_at);
          const history = await pool.query(
            "SELECT created_by FROM stocktake_sessions WHERE session_id = $1",
            [historicalSessionId],
          );
          assert.equal(Number(history.rows[0].created_by), targetUserId);

          const existingSession = await staff1Api("/api/me");
          assert.equal(existingSession.status, 401);
          const disabledLogin = await fetch(`${baseUrl}/api/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username: staff1Name,
              password: "delete-integration-test",
            }),
          });
          assert.equal(disabledLogin.status, 401);

          const reactivate = await staff2Api(
            `/api/users/${targetUserId}/status`,
            { method: "PATCH", body: { is_active: true } },
          );
          assert.equal(reactivate.status, 200, reactivate.body.message);
          assert.equal(reactivate.body.user.is_active, true);
          await login(baseUrl, staff1Name);
          const reactivatedDisabledUsers = await staff2Api(
            "/api/users/disabled",
          );
          assert.equal(
            reactivatedDisabledUsers.body.some(
              (user) => user.user_id === targetUserId,
            ),
            false,
          );
          const reactivatedActiveUsers = await staff2Api("/api/users");
          assert.equal(
            reactivatedActiveUsers.body.some(
              (user) => user.user_id === targetUserId,
            ),
            true,
          );
          const reactivatedUser = await pool.query(
            "SELECT is_active FROM users WHERE user_id = $1",
            [targetUserId],
          );
          assert.equal(reactivatedUser.rows[0].is_active, true);

          const softDelete = await staff2Api(`/api/users/${targetUserId}`, {
            method: "DELETE",
          });
          assert.equal(softDelete.status, 200, softDelete.body.message);
          const deletedUser = await pool.query(
            "SELECT is_active, is_deleted FROM users WHERE user_id = $1",
            [targetUserId],
          );
          assert.equal(deletedUser.rows[0].is_active, false);
          assert.equal(deletedUser.rows[0].is_deleted, true);
          const retainedHistory = await pool.query(
            "SELECT created_by FROM stocktake_sessions WHERE session_id = $1",
            [historicalSessionId],
          );
          assert.equal(
            Number(retainedHistory.rows[0].created_by),
            targetUserId,
          );

          const deletedLogin = await fetch(`${baseUrl}/api/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username: staff1Name,
              password: "delete-integration-test",
            }),
          });
          assert.equal(deletedLogin.status, 401);
          const cannotReactivate = await staff2Api(
            `/api/users/${targetUserId}/status`,
            { method: "PATCH", body: { is_active: true } },
          );
          assert.equal(cannotReactivate.status, 409);
        },
      );
    } finally {
      await stopServer(child);
      try {
        const users = await pool.query(
          "SELECT user_id FROM users WHERE username LIKE $1",
          [`${prefix}%`],
        );
        const userIds = users.rows.map((row) => Number(row.user_id));
        const stocktakeSessions = await pool.query(
          "SELECT session_id FROM stocktake_sessions WHERE created_by = ANY($1::int[])",
          [userIds],
        );
        const stocktakeSessionIds = stocktakeSessions.rows.map((row) =>
          Number(row.session_id),
        );
        const products = await pool.query(
          "SELECT product_id FROM products WHERE sku LIKE $1",
          [`${prefix}-%`],
        );
        const productIds = products.rows.map((row) => Number(row.product_id));

        const reqs = await pool.query(
          "SELECT request_id FROM product_delete_requests WHERE requested_by = ANY($1::int[])",
          [userIds],
        );
        const reqIds = reqs.rows.map((row) => Number(row.request_id));

        const sales = await pool.query(
          "SELECT sale_id FROM sales WHERE user_id = ANY($1::int[])",
          [userIds],
        );
        const saleIds = sales.rows.map((row) => Number(row.sale_id));

        const pos = await pool.query(
          "SELECT po_id FROM purchase_orders WHERE created_by = ANY($1::int[])",
          [userIds],
        );
        const poIds = pos.rows.map((row) => Number(row.po_id));

        if (userIds.length || productIds.length || reqIds.length) {
          await pool.query(
            `DELETE FROM audit_logs
             WHERE user_id = ANY($1::int[])
                OR entity_id = ANY($2::text[])
                OR entity_id = ANY($3::text[])`,
            [userIds, reqIds.map(String), productIds.map(String)],
          );
        }

        if (reqIds.length) {
          await pool.query(
            "DELETE FROM product_delete_requests WHERE request_id = ANY($1::bigint[])",
            [reqIds],
          );
        }

        if (stocktakeSessionIds.length) {
          await pool.query(
            "DELETE FROM stocktake_session_items WHERE session_id = ANY($1::bigint[])",
            [stocktakeSessionIds],
          );
          await pool.query(
            "DELETE FROM stocktake_sessions WHERE session_id = ANY($1::bigint[])",
            [stocktakeSessionIds],
          );
        }

        if (poIds.length) {
          await pool.query(
            "DELETE FROM purchase_order_items WHERE po_id = ANY($1::int[])",
            [poIds],
          );
          await pool.query(
            "DELETE FROM purchase_orders WHERE po_id = ANY($1::int[])",
            [poIds],
          );
        }

        if (saleIds.length) {
          await pool.query(
            "DELETE FROM sale_return_requests WHERE sale_id = ANY($1::int[])",
            [saleIds],
          );
          await pool.query(
            `DELETE FROM sale_item_lots WHERE sale_item_id IN (
               SELECT item_id FROM sale_items WHERE sale_id = ANY($1::int[])
             )`,
            [saleIds],
          );
          await pool.query(
            "DELETE FROM sale_items WHERE sale_id = ANY($1::int[])",
            [saleIds],
          );
          await pool.query("DELETE FROM sales WHERE sale_id = ANY($1::int[])", [
            saleIds,
          ]);
        }

        if (productIds.length) {
          await pool.query(
            "DELETE FROM stock_movements WHERE product_id = ANY($1::int[])",
            [productIds],
          );
          await pool.query(
            "DELETE FROM inventory_lots WHERE product_id = ANY($1::int[])",
            [productIds],
          );
          await pool.query(
            "DELETE FROM products WHERE product_id = ANY($1::int[])",
            [productIds],
          );
        }

        if (userIds.length) {
          await pool.query("DELETE FROM users WHERE user_id = ANY($1::int[])", [
            userIds,
          ]);
        }

        await pool.query(
          "DELETE FROM roles WHERE role_name = ANY($1::text[])",
          [[invRole]],
        );
      } finally {
        await pool.end();
      }
    }
  },
);
