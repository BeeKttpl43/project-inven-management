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
  process.env.RETURN_TEST_DB ||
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
    body: JSON.stringify({ username, password: "return-integration-test" }),
  });
  const payload = await response.json();
  assert.equal(response.status, 200, payload.message);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "login should set a session cookie");
  return setCookie.split(";")[0];
}

test(
  "return request submission, rejection, approval, FIFO lot restoration, and notifications",
  {
    skip:
      !testDatabase &&
      "Set INTEGRATION_TEST_DB to an isolated *_test database",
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
    const prefix = `itret${suffix}`;
    const roleSuffix = suffix.slice(0, 5);
    const cashierRole = `it_csh_${roleSuffix}`;
    const managerRole = `it_retmgr_${roleSuffix}`;
    const cashierName = `${prefix}_cashier`;
    const managerName = `${prefix}_manager`;
    const secondManagerName = `${prefix}_manager2`;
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
         ($1, false, false, false, true, true, false),
         ($2, true, true, false, true, true, true)
         RETURNING role_name`,
        [cashierRole, managerRole],
      );
      assert.equal(roles.rows.length, 2);

      const passwordHash = await bcrypt.hash("return-integration-test", 4);
      for (const [username, role] of [
        [cashierName, cashierRole],
        [managerName, managerRole],
        [secondManagerName, managerRole],
      ]) {
        const user = await pool.query(
          `INSERT INTO users (username, password_hash, role, first_name, last_name)
           VALUES ($1, $2, $3, 'Test', 'Return') RETURNING user_id`,
          [username, passwordHash, role],
        );
        fixtureUsers.push(user.rows[0].user_id);
      }

      // Product A: 2 lots (Lot 1: 6 @ 10, Lot 2: 4 @ 12), total stock 10, sell price 20
      const prodA = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Integration Pen A', 10, 20, 10, 2) RETURNING product_id`,
          [`${prefix}-PA`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prodA);

      await pool.query(
        `INSERT INTO inventory_lots
         (product_id, quantity_received, quantity_remaining, unit_cost, received_at)
         VALUES
         ($1, 6, 6, 10, NOW() - INTERVAL '2 days'),
         ($1, 4, 4, 12, NOW() - INTERVAL '1 day')`,
        [prodA],
      );

      // Product B: 1 lot (8 @ 5), total stock 8, sell price 15
      const prodB = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Integration Notebook B', 5, 15, 8, 2) RETURNING product_id`,
          [`${prefix}-PB`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prodB);

      await pool.query(
        `INSERT INTO inventory_lots
         (product_id, quantity_received, quantity_remaining, unit_cost, received_at)
         VALUES ($1, 8, 8, 5, NOW() - INTERVAL '1 day')`,
        [prodB],
      );

      const port = await listenOnFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, ["app.js"], {
        cwd: path.resolve(__dirname, ".."),
        env: {
          ...process.env,
          DB_NAME: testDatabase,
          PORT: String(port),
          SESSION_SECRET: "return-integration-test-session",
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

      const cashierCookie = await login(baseUrl, cashierName);
      const managerCookie = await login(baseUrl, managerName);
      const secondManagerCookie = await login(baseUrl, secondManagerName);

      const cashierApi = makeApi(baseUrl, cashierCookie);
      const managerApi = makeApi(baseUrl, managerCookie);
      const secondManagerApi = makeApi(baseUrl, secondManagerCookie);

      let firstSaleId;
      let firstSaleItemAId;
      let firstSaleItemBId;
      let returnRequestId1;

      await t.test(
        "cashier creates POS sale with multi-lot FIFO deduction and submits return request",
        async () => {
          // Cashier buys 7 of Prod A (6 from Lot 1, 1 from Lot 2 -> 3 left in Lot 2), and 3 of Prod B
          const checkoutRes = await cashierApi("/api/checkout", {
            method: "POST",
            body: {
              items: [
                { product_id: prodA, quantity: 7, price: 20 },
                { product_id: prodB, quantity: 3, price: 15 },
              ],
              payment_type: "cash",
              received_amount: 200,
            },
          });
          assert.equal(checkoutRes.status, 200, checkoutRes.body.message);
          firstSaleId = checkoutRes.body.sale.sale_id;
          assert.ok(firstSaleId, "sale_id should be returned");

          // Verify stock deduction
          const stockA = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prodA],
            )
          ).rows[0].current_stock;
          const stockB = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prodB],
            )
          ).rows[0].current_stock;
          assert.equal(Number(stockA), 3);
          assert.equal(Number(stockB), 5);

          // Get sale items
          const saleItems = (
            await pool.query(
              "SELECT item_id, product_id FROM sale_items WHERE sale_id = $1 ORDER BY item_id ASC",
              [firstSaleId],
            )
          ).rows;
          firstSaleItemAId = saleItems.find(
            (i) => i.product_id === prodA,
          ).item_id;
          firstSaleItemBId = saleItems.find(
            (i) => i.product_id === prodB,
          ).item_id;

          // Cashier submits return request for 2 units of Product A
          const requestRes = await cashierApi(
            `/api/sales/${firstSaleId}/return-requests`,
            {
              method: "POST",
              body: {
                items: [{ item_id: firstSaleItemAId, quantity: 2 }],
                reason: "สินค้ามีรอยขีดข่วน",
              },
            },
          );
          assert.equal(requestRes.status, 201, requestRes.body.message);

          // Duplicate pending request for the same sale should return 409
          const duplicateRes = await cashierApi(
            `/api/sales/${firstSaleId}/return-requests`,
            {
              method: "POST",
              body: {
                items: [{ item_id: firstSaleItemAId, quantity: 1 }],
                reason: "ส่งซ้ำ",
              },
            },
          );
          assert.equal(duplicateRes.status, 409);

          // Get request ID from pending list
          const pendingList = await managerApi("/api/sale-return-requests");
          assert.equal(pendingList.status, 200);
          const found = pendingList.body.find(
            (r) => r.sale_id === firstSaleId && r.status === "pending",
          );
          assert.ok(found, "Pending return request should be visible to manager");
          returnRequestId1 = found.request_id;

          // Cashier trying to approve should be forbidden (403)
          const unauthorizedApprove = await cashierApi(
            `/api/sale-return-requests/${returnRequestId1}/approve`,
            { method: "POST" },
          );
          assert.equal(unauthorizedApprove.status, 403);
        },
      );

      await t.test(
        "manager rejection preserves stock and notifies cashier with note",
        async () => {
          const rejectRes = await managerApi(
            `/api/sale-return-requests/${returnRequestId1}/reject`,
            {
              method: "POST",
              body: { note: "สินค้ามีรอยแกะซีล ไม่อยู่ในเงื่อนไขการรับประกัน" },
            },
          );
          assert.equal(rejectRes.status, 200, rejectRes.body.message);

          // Stock of Product A should still be 3
          const stockA = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prodA],
            )
          ).rows[0].current_stock;
          assert.equal(Number(stockA), 3);

          // Cashier checks notifications
          const notifRes = await cashierApi("/api/my-return-notifications");
          assert.equal(notifRes.status, 200);
          const myNotif = notifRes.body.find(
            (n) => n.request_id === returnRequestId1,
          );
          assert.ok(myNotif, "Cashier should receive rejection notification");
          assert.equal(myNotif.status, "rejected");
          assert.equal(
            myNotif.decision_note,
            "สินค้ามีรอยแกะซีล ไม่อยู่ในเงื่อนไขการรับประกัน",
          );

          // Cashier acknowledges notification
          const ackRes = await cashierApi(
            `/api/my-return-notifications/${returnRequestId1}/read`,
            { method: "POST" },
          );
          assert.equal(ackRes.status, 200);

          // Notification should now be cleared
          const afterAck = await cashierApi("/api/my-return-notifications");
          assert.ok(!afterAck.body.some((n) => n.request_id === returnRequestId1));
        },
      );

      let returnRequestId2;
      await t.test(
        "manager approval restores FIFO lots, current stock, updates sale header and notifies cashier",
        async () => {
          // Cashier submits new return request for 3 units of Product A
          const requestRes = await cashierApi(
            `/api/sales/${firstSaleId}/return-requests`,
            {
              method: "POST",
              body: {
                items: [{ item_id: firstSaleItemAId, quantity: 3 }],
                reason: "ลูกค้าซื้อผิดขนาด ขอคืน",
              },
            },
          );
          assert.equal(requestRes.status, 201, requestRes.body.message);

          const pendingList = await managerApi("/api/sale-return-requests");
          const found = pendingList.body.find(
            (r) => r.sale_id === firstSaleId && r.status === "pending",
          );
          assert.ok(found, "Second return request should be pending");
          returnRequestId2 = found.request_id;

          // Manager approves
          const approveRes = await managerApi(
            `/api/sale-return-requests/${returnRequestId2}/approve`,
            { method: "POST" },
          );
          assert.equal(approveRes.status, 200, approveRes.body.message);

          // Stock of Product A should increase from 3 back to 6 (3 + 3)
          const stockA = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prodA],
            )
          ).rows[0].current_stock;
          assert.equal(Number(stockA), 6);

          // Lot quantities check:
          // Product A lots initially: Lot 1 (6), Lot 2 (4)
          // Sold 7: Lot 1 had 6 deducted (0 left), Lot 2 had 1 deducted (3 left)
          // Returned 3: Restores 1 to Lot 2 (becomes 4) and 2 to Lot 1 (becomes 2)
          // Sum of remaining in lots = 2 + 4 = 6
          const lotsA = (
            await pool.query(
              "SELECT lot_id, quantity_remaining FROM inventory_lots WHERE product_id = $1 ORDER BY received_at ASC",
              [prodA],
            )
          ).rows;
          const totalLotsA = lotsA.reduce(
            (sum, l) => sum + Number(l.quantity_remaining),
            0,
          );
          assert.equal(totalLotsA, 6);

          // Sale header check: status is partially_returned, returned_amount = 3 * 20 = 60
          const saleHeader = (
            await pool.query(
              "SELECT status, total_amount, returned_amount FROM sales WHERE sale_id = $1",
              [firstSaleId],
            )
          ).rows[0];
          assert.equal(saleHeader.status, "partially_returned");
          assert.equal(Number(saleHeader.returned_amount), 60);

          // Cashier gets approved notification
          const notifRes = await cashierApi("/api/my-return-notifications");
          const myNotif = notifRes.body.find(
            (n) => n.request_id === returnRequestId2,
          );
          assert.ok(myNotif, "Cashier should receive approved notification");
          assert.equal(myNotif.status, "approved");

          // Read notification
          await cashierApi(
            `/api/my-return-notifications/${returnRequestId2}/read`,
            { method: "POST" },
          );
        },
      );

      await t.test(
        "manager cannot approve own return request but another manager can",
        async () => {
          // Manager performs checkout
          const mgrSale = await managerApi("/api/checkout", {
            method: "POST",
            body: {
              items: [{ product_id: prodB, quantity: 2, price: 15 }],
              payment_type: "cash",
              received_amount: 50,
            },
          });
          assert.equal(mgrSale.status, 200, mgrSale.body.message);
          const mgrSaleId = mgrSale.body.sale.sale_id;

          const saleItems = (
            await pool.query(
              "SELECT item_id FROM sale_items WHERE sale_id = $1",
              [mgrSaleId],
            )
          ).rows;
          const itemIdB = saleItems[0].item_id;

          // Manager submits return request
          const reqRes = await managerApi(
            `/api/sales/${mgrSaleId}/return-requests`,
            {
              method: "POST",
              body: {
                items: [{ item_id: itemIdB, quantity: 1 }],
                reason: "ส่งทดสอบ Self-approval",
              },
            },
          );
          assert.equal(reqRes.status, 201);

          const pendingList = await managerApi("/api/sale-return-requests");
          const found = pendingList.body.find((r) => r.sale_id === mgrSaleId);
          assert.ok(found);

          // Manager attempts to self-approve -> should fail
          const selfApprove = await managerApi(
            `/api/sale-return-requests/${found.request_id}/approve`,
            { method: "POST" },
          );
          assert.equal(selfApprove.status, 400);
          assert.match(
            selfApprove.body.message,
            /ผู้ส่งคำขอไม่สามารถอนุมัติคำขอของตัวเองได้/,
          );

          // Second manager approves -> should succeed
          const otherApprove = await secondManagerApi(
            `/api/sale-return-requests/${found.request_id}/approve`,
            { method: "POST" },
          );
          assert.equal(otherApprove.status, 200, otherApprove.body.message);
        },
      );

      await t.test(
        "approval routes returns to normal, damaged, and discarded stock and damaged items sell at their reduced price",
        async () => {
          const dispositionProducts = [];
          for (const [code, name] of [
            ["PC", "Integration Return Normal"],
            ["PD", "Integration Return Damaged"],
            ["PE", "Integration Return Discard"],
          ]) {
            const product = await pool.query(
              `INSERT INTO products
               (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
               VALUES ($1, $2, 5, 15, 5, 1) RETURNING product_id`,
              [`${prefix}-${code}`, name],
            );
            const productId = product.rows[0].product_id;
            fixtureProducts.push(productId);
            dispositionProducts.push({ productId, name });
            await pool.query(
              `INSERT INTO inventory_lots
               (product_id, quantity_received, quantity_remaining, unit_cost)
               VALUES ($1, 5, 5, 5)`,
              [productId],
            );
          }

          const checkout = await cashierApi("/api/checkout", {
            method: "POST",
            body: {
              items: dispositionProducts.map(({ productId }) => ({
                product_id: productId,
                quantity: 1,
                price: 15,
              })),
              payment_type: "cash",
              received_amount: 50,
            },
          });
          assert.equal(checkout.status, 200, checkout.body.message);
          const saleId = checkout.body.sale.sale_id;
          const saleItems = (
            await pool.query(
              "SELECT item_id, product_id FROM sale_items WHERE sale_id = $1 ORDER BY product_id",
              [saleId],
            )
          ).rows;
          const request = await cashierApi(
            `/api/sales/${saleId}/return-requests`,
            {
              method: "POST",
              body: {
                items: saleItems.map(({ item_id }) => ({
                  item_id,
                  quantity: 1,
                })),
                reason: "ทดสอบแยกผลตรวจสภาพ",
              },
            },
          );
          assert.equal(request.status, 201, request.body.message);

          const dispositions = saleItems.map((item) => ({
            item_id: item.item_id,
            condition:
              item.product_id === dispositionProducts[0].productId
                ? "normal"
                : item.product_id === dispositionProducts[1].productId
                  ? "damaged"
                  : "discard",
            ...(item.product_id === dispositionProducts[1].productId
              ? { sell_price: 8 }
              : {}),
          }));
          const approval = await managerApi(
            `/api/sale-return-requests/${request.body.request_id}/approve`,
            { method: "POST", body: { dispositions } },
          );
          assert.equal(approval.status, 200, approval.body.message);

          const stocks = await pool.query(
            `SELECT p.product_id, p.current_stock,
                    COALESCE(SUM(l.quantity_remaining)
                      FILTER (WHERE l.stock_condition = 'normal'), 0)::int AS normal_stock,
                    COALESCE(SUM(l.quantity_remaining)
                      FILTER (WHERE l.stock_condition = 'damaged'), 0)::int AS damaged_stock
             FROM products p
             LEFT JOIN inventory_lots l ON l.product_id = p.product_id
             WHERE p.product_id = ANY($1::int[])
             GROUP BY p.product_id, p.current_stock`,
            [dispositionProducts.map(({ productId }) => productId)],
          );
          const stockByProduct = new Map(
            stocks.rows.map((row) => [row.product_id, row]),
          );
          assert.equal(
            Number(stockByProduct.get(dispositionProducts[0].productId).current_stock),
            5,
          );
          assert.equal(
            Number(stockByProduct.get(dispositionProducts[0].productId).normal_stock),
            5,
          );
          assert.equal(
            Number(stockByProduct.get(dispositionProducts[1].productId).current_stock),
            4,
          );
          assert.equal(
            Number(stockByProduct.get(dispositionProducts[1].productId).damaged_stock),
            1,
          );
          assert.equal(
            Number(stockByProduct.get(dispositionProducts[2].productId).current_stock),
            4,
          );
          assert.equal(
            Number(stockByProduct.get(dispositionProducts[2].productId).normal_stock),
            4,
          );

          const products = await cashierApi("/api/products");
          const damagedOffer = products.body
            .find(
              (product) =>
                product.product_id === dispositionProducts[1].productId,
            )
            .damaged_offers.find((offer) => Number(offer.sell_price) === 8);
          assert.equal(Number(damagedOffer.quantity), 1);
          const damagedSale = await cashierApi("/api/checkout", {
            method: "POST",
            body: {
              items: [
                {
                  product_id: dispositionProducts[1].productId,
                  quantity: 1,
                  stock_condition: "damaged",
                  sell_price: 8,
                },
              ],
              payment_type: "cash",
              received_amount: 8,
            },
          });
          assert.equal(damagedSale.status, 200, damagedSale.body.message);
          const afterDamagedSale = await pool.query(
            `SELECT p.current_stock,
                    COALESCE(SUM(l.quantity_remaining), 0)::int AS damaged_stock
             FROM products p
             LEFT JOIN inventory_lots l
               ON l.product_id = p.product_id AND l.stock_condition = 'damaged'
             WHERE p.product_id = $1
             GROUP BY p.product_id, p.current_stock`,
            [dispositionProducts[1].productId],
          );
          assert.equal(Number(afterDamagedSale.rows[0].current_stock), 4);
          assert.equal(Number(afterDamagedSale.rows[0].damaged_stock), 0);

          const notification = await cashierApi(
            "/api/my-return-notifications",
          );
          const approvedNotification = notification.body.find(
            (entry) => entry.request_id === request.body.request_id,
          );
          assert.equal(
            approvedNotification.decision_details.dispositions.length,
            3,
          );
        },
      );

      // Verify no mismatch across all fixture products
      const mismatches = await pool.query(
        `SELECT p.product_id, p.current_stock,
                COALESCE(SUM(l.quantity_remaining)
                  FILTER (WHERE l.stock_condition = 'normal'), 0) AS lot_sum
         FROM products p
         LEFT JOIN inventory_lots l ON l.product_id = p.product_id
         WHERE p.product_id = ANY($1::int[])
         GROUP BY p.product_id, p.current_stock
         HAVING p.current_stock <> COALESCE(SUM(l.quantity_remaining)
           FILTER (WHERE l.stock_condition = 'normal'), 0)`,
        [fixtureProducts],
      );
      assert.equal(mismatches.rows.length, 0, "No inventory lot mismatch should exist");

      // Verify audit logs were written
      const auditActions = (
        await pool.query(
          `SELECT action FROM audit_logs WHERE user_id = ANY($1::int[]) ORDER BY log_id ASC`,
          [fixtureUsers],
        )
      ).rows.map((r) => r.action);
      assert.ok(auditActions.includes("sale.return_requested"));
      assert.ok(auditActions.includes("sale.return_rejected"));
      assert.ok(auditActions.includes("sale.return_approved"));
    } finally {
      await stopServer(child);
      try {
        const users = await pool.query(
          "SELECT user_id FROM users WHERE username LIKE $1",
          [`${prefix}%`],
        );
        const userIds = users.rows.map((row) => Number(row.user_id));
        const products = await pool.query(
          "SELECT product_id FROM products WHERE sku LIKE $1",
          [`${prefix}-%`],
        );
        const productIds = products.rows.map((row) => Number(row.product_id));

        const sales = await pool.query(
          "SELECT sale_id FROM sales WHERE user_id = ANY($1::int[])",
          [userIds],
        );
        const saleIds = sales.rows.map((row) => Number(row.sale_id));

        if (userIds.length || productIds.length || saleIds.length) {
          await pool.query(
            `DELETE FROM audit_logs
             WHERE user_id = ANY($1::int[])
                OR entity_id = ANY($2::text[])
                OR entity_id = ANY($3::text[])`,
            [userIds, saleIds.map(String), productIds.map(String)],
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
          await pool.query(
            "DELETE FROM users WHERE user_id = ANY($1::int[])",
            [userIds],
          );
        }
        await pool.query(
          "DELETE FROM roles WHERE role_name = ANY($1::text[])",
          [[cashierRole, managerRole]],
        );
      } finally {
        await pool.end();
      }
    }
  },
);
