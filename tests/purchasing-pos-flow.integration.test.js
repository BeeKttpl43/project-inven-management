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
  process.env.PURCHASING_TEST_DB ||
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

async function waitForSidebarRefresh(reader) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Sidebar refresh event was not received")),
      3000,
    );
  });
  try {
    const result = await Promise.race([reader.read(), timeout]);
    assert.equal(result.done, false, "sidebar event stream should stay open");
    assert.match(
      new TextDecoder().decode(result.value),
      /event: sidebar-refresh/,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function login(baseUrl, username) {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      password: "purchasing-pos-integration-test",
    }),
  });
  const payload = await response.json();
  assert.equal(response.status, 200, payload.message);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "login should set a session cookie");
  return setCookie.split(";")[0];
}

test(
  "purchasing, receiving FIFO lots, POS checkout with multi-lot deduction, and bill cancellation",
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
    const prefix = `itpos${suffix}`;
    const roleSuffix = suffix.slice(0, 5);
    const cashierRole = `it_csh_${roleSuffix}`;
    const managerRole = `it_mgr_${roleSuffix}`;
    const cashierName = `${prefix}_cashier`;
    const managerName = `${prefix}_manager`;
    const fixtureUsers = [];
    const fixtureProducts = [];
    const fixtureSuppliers = [];
    let child;
    let sidebarEventReader;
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

      const passwordHash = await bcrypt.hash(
        "purchasing-pos-integration-test",
        4,
      );
      for (const [username, role] of [
        [cashierName, cashierRole],
        [managerName, managerRole],
      ]) {
        const user = await pool.query(
          `INSERT INTO users (username, password_hash, role, first_name, last_name)
           VALUES ($1, $2, $3, 'Test', 'PosFlow') RETURNING user_id`,
          [username, passwordHash, role],
        );
        fixtureUsers.push(user.rows[0].user_id);
      }

      // Create test products with 0 initial stock
      const prod1 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Flow Test Stapler', 0, 45, 0, 5) RETURNING product_id`,
          [`${prefix}-STP`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod1);

      const prod2 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Partial Receive Test Product', 0, 50, 0, 5) RETURNING product_id`,
          [`${prefix}-PRT`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod2);

      const prod3 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Supplier Multi-line Test A', 0, 40, 0, 5)
           RETURNING product_id`,
          [`${prefix}-MLA`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod3);
      const prod4 = (
        await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, 'Supplier Multi-line Test B', 0, 55, 0, 5)
           RETURNING product_id`,
          [`${prefix}-MLB`],
        )
      ).rows[0].product_id;
      fixtureProducts.push(prod4);

      const port = await listenOnFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, ["app.js"], {
        cwd: path.resolve(__dirname, ".."),
        env: {
          ...process.env,
          DB_NAME: testDatabase,
          PORT: String(port),
          SESSION_SECRET: "purchasing-pos-integration-test-session",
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

      const publicSettingsResponse = await fetch(
        `${baseUrl}/api/public-settings`,
      );
      assert.equal(publicSettingsResponse.status, 200);
      const publicSettings = await publicSettingsResponse.json();
      assert.deepEqual(Object.keys(publicSettings), ["shop_name"]);
      assert.equal(typeof publicSettings.shop_name, "string");

      const cashierCookie = await login(baseUrl, cashierName);
      const managerCookie = await login(baseUrl, managerName);

      const cashierApi = makeApi(baseUrl, cashierCookie);
      const managerApi = makeApi(baseUrl, managerCookie);
      const sidebarEventResponse = await fetch(
        `${baseUrl}/api/sidebar-events`,
        {
          headers: { Cookie: cashierCookie },
        },
      );
      assert.equal(sidebarEventResponse.status, 200);
      sidebarEventReader = sidebarEventResponse.body.getReader();

      let poId1;
      let poId2;

      await t.test(
        "profile avatar is saved per user and image uploads are validated",
        async () => {
          const emojiResult = await managerApi("/api/me/avatar", {
            method: "PUT",
            body: { emoji: "🚀" },
          });
          assert.equal(emojiResult.status, 200);
          assert.equal(emojiResult.body.avatar_emoji, "🚀");

          const profileWithEmoji = await managerApi("/api/me");
          assert.equal(profileWithEmoji.body.user.avatar_emoji, "🚀");
          assert.equal(profileWithEmoji.body.user.has_avatar, false);

          const png = Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/eWQAAAAASUVORK5CYII=",
            "base64",
          );
          const uploadResponse = await fetch(`${baseUrl}/api/me/avatar/image`, {
            method: "PUT",
            headers: {
              Cookie: managerCookie,
              "Content-Type": "image/png",
            },
            body: png,
          });
          assert.equal(uploadResponse.status, 200);

          const profileWithImage = await managerApi("/api/me");
          assert.equal(profileWithImage.body.user.avatar_emoji, null);
          assert.equal(profileWithImage.body.user.has_avatar, true);
          const imageResponse = await fetch(`${baseUrl}/api/me/avatar`, {
            headers: { Cookie: managerCookie },
          });
          assert.equal(imageResponse.status, 200);
          assert.equal(imageResponse.headers.get("content-type"), "image/png");
          assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), png);

          const otherUserImage = await fetch(`${baseUrl}/api/me/avatar`, {
            headers: { Cookie: cashierCookie },
          });
          assert.equal(otherUserImage.status, 404);

          const invalidImage = await fetch(`${baseUrl}/api/me/avatar/image`, {
            method: "PUT",
            headers: {
              Cookie: managerCookie,
              "Content-Type": "image/png",
            },
            body: Buffer.from("not a png"),
          });
          assert.equal(invalidImage.status, 400);

          const oversizedImage = await fetch(`${baseUrl}/api/me/avatar/image`, {
            method: "PUT",
            headers: {
              Cookie: managerCookie,
              "Content-Type": "image/png",
            },
            body: Buffer.alloc(512 * 1024 + 1),
          });
          assert.equal(oversizedImage.status, 413);

          const resetResult = await managerApi("/api/me/avatar", {
            method: "DELETE",
          });
          assert.equal(resetResult.status, 200);
          assert.equal(resetResult.body.has_avatar, false);
        },
      );

      await t.test(
        "product images are restricted to managers and served separately from product data",
        async () => {
          const png = Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/eWQAAAAASUVORK5CYII=",
            "base64",
          );
          const uploadResponse = await fetch(
            `${baseUrl}/api/products/${prod1}/image`,
            {
              method: "PUT",
              headers: {
                Cookie: managerCookie,
                "Content-Type": "image/png",
              },
              body: png,
            },
          );
          const uploadPayload = await uploadResponse.json();
          assert.equal(
            uploadResponse.status,
            200,
            uploadPayload.message || JSON.stringify(uploadPayload),
          );
          assert.deepEqual(uploadPayload, { has_image: true });

          const products = await managerApi("/api/products");
          const product = products.body.find(
            (item) => Number(item.product_id) === Number(prod1),
          );
          assert.equal(product.has_image, true);
          assert.ok(product.image_updated_at);
          assert.equal(Object.hasOwn(product, "image"), false);

          const imageResponse = await fetch(
            `${baseUrl}/api/products/${prod1}/image`,
            { headers: { Cookie: cashierCookie } },
          );
          assert.equal(imageResponse.status, 200);
          assert.equal(imageResponse.headers.get("content-type"), "image/png");
          assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), png);

          const cashierUpload = await fetch(
            `${baseUrl}/api/products/${prod1}/image`,
            {
              method: "PUT",
              headers: {
                Cookie: cashierCookie,
                "Content-Type": "image/png",
              },
              body: png,
            },
          );
          assert.equal(cashierUpload.status, 403);

          const invalidImage = await fetch(
            `${baseUrl}/api/products/${prod1}/image`,
            {
              method: "PUT",
              headers: {
                Cookie: managerCookie,
                "Content-Type": "image/png",
              },
              body: Buffer.from("not a png"),
            },
          );
          assert.equal(invalidImage.status, 400);

          const oversizedImage = await fetch(
            `${baseUrl}/api/products/${prod1}/image`,
            {
              method: "PUT",
              headers: {
                Cookie: managerCookie,
                "Content-Type": "image/png",
              },
              body: Buffer.alloc(2 * 1024 * 1024 + 1),
            },
          );
          assert.equal(oversizedImage.status, 413);

          const removeResponse = await managerApi(
            `/api/products/${prod1}/image`,
            { method: "DELETE" },
          );
          assert.equal(removeResponse.status, 200);
          const missingImage = await fetch(
            `${baseUrl}/api/products/${prod1}/image`,
            { headers: { Cookie: managerCookie } },
          );
          assert.equal(missingImage.status, 404);
        },
      );

      await t.test(
        "creating purchase order does not increase stock until explicitly received",
        async () => {
          // Manager creates PO 1: 10 units @ 20.00 baht
          const poRes = await managerApi("/api/purchase-orders", {
            method: "POST",
            body: {
              product_id: prod1,
              quantity: 10,
              unit_cost: 20,
              shipping_cost: 12,
              supplier_name: `Supplier Alpha ${suffix}`,
              document_no: `INV-${prefix}-001`,
            },
          });
          assert.equal(poRes.status, 201, poRes.body.message);
          poId1 = poRes.body.order.po_id;
          assert.ok(poId1);
          assert.equal(Number(poRes.body.order.shipping_cost), 12);
          await waitForSidebarRefresh(sidebarEventReader);
          await sidebarEventReader.cancel();
          sidebarEventReader = null;

          // Verify stock is still 0
          const stockBefore = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prod1],
            )
          ).rows[0].current_stock;
          assert.equal(Number(stockBefore), 0);

          // Verify supplier listing reflects order
          const supList = await managerApi("/api/suppliers");
          assert.equal(supList.status, 200);
          const sup = supList.body.find(
            (s) => s.supplier_name === `Supplier Alpha ${suffix}`,
          );
          assert.ok(sup);
          assert.equal(Number(sup.order_count), 1);
        },
      );

      await t.test(
        "receiving purchase order creates FIFO lot, updates stock, and logs stock movement",
        async () => {
          // Manager receives PO 1
          const receiveRes = await managerApi(
            `/api/purchase-orders/${poId1}/receive`,
            { method: "POST" },
          );
          assert.equal(receiveRes.status, 200, receiveRes.body.message);

          // Product current_stock should now be 10
          const productRow = (
            await pool.query(
              "SELECT current_stock, cost_price FROM products WHERE product_id = $1",
              [prod1],
            )
          ).rows[0];
          assert.equal(Number(productRow.current_stock), 10);
          assert.equal(Number(productRow.cost_price), 21.2);

          // Inventory lot check
          const lots = (
            await pool.query(
              "SELECT lot_id, quantity_received, quantity_remaining, unit_cost FROM inventory_lots WHERE product_id = $1",
              [prod1],
            )
          ).rows;
          assert.equal(lots.length, 1);
          assert.equal(Number(lots[0].quantity_remaining), 10);
          assert.equal(Number(lots[0].unit_cost), 21.2);

          const inventoryValue = await managerApi("/api/inventory/value");
          assert.equal(inventoryValue.status, 200);
          assert.equal(
            Number(inventoryValue.body.current_inventory_value),
            212,
          );
          const deniedInventoryValue = await cashierApi("/api/inventory/value");
          assert.equal(deniedInventoryValue.status, 403);

          const financialOverview = await managerApi(
            "/api/reports/financial-overview",
          );
          assert.equal(financialOverview.status, 200);
          assert.equal(
            Number(financialOverview.body.total_purchasing_cost),
            212,
          );

          // Cannot receive already received PO
          const dupReceive = await managerApi(
            `/api/purchase-orders/${poId1}/receive`,
            { method: "POST" },
          );
          assert.equal(dupReceive.status, 404);

          // Receive a second PO with different cost: 15 units @ 25.00 baht
          const po2Res = await managerApi("/api/purchase-orders", {
            method: "POST",
            body: {
              product_id: prod1,
              quantity: 15,
              unit_cost: 25,
              supplier_name: `Supplier Alpha ${suffix}`,
              document_no: `INV-${prefix}-002`,
            },
          });
          poId2 = po2Res.body.order.po_id;
          await managerApi(`/api/purchase-orders/${poId2}/receive`, {
            method: "POST",
          });

          // Total stock is now 25 (10 + 15)
          const stockTotal = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prod1],
            )
          ).rows[0].current_stock;
          assert.equal(Number(stockTotal), 25);
        },
      );

      await t.test(
        "partial receiving updates status to partially_received until remaining items are received or closed",
        async () => {
          // Create PO 3 for partial receive test
          const po3Res = await managerApi("/api/purchase-orders", {
            method: "POST",
            body: {
              product_id: prod2,
              quantity: 10,
              unit_cost: 25,
              supplier_name: `Supplier Alpha ${suffix}`,
              document_no: `INV-${prefix}-003`,
            },
          });
          assert.equal(po3Res.status, 201);
          const poId3 = po3Res.body.order.po_id;

          // Receive partially: 4 units
          const partialRes = await managerApi(
            `/api/purchase-orders/${poId3}/receive`,
            {
              method: "POST",
              body: { receive_quantity: 4 },
            },
          );
          assert.equal(partialRes.status, 200);
          assert.equal(partialRes.body.status, "partially_received");

          const po3Status = (
            await pool.query(
              "SELECT status FROM purchase_orders WHERE po_id = $1",
              [poId3],
            )
          ).rows[0].status;
          assert.equal(po3Status, "partially_received");

          // Cancel remaining
          const cancelRemRes = await managerApi(
            `/api/purchase-orders/${poId3}/cancel-remaining`,
            {
              method: "POST",
            },
          );
          assert.equal(cancelRemRes.status, 200);

          const po3FinalStatus = (
            await pool.query(
              "SELECT status FROM purchase_orders WHERE po_id = $1",
              [poId3],
            )
          ).rows[0].status;
          assert.equal(po3FinalStatus, "received");
        },
      );

      await t.test(
        "supplier catalog pricing and multi-line purchase orders receive each product quantity independently",
        async () => {
          const supplierName = `Multi-line Supplier ${suffix}`;
          const supplierRes = await managerApi("/api/suppliers", {
            method: "POST",
            body: {
              supplier_name: supplierName,
              contact_name: "Procurement Test",
              phone: "0000000000",
              email: "procurement@example.test",
            },
          });
          assert.equal(supplierRes.status, 201, supplierRes.body.message);
          const supplierId = supplierRes.body.supplier.supplier_id;
          fixtureSuppliers.push(supplierId);

          const priceA = await managerApi(
            `/api/suppliers/${supplierId}/products/${prod3}`,
            {
              method: "PUT",
              body: {
                supplier_sku: "VEND-A",
                unit_cost: 10,
                min_order_quantity: 2,
                lead_time_days: 4,
              },
            },
          );
          assert.equal(priceA.status, 200, priceA.body.message);
          const priceB = await managerApi(
            `/api/suppliers/${supplierId}/products/${prod4}`,
            {
              method: "PUT",
              body: {
                supplier_sku: "VEND-B",
                unit_cost: 20,
                min_order_quantity: 3,
                lead_time_days: 7,
              },
            },
          );
          assert.equal(priceB.status, 200, priceB.body.message);

          const offers = await managerApi(
            `/api/suppliers/${supplierId}/products`,
          );
          assert.equal(offers.status, 200);
          assert.equal(
            Number(offers.body.find((item) => item.product_id === prod3).unit_cost),
            10,
          );
          const productOffers = await managerApi(
            `/api/products/${prod3}/supplier-offers`,
          );
          assert.equal(productOffers.status, 200);
          const productOffer = productOffers.body.find(
            (item) => Number(item.supplier_id) === Number(supplierId),
          );
          assert.equal(Number(productOffer.unit_cost), 10);
          assert.equal(productOffer.price_source, "catalog");
          assert.ok(
            productOffers.body.find(
              (item) => Number(item.supplier_id) === Number(supplierId),
            ),
          );

          const belowMinimum = await managerApi("/api/purchase-orders", {
            method: "POST",
            body: {
              supplier_id: supplierId,
              items: [
                { product_id: prod3, quantity: 1, unit_cost: 10 },
                { product_id: prod4, quantity: 3, unit_cost: 20 },
              ],
            },
          });
          assert.equal(belowMinimum.status, 400);

          const orderRes = await managerApi("/api/purchase-orders", {
            method: "POST",
            body: {
              supplier_id: supplierId,
              document_no: `ML-${prefix}`,
              shipping_cost: 13,
              items: [
                { product_id: prod3, quantity: 5, unit_cost: 10 },
                { product_id: prod4, quantity: 6, unit_cost: 20 },
              ],
            },
          });
          assert.equal(orderRes.status, 201, orderRes.body.message);
          const multiOrderId = orderRes.body.order.po_id;
          const unchangedStocks = await pool.query(
            "SELECT product_id, current_stock FROM products WHERE product_id = ANY($1::int[])",
            [[prod3, prod4]],
          );
          assert.deepEqual(
            unchangedStocks.rows.map((row) => Number(row.current_stock)),
            [0, 0],
          );

          const pending = await managerApi("/api/purchase-orders");
          const orderLines = pending.body.filter(
            (item) => Number(item.po_id) === Number(multiOrderId),
          );
          assert.equal(orderLines.length, 2);
          const lineA = orderLines.find(
            (item) => Number(item.product_id) === prod3,
          );
          const lineB = orderLines.find(
            (item) => Number(item.product_id) === prod4,
          );
          assert.ok(lineA?.po_item_id);
          assert.ok(lineB?.po_item_id);

          const partialReceive = await managerApi(
            `/api/purchase-orders/${multiOrderId}/receive`,
            {
              method: "POST",
              body: {
                receive_items: [
                  { po_item_id: lineA.po_item_id, receive_quantity: 2 },
                  { po_item_id: lineB.po_item_id, receive_quantity: 3 },
                ],
              },
            },
          );
          assert.equal(partialReceive.status, 200, partialReceive.body.message);
          assert.equal(partialReceive.body.status, "partially_received");
          const partialStocks = await pool.query(
            "SELECT product_id, current_stock FROM products WHERE product_id = ANY($1::int[]) ORDER BY product_id",
            [[prod3, prod4]],
          );
          assert.deepEqual(
            partialStocks.rows.map((row) => Number(row.current_stock)),
            [2, 3],
          );

          const completeReceive = await managerApi(
            `/api/purchase-orders/${multiOrderId}/receive`,
            { method: "POST" },
          );
          assert.equal(completeReceive.status, 200, completeReceive.body.message);
          assert.equal(completeReceive.body.status, "received");
          const finalLots = await pool.query(
            `SELECT product_id, SUM(quantity_received)::int AS quantity,
              MAX(unit_cost)::numeric AS unit_cost
             FROM inventory_lots
             WHERE product_id = ANY($1::int[])
             GROUP BY product_id ORDER BY product_id`,
            [[prod3, prod4]],
          );
          assert.deepEqual(
            finalLots.rows.map((row) => [
              Number(row.quantity),
              Number(row.unit_cost),
            ]),
            [
              [5, 11.18],
              [6, 21.18],
            ],
          );
        },
      );

      let saleId1;
      await t.test(
        "pos sale forbids overselling and deducts from oldest lot first (FIFO)",
        async () => {
          // Attempt overselling: try to buy 30 units when only 25 in stock
          const oversellRes = await cashierApi("/api/checkout", {
            method: "POST",
            body: {
              items: [{ product_id: prod1, quantity: 30, price: 45 }],
              payment_type: "cash",
              received_amount: 1500,
            },
          });
          assert.equal(oversellRes.status, 400);

          // Cashier buys 18 units: should consume 10 from Lot 1 (@20) and 8 from Lot 2 (@25)
          const checkoutRes = await cashierApi("/api/checkout", {
            method: "POST",
            body: {
              items: [{ product_id: prod1, quantity: 18, price: 45 }],
              payment_type: "cash",
              received_amount: 1000,
            },
          });
          assert.equal(checkoutRes.status, 200, checkoutRes.body.message);
          saleId1 = checkoutRes.body.sale.sale_id;

          // Product current stock should now be 7 (25 - 18)
          const stockAfterSale = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prod1],
            )
          ).rows[0].current_stock;
          assert.equal(Number(stockAfterSale), 7);

          // Lot quantities: Lot 1 should have 0 remaining, Lot 2 should have 7 remaining (15 - 8)
          const lots = (
            await pool.query(
              "SELECT unit_cost, quantity_remaining FROM inventory_lots WHERE product_id = $1 ORDER BY lot_id ASC",
              [prod1],
            )
          ).rows;
          assert.equal(Number(lots[0].quantity_remaining), 0);
          assert.equal(Number(lots[1].quantity_remaining), 7);

          // Check sale_item_lots breakdown
          const allocations = (
            await pool.query(
              `SELECT sil.quantity, sil.unit_cost
               FROM sale_item_lots sil
               JOIN sale_items si ON si.item_id = sil.sale_item_id
               WHERE si.sale_id = $1
               ORDER BY sil.sale_item_lot_id ASC`,
              [saleId1],
            )
          ).rows;
          assert.equal(allocations.length, 2);
          assert.equal(Number(allocations[0].quantity), 10);
          assert.equal(Number(allocations[0].unit_cost), 21.2);
          assert.equal(Number(allocations[1].quantity), 8);
          assert.equal(Number(allocations[1].unit_cost), 25);
        },
      );

      await t.test(
        "cancelling sale bill restores FIFO lots and product stock accurately",
        async () => {
          // Cashier cannot cancel sale
          const cashierCancel = await cashierApi(
            `/api/sales/${saleId1}/cancel`,
            { method: "POST" },
          );
          assert.equal(cashierCancel.status, 403);

          // Manager cancels sale bill
          const cancelRes = await managerApi(`/api/sales/${saleId1}/cancel`, {
            method: "POST",
          });
          assert.equal(cancelRes.status, 200, cancelRes.body.message);

          // Sale status becomes cancelled
          const saleRow = (
            await pool.query("SELECT status FROM sales WHERE sale_id = $1", [
              saleId1,
            ])
          ).rows[0];
          assert.equal(saleRow.status, "cancelled");

          // Product current stock is restored to 25
          const restoredStock = (
            await pool.query(
              "SELECT current_stock FROM products WHERE product_id = $1",
              [prod1],
            )
          ).rows[0].current_stock;
          assert.equal(Number(restoredStock), 25);

          // Lots restored: Lot 1 back to 10, Lot 2 back to 15
          const lots = (
            await pool.query(
              "SELECT unit_cost, quantity_remaining FROM inventory_lots WHERE product_id = $1 ORDER BY lot_id ASC",
              [prod1],
            )
          ).rows;
          assert.equal(Number(lots[0].quantity_remaining), 10);
          assert.equal(Number(lots[1].quantity_remaining), 15);

          // Cannot cancel already cancelled sale
          const dupCancel = await managerApi(`/api/sales/${saleId1}/cancel`, {
            method: "POST",
          });
          assert.equal(dupCancel.status, 409);
        },
      );

      await t.test(
        "stock movement report returns before/after balances and product/date filters",
        async () => {
          const allMovements = await managerApi(
            `/api/stock-movements?product_id=${prod1}&limit=20`,
          );
          assert.equal(allMovements.status, 200);
          assert.equal(allMovements.body.length, 4);

          const chronologicalMovements = [...allMovements.body].reverse();
          assert.deepEqual(
            chronologicalMovements.map((movement) => [
              Number(movement.previous_stock),
              Number(movement.movement_delta),
              Number(movement.current_stock),
            ]),
            [
              [0, 10, 10],
              [10, 15, 25],
              [25, -18, 7],
              [7, 18, 25],
            ],
          );

          const movementDates = await pool.query(
            `SELECT MIN(created_at)::date::text AS from_date,
                    MAX(created_at)::date::text AS to_date
             FROM stock_movements WHERE product_id = $1`,
            [prod1],
          );
          const { from_date: fromDate, to_date: toDate } =
            movementDates.rows[0];
          const filteredMovements = await managerApi(
            `/api/stock-movements?product_id=${prod1}&from_date=${fromDate}&to_date=${toDate}&limit=20`,
          );
          assert.equal(filteredMovements.status, 200);
          assert.deepEqual(
            filteredMovements.body.map((movement) => movement.movement_id),
            allMovements.body.map((movement) => movement.movement_id),
          );

          const dayAfterToDate = new Date(`${toDate}T00:00:00.000Z`);
          dayAfterToDate.setUTCDate(dayAfterToDate.getUTCDate() + 1);
          const invalidDateRange = await managerApi(
            `/api/stock-movements?from_date=${dayAfterToDate.toISOString().slice(0, 10)}&to_date=${toDate}`,
          );
          assert.equal(invalidDateRange.status, 400);
        },
      );

      // Verify no mismatch across fixture products
      const mismatches = await pool.query(
        `SELECT p.product_id, p.current_stock, COALESCE(SUM(l.quantity_remaining), 0) AS lot_sum
         FROM products p
         LEFT JOIN inventory_lots l ON l.product_id = p.product_id
         WHERE p.product_id = ANY($1::int[])
         GROUP BY p.product_id, p.current_stock
         HAVING p.current_stock <> COALESCE(SUM(l.quantity_remaining), 0)`,
        [fixtureProducts],
      );
      assert.equal(mismatches.rows.length, 0, "Stock should match lot sum");

      // Verify audit logs
      const auditActions = (
        await pool.query(
          `SELECT action FROM audit_logs WHERE user_id = ANY($1::int[]) ORDER BY log_id ASC`,
          [fixtureUsers],
        )
      ).rows.map((r) => r.action);
      assert.ok(auditActions.includes("purchase.created"));
      assert.ok(auditActions.includes("purchase.received"));
      assert.ok(auditActions.includes("checkout.completed"));
      assert.ok(auditActions.includes("sale.cancelled"));
    } finally {
      if (sidebarEventReader) await sidebarEventReader.cancel().catch(() => {});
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

        const pos = await pool.query(
          "SELECT po_id FROM purchase_orders WHERE created_by = ANY($1::int[])",
          [userIds],
        );
        const poIds = pos.rows.map((row) => Number(row.po_id));

        const sales = await pool.query(
          "SELECT sale_id FROM sales WHERE user_id = ANY($1::int[])",
          [userIds],
        );
        const saleIds = sales.rows.map((row) => Number(row.sale_id));

        if (
          userIds.length ||
          productIds.length ||
          poIds.length ||
          saleIds.length ||
          fixtureSuppliers.length
        ) {
          await pool.query(
            `DELETE FROM audit_logs
             WHERE user_id = ANY($1::int[])
                OR entity_id = ANY($2::text[])
                OR entity_id = ANY($3::text[])
                OR entity_id = ANY($4::text[])
                OR (entity_type = 'supplier' AND entity_id = ANY($5::text[]))`,
            [
              userIds,
              poIds.map(String),
              saleIds.map(String),
              productIds.map(String),
              fixtureSuppliers.map(String),
            ],
          );
        }

        if (saleIds.length || userIds.length) {
          await pool.query(
            "DELETE FROM sale_return_requests WHERE sale_id = ANY($1::int[]) OR requested_by = ANY($2::int[]) OR decided_by = ANY($2::int[])",
            [saleIds, userIds],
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
          await pool.query(
            "DELETE FROM sales WHERE sale_id = ANY($1::int[]) OR user_id = ANY($2::int[]) OR cancelled_by = ANY($2::int[])",
            [saleIds, userIds],
          );
        }

        if (poIds.length || userIds.length) {
          await pool.query(
            "DELETE FROM purchase_order_items WHERE po_id = ANY($1::int[])",
            [poIds],
          );
          await pool.query(
            "DELETE FROM purchase_orders WHERE po_id = ANY($1::int[]) OR created_by = ANY($2::int[]) OR received_by = ANY($2::int[])",
            [poIds, userIds],
          );
        }

        if (fixtureSuppliers.length) {
          await pool.query(
            "DELETE FROM suppliers WHERE supplier_id = ANY($1::int[])",
            [fixtureSuppliers],
          );
        }

        if (productIds.length || userIds.length) {
          await pool.query(
            "DELETE FROM stock_movements WHERE product_id = ANY($1::int[]) OR user_id = ANY($2::int[])",
            [productIds, userIds],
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
          [[cashierRole, managerRole]],
        );
      } finally {
        await pool.end();
      }
    }
  },
);
