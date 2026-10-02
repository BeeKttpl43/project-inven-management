const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const bcrypt = require("bcrypt");
const { Pool } = require("pg");
require("dotenv").config();

const testDatabase =
  process.env.INTEGRATION_TEST_DB || process.env.STOCKTAKE_TEST_DB;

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
    body: JSON.stringify({ username, password: "stocktake-integration-test" }),
  });
  const payload = await response.json();
  assert.equal(response.status, 200, payload.message);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "login should set a session cookie");
  return setCookie.split(";")[0];
}

test(
  "monthly Stocktake submission, approval, rejection, stale recount, and history",
  {
    skip:
      !testDatabase && "Set STOCKTAKE_TEST_DB to an isolated *_test database",
  },
  async (t) => {
    assert.match(
      testDatabase,
      /_test$/,
      "Refusing to run integration tests unless STOCKTAKE_TEST_DB ends with _test",
    );

    const pool = new Pool({
      user: process.env.DB_USER || "postgres",
      host: process.env.DB_HOST || "localhost",
      database: testDatabase,
      password: process.env.DB_PASSWORD || "123456",
      port: Number(process.env.DB_PORT || 5432),
    });
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const prefix = `it${suffix}`;
    const roleSuffix = suffix.slice(0, 5);
    const submitterRole = `it_submit_${roleSuffix}`;
    const managerRole = `it_mgr_${roleSuffix}`;
    const submitterName = `${prefix}_staff`;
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
         ($1, false, false, false, false, false, true),
         ($2, true, false, false, false, false, false)
         RETURNING role_name`,
        [submitterRole, managerRole],
      );
      assert.equal(roles.rows.length, 2);

      const passwordHash = await bcrypt.hash("stocktake-integration-test", 4);
      for (const [username, role] of [
        [submitterName, submitterRole],
        [managerName, managerRole],
        [secondManagerName, managerRole],
      ]) {
        const user = await pool.query(
          `INSERT INTO users (username, password_hash, role, first_name, last_name)
           VALUES ($1, $2, $3, 'Test', 'Stocktake') RETURNING user_id`,
          [username, passwordHash, role],
        );
        fixtureUsers.push(user.rows[0].user_id);
      }

      const productSeeds = [
        {
          sku: `${prefix}-A`,
          name: "Integration product A",
          stock: 10,
          cost: 5,
        },
        {
          sku: `${prefix}-B`,
          name: "Integration product B",
          stock: 20,
          cost: 7,
        },
      ];
      for (const product of productSeeds) {
        const inserted = await pool.query(
          `INSERT INTO products
           (sku, product_name, cost_price, sell_price, current_stock, reorder_point)
           VALUES ($1, $2, $3, $4, $5, 2) RETURNING product_id`,
          [
            product.sku,
            product.name,
            product.cost,
            product.cost * 2,
            product.stock,
          ],
        );
        const productId = inserted.rows[0].product_id;
        fixtureProducts.push(productId);
        await pool.query(
          `INSERT INTO inventory_lots
           (product_id, quantity_received, quantity_remaining, unit_cost, received_at)
           VALUES ($1, $2, $2, $3, NOW() - INTERVAL '1 day')`,
          [productId, product.stock, product.cost],
        );
      }

      const port = await listenOnFreePort();
      const baseUrl = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, ["app.js"], {
        cwd: path.resolve(__dirname, ".."),
        env: {
          ...process.env,
          DB_NAME: testDatabase,
          PORT: String(port),
          SESSION_SECRET: "stocktake-integration-test-session",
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

      const submitterCookie = await login(baseUrl, submitterName);
      const managerCookie = await login(baseUrl, managerName);
      const secondManagerCookie = await login(baseUrl, secondManagerName);
      const submitterApi = makeApi(baseUrl, submitterCookie);
      const managerApi = makeApi(baseUrl, managerCookie);
      const secondManagerApi = makeApi(baseUrl, secondManagerCookie);
      const productIdsBySku = new Map(
        (
          await pool.query(
            "SELECT product_id, sku FROM products WHERE product_id = ANY($1::int[])",
            [fixtureProducts],
          )
        ).rows.map((row) => [row.sku, row.product_id]),
      );

      const startRound = async (title, api = submitterApi) => {
        const result = await api("/api/stocktake-sessions", {
          method: "POST",
          body: { title: `${prefix} ${title}` },
        });
        assert.equal(result.status, 201, result.body.message);
        return result.body.session_id;
      };
      const fillRound = async (sessionId, counts, api = submitterApi) => {
        const current = await api("/api/stocktake-session");
        assert.equal(current.body.session.session_id, sessionId);
        const items = current.body.items.map((item) => ({
          item_id: item.item_id,
          counted_stock: counts[item.sku],
          note: counts[item.sku] === item.lot_stock ? "" : "verified count",
        }));
        assert.ok(items.length > 0, `round ${sessionId} has no items to save`);
        const saved = await api(`/api/stocktake-sessions/${sessionId}/items`, {
          method: "PUT",
          body: { items },
        });
        assert.equal(saved.status, 200, saved.body.message);
        const persisted = await api("/api/stocktake-session");
        assert.ok(
          persisted.body.items.every((item) => item.counted_stock !== null),
          `all draft counts should persist before submission: ${JSON.stringify({ counts, sent: items, saved: saved.body, persisted: persisted.body.items.map((item) => ({ sku: item.sku, counted_stock: item.counted_stock })) })}`,
        );
      };
      const submitRound = async (sessionId, api = submitterApi) => {
        const result = await api(
          `/api/stocktake-sessions/${sessionId}/submit`,
          {
            method: "POST",
          },
        );
        assert.equal(result.status, 200, result.body.message);
      };
      const approveRound = async (sessionId, api = managerApi) =>
        api(`/api/stocktake-sessions/${sessionId}/approve`, { method: "POST" });

      await t.test(
        "requires complete counts and keeps stock unchanged before approval",
        async () => {
          const sessionId = await startRound("approved");
          const active = await submitterApi("/api/stocktake-session");
          assert.equal(active.body.items.length, 2);
          const snapshotBySku = new Map(
            active.body.items.map((item) => [
              item.sku,
              [Number(item.previous_stock), Number(item.lot_stock)],
            ]),
          );
          assert.deepEqual(snapshotBySku.get(`${prefix}-A`), [10, 10]);
          assert.deepEqual(snapshotBySku.get(`${prefix}-B`), [20, 20]);
          const incomplete = await submitterApi(
            `/api/stocktake-sessions/${sessionId}/submit`,
            { method: "POST" },
          );
          assert.equal(incomplete.status, 400);
          assert.match(incomplete.body.message, /ยังนับไม่ครบ/);

          await fillRound(sessionId, {
            [`${prefix}-A`]: 13,
            [`${prefix}-B`]: 18,
          });
          const beforeApproval = await pool.query(
            "SELECT product_id, current_stock FROM products WHERE product_id = ANY($1::int[]) ORDER BY sku",
            [fixtureProducts],
          );
          assert.deepEqual(
            beforeApproval.rows.map((row) => Number(row.current_stock)),
            [10, 20],
          );
          await submitRound(sessionId);

          const forbidden = await submitterApi(
            `/api/stocktake-sessions/${sessionId}/approve`,
            { method: "POST" },
          );
          assert.equal(forbidden.status, 403);
          const approved = await approveRound(sessionId, managerApi);
          assert.equal(approved.status, 200, approved.body.message);
          const afterApproval = await pool.query(
            `SELECT p.sku, p.current_stock,
                  COALESCE(SUM(l.quantity_remaining), 0)::int AS lot_stock
           FROM products p LEFT JOIN inventory_lots l ON l.product_id = p.product_id
           WHERE p.product_id = ANY($1::int[])
           GROUP BY p.product_id ORDER BY p.sku`,
            [fixtureProducts],
          );
          assert.deepEqual(
            afterApproval.rows.map((row) => [
              row.sku,
              Number(row.current_stock),
              Number(row.lot_stock),
            ]),
            [
              [`${prefix}-A`, 13, 13],
              [`${prefix}-B`, 18, 18],
            ],
          );
          const firstProductLots = await pool.query(
            `SELECT quantity_remaining, unit_cost FROM inventory_lots
           WHERE product_id = $1 ORDER BY received_at ASC, lot_id ASC`,
            [productIdsBySku.get(`${prefix}-A`)],
          );
          assert.deepEqual(
            firstProductLots.rows.map((lot) => [
              Number(lot.quantity_remaining),
              Number(lot.unit_cost),
            ]),
            [
              [10, 5],
              [3, 5],
            ],
          );
          const audit = await pool.query(
            `SELECT action, details FROM audit_logs
           WHERE action IN ('stocktake.session_approved', 'stock.counted')
             AND (entity_id = $1 OR details->>'sessionId' = $1)`,
            [String(sessionId)],
          );
          assert.equal(
            audit.rows.filter(
              (row) => row.action === "stocktake.session_approved",
            ).length,
            1,
          );
          assert.equal(
            audit.rows.filter((row) => row.action === "stock.counted").length,
            0,
          );
          assert.equal(Number(audit.rows[0].details.varianceCount), 2);

          const history = await submitterApi("/api/stocktake-session-history");
          assert.equal(history.status, 200);
          assert.ok(
            history.body.some(
              (round) =>
                Number(round.session_id) === Number(sessionId) &&
                round.status === "approved",
            ),
          );
          const notification = await submitterApi(
            "/api/my-stocktake-notifications",
          );
          assert.ok(
            notification.body.some(
              (item) =>
                Number(item.session_id) === Number(sessionId) &&
                item.status === "approved",
            ),
          );
        },
      );

      await t.test(
        "rejection preserves stock and notifies submitter",
        async () => {
          const sessionId = await startRound("rejected");
          await fillRound(sessionId, {
            [`${prefix}-A`]: 13,
            [`${prefix}-B`]: 18,
          });
          await submitRound(sessionId);
          const rejected = await managerApi(
            `/api/stocktake-sessions/${sessionId}/reject`,
            {
              method: "POST",
              body: { note: "recount required" },
            },
          );
          assert.equal(rejected.status, 200, rejected.body.message);
          const stocks = await pool.query(
            "SELECT current_stock FROM products WHERE product_id = ANY($1::int[]) ORDER BY sku",
            [fixtureProducts],
          );
          assert.deepEqual(
            stocks.rows.map((row) => Number(row.current_stock)),
            [13, 18],
          );
          const notices = await submitterApi("/api/my-stocktake-notifications");
          assert.ok(
            notices.body.some(
              (item) =>
                Number(item.session_id) === Number(sessionId) &&
                item.status === "rejected",
            ),
          );
        },
      );

      await t.test(
        "stock movement invalidates only changed lines and allows recount",
        async () => {
          const sessionId = await startRound("stale");
          await fillRound(sessionId, {
            [`${prefix}-A`]: 14,
            [`${prefix}-B`]: 21,
          });
          await submitRound(sessionId);
          const firstProductId = productIdsBySku.get(`${prefix}-A`);
          await pool.query(
            `WITH oldest AS (
             SELECT lot_id FROM inventory_lots
             WHERE product_id = $1 AND quantity_remaining > 0
             ORDER BY received_at ASC, lot_id ASC LIMIT 1
           ) UPDATE inventory_lots SET quantity_remaining = quantity_remaining - 1
             WHERE lot_id = (SELECT lot_id FROM oldest)`,
            [firstProductId],
          );
          await pool.query(
            "UPDATE products SET current_stock = current_stock - 1 WHERE product_id = $1",
            [firstProductId],
          );
          const stale = await approveRound(sessionId, managerApi);
          assert.equal(stale.status, 409);
          const returnedRound = await submitterApi("/api/stocktake-session");
          assert.equal(returnedRound.body.session.status, "needs_recount");
          const staleLine = returnedRound.body.items.find(
            (item) => item.product_id === firstProductId,
          );
          const unchangedLine = returnedRound.body.items.find(
            (item) => item.product_id !== firstProductId,
          );
          assert.equal(staleLine.counted_stock, null);
          assert.match(staleLine.recount_reason, /นับรายการนี้ใหม่/);
          assert.equal(Number(unchangedLine.counted_stock), 21);

          const savedRecount = await submitterApi(
            `/api/stocktake-sessions/${sessionId}/items`,
            {
              method: "PUT",
              body: {
                items: [
                  {
                    item_id: staleLine.item_id,
                    counted_stock: 12,
                    note: "recounted",
                  },
                ],
              },
            },
          );
          assert.equal(savedRecount.status, 200, savedRecount.body.message);
          await submitRound(sessionId);
          const approved = await approveRound(sessionId, managerApi);
          assert.equal(approved.status, 200, approved.body.message);
          const finalStocks = await pool.query(
            `SELECT p.sku, p.current_stock,
                  COALESCE(SUM(l.quantity_remaining), 0)::int AS lot_stock
           FROM products p LEFT JOIN inventory_lots l ON l.product_id = p.product_id
           WHERE p.product_id = ANY($1::int[])
           GROUP BY p.product_id ORDER BY p.sku`,
            [fixtureProducts],
          );
          assert.deepEqual(
            finalStocks.rows.map((row) => [
              Number(row.current_stock),
              Number(row.lot_stock),
            ]),
            [
              [12, 12],
              [21, 21],
            ],
          );
        },
      );

      await t.test(
        "manager cannot approve own round but another manager can",
        async () => {
          const sessionId = await startRound("manager-owned", managerApi);
          const currentStocks = await pool.query(
            "SELECT sku, current_stock FROM products WHERE product_id = ANY($1::int[])",
            [fixtureProducts],
          );
          const counts = Object.fromEntries(
            currentStocks.rows.map((product) => [
              product.sku,
              Number(product.current_stock),
            ]),
          );
          await fillRound(sessionId, counts, managerApi);
          await submitRound(sessionId, managerApi);
          const selfApproval = await approveRound(sessionId, managerApi);
          assert.equal(selfApproval.status, 400);
          const otherApproval = await approveRound(sessionId, secondManagerApi);
          assert.equal(otherApproval.status, 200, otherApproval.body.message);
        },
      );

      const mismatchCount = await pool.query(
        `SELECT COUNT(*)::int AS count
         FROM products p LEFT JOIN inventory_lots l ON l.product_id = p.product_id
         WHERE p.product_id = ANY($1::int[])
         GROUP BY p.product_id, p.current_stock
         HAVING p.current_stock <> COALESCE(SUM(l.quantity_remaining), 0)`,
        [fixtureProducts],
      );
      assert.equal(mismatchCount.rows.length, 0);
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
        const sessions = await pool.query(
          "SELECT session_id FROM stocktake_sessions WHERE title LIKE $1",
          [`${prefix}%`],
        );
        const sessionIds = sessions.rows.map((row) => String(row.session_id));
        if (userIds.length || productIds.length || sessionIds.length) {
          await pool.query(
            `DELETE FROM audit_logs
             WHERE user_id = ANY($1::int[])
                OR entity_id = ANY($2::text[])
                OR entity_id = ANY($3::text[])
                OR details->>'sessionId' = ANY($2::text[])`,
            [userIds, sessionIds, productIds.map(String)],
          );
        }
        if (sessionIds.length) {
          await pool.query(
            "DELETE FROM stocktake_sessions WHERE session_id = ANY($1::bigint[])",
            [sessionIds],
          );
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
        if (userIds.length)
          await pool.query("DELETE FROM users WHERE user_id = ANY($1::int[])", [
            userIds,
          ]);
        await pool.query(
          "DELETE FROM roles WHERE role_name = ANY($1::text[])",
          [[submitterRole, managerRole]],
        );
      } finally {
        await pool.end();
      }
    }
  },
);
