const { test, expect } = require("@playwright/test");
const fs = require("node:fs/promises");

const stocktakeUserId = 7;

function permissions(overrides = {}) {
  return {
    can_manage_inventory: false,
    can_manage_purchasing: false,
    can_manage_users: false,
    can_use_pos: false,
    can_view_sales: false,
    can_submit_stocktake: false,
    ...overrides,
  };
}

async function mockApi(
  page,
  rolePermissions,
  handler = async () => undefined,
  shopName = "Browser Test Shop",
) {
  const requests = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === "/api/sidebar-events") return route.abort();

    let body;
    if (request.postData()) {
      try {
        body = JSON.parse(request.postData());
      } catch {
        body = request.postData();
      }
    }
    requests.push({
      method,
      path: url.pathname,
      url: url.href,
      body,
      contentType: request.headers()["content-type"] || "",
    });

    let mock;
    if (url.pathname === "/api/me") {
      mock = await handler({ path: url.pathname, method, body, url });
      mock ||= {
        body: {
          loggedIn: true,
          user: {
            id: stocktakeUserId,
            username: "browser_test",
            role: "test",
            avatar_emoji: null,
            has_avatar: false,
          },
          permissions: rolePermissions,
        },
      };
    } else if (url.pathname === "/api/settings") {
      mock = { body: { shop_name: shopName } };
    } else {
      mock = await handler({ path: url.pathname, method, body, url });
    }

    if (!mock) {
      if (url.pathname === "/api/products" && method === "GET") {
        mock = { body: [] };
      } else if (url.pathname === "/api/categories") {
        mock = { body: [] };
      } else if (url.pathname === "/api/suppliers") {
        mock = { body: [] };
      } else if (url.pathname === "/api/purchase-orders") {
        mock = { body: [] };
      } else if (url.pathname === "/api/sales") {
        mock = { body: [] };
      } else if (url.pathname === "/api/sales-summary") {
        mock = { body: { total_amount: 0, bill_count: 0, total_quantity: 0 } };
      } else if (url.pathname === "/api/stocktake-session") {
        mock = { body: { session: null, items: [] } };
      } else if (
        url.pathname.includes("notifications") ||
        url.pathname.includes("stocktake-session-history") ||
        url.pathname.endsWith("/lots")
      ) {
        mock = { body: [] };
      } else {
        mock = { body: {} };
      }
    }

    await route.fulfill({
      status: mock.status || 200,
      contentType: mock.contentType || "application/json",
      body: mock.rawBody ?? JSON.stringify(mock.body ?? {}),
    });
  });

  return requests;
}

test("login branding uses the configured shop name", async ({ page }) => {
  await mockApi(page, permissions(), async ({ path }) => {
    if (path === "/api/public-settings") {
      return { body: { shop_name: "Mali Stationery" } };
    }
    return undefined;
  });

  await page.goto("/login.html");

  await expect(page).toHaveTitle("Mali Stationery | Sign In");
  await expect(page.locator("#login-shop-name")).toHaveText("Mali Stationery");
  await expect(page.locator("#login-footer-shop-name")).toHaveText(
    "Mali Stationery",
  );
  await expect(page.locator("#login-shop-logo")).toHaveAttribute(
    "alt",
    "โลโก้ Mali Stationery",
  );
});

test("authenticated sidebar branding uses the configured shop name", async ({
  page,
}) => {
  const shopName = "Mali Stationery";
  await mockApi(
    page,
    permissions({ can_manage_purchasing: true }),
    async ({ path }) => {
      if (path === "/api/public-settings") {
        return { body: { shop_name: shopName } };
      }
      return undefined;
    },
    shopName,
  );

  await page.goto("/purchasing.html");

  await expect(page.locator(".shop-name-text")).toHaveText(shopName);
  await expect(page).toHaveTitle(`${shopName} | Purchasing`);
  const sidebar = page.locator(".navbar.app-sidebar");
  const purchasingLink = sidebar.locator(
    '.nav-link-btn[data-nav-item="purchasing"]',
  );
  await page.locator(".sidebar-toggle").click();
  await expect(sidebar).toHaveClass(/is-collapsed/);
  await expect(purchasingLink).toHaveCSS("width", "56px");
  await expect(purchasingLink.locator(".nav-menu-item-icon")).toHaveCSS(
    "width",
    "42px",
  );
  const receivingLink = sidebar.locator(
    '.nav-link-btn[data-nav-item="receiving"]',
  );
  const receivingIcon = receivingLink.locator(".nav-menu-item-icon");
  const centers = await receivingLink.evaluate((link) => {
    const linkBounds = link.getBoundingClientRect();
    const iconBounds = link
      .querySelector(".nav-menu-item-icon")
      .getBoundingClientRect();
    return {
      link: linkBounds.left + linkBounds.width / 2,
      icon: iconBounds.left + iconBounds.width / 2,
    };
  });

  expect(Math.abs(centers.link - centers.icon)).toBeLessThan(1);
  await receivingLink.hover();
  await expect(receivingIcon).toHaveCSS("filter", /drop-shadow/);
  const receivingBadge = page.locator("#pending-receiving-badge");
  await receivingBadge.evaluate((badge) => {
    badge.classList.remove("d-none");
    badge.textContent = "1";
  });
  const badgePosition = await receivingBadge.evaluate((badge) => {
    const badgeBounds = badge.getBoundingClientRect();
    const iconBounds = badge
      .closest(".nav-link-btn")
      .querySelector(".nav-menu-item-icon")
      .getBoundingClientRect();
    return {
      badgeLeft: badgeBounds.left,
      badgeTop: badgeBounds.top,
      badgeRight: badgeBounds.right,
      iconLeft: iconBounds.left,
      iconTop: iconBounds.top,
      iconRight: iconBounds.right,
      iconMiddleX: iconBounds.left + iconBounds.width / 2,
      iconMiddleY: iconBounds.top + iconBounds.height / 2,
    };
  });
  expect(badgePosition.badgeLeft).toBeGreaterThan(badgePosition.iconMiddleX);
  expect(badgePosition.badgeTop).toBeLessThan(badgePosition.iconMiddleY);
  expect(badgePosition.badgeRight).toBeLessThanOrEqual(
    badgePosition.iconRight + 3,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      purchasingLink.evaluate((link) => link.getBoundingClientRect().width),
    )
    .toBeGreaterThan(200);
  await expect(purchasingLink.locator(".nav-menu-item-icon")).toHaveCSS(
    "width",
    "36px",
  );
});

test("admin users can open and download the user manual", async ({
  page,
}) => {
  await mockApi(
    page,
    permissions({ can_use_pos: true, can_manage_users: true }),
    async ({ path }) => {
      if (path === "/api/me") {
        return {
          body: {
            loggedIn: true,
            user: {
              id: stocktakeUserId,
              username: "browser_admin",
              role: "ADMIN",
              avatar_emoji: null,
              has_avatar: false,
            },
            permissions: permissions({
              can_use_pos: true,
              can_manage_users: true,
            }),
          },
        };
      }
      return undefined;
    },
  );

  await page.goto("/pos.html");
  const manualLink = page.locator('.nav-link-btn[data-nav-item="manual"]');
  await expect(manualLink).toBeVisible();
  await manualLink.click();
  await expect(page).toHaveURL(/\/user-manual\.html$/);
  await expect(
    page.getByRole("heading", { name: /คู่มือการใช้งาน/ }),
  ).toBeVisible();
  const screenshots = page.locator(".manual-screenshot img");
  await expect(screenshots).toHaveCount(19);
  await screenshots.evaluateAll((images) =>
    Promise.all(
      images.map((image) => {
        image.loading = "eager";
        return image.decode();
      }),
    ),
  );

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: /ดาวน์โหลด PDF/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("user-manual.pdf");
});

test("non-admin users do not see the user manual menu", async ({ page }) => {
  await mockApi(
    page,
    permissions({ can_use_pos: true, can_manage_users: true }),
    async ({ path }) => {
      if (path === "/api/me") {
        return {
          body: {
            loggedIn: true,
            user: {
              id: stocktakeUserId,
              username: "browser_manager",
              role: "manager",
              avatar_emoji: null,
              has_avatar: false,
            },
            permissions: permissions({
              can_use_pos: true,
              can_manage_users: true,
            }),
          },
        };
      }
      return undefined;
    },
  );

  await page.goto("/pos.html");
  await expect(
    page.locator('.nav-link-btn[data-nav-item="manual"]'),
  ).toBeHidden();
});

test("audit log filters activities, paginates results, and exports CSV", async ({
  page,
}) => {
  const now = Date.now();
  const auditLogs = Array.from({ length: 26 }, (_, index) => ({
    log_id: index + 1,
    action: index === 25 ? "product.created" : "checkout.completed",
    entity_type: index === 25 ? "product" : "sale",
    entity_id: index + 1,
    details:
      index === 25
        ? { productName: "Notebook", sku: "NB-51" }
        : { itemCount: 2, totalQuantity: 3, totalAmount: 120 },
    created_at: new Date(now - index * 60000).toISOString(),
    username: index % 2 ? "cashier_b" : "cashier_a",
  }));
  const requests = await mockApi(
    page,
    permissions({ can_manage_users: true }),
    async ({ path, url }) => {
      if (path === "/api/users") {
        return {
          body: [
            {
              user_id: 11,
              username: "cashier_a",
              first_name: "Cashier",
              last_name: "A",
            },
            {
              user_id: 12,
              username: "cashier_b",
              first_name: "Cashier",
              last_name: "B",
            },
          ],
        };
      }
      if (path === "/api/audit-logs") {
        const action = url.searchParams.get("action");
        const username = url.searchParams.get("username");
        return {
          body: auditLogs.filter(
            (log) =>
              (!action || log.action === action) &&
              (!username || log.username === username),
          ),
        };
      }
      return undefined;
    },
  );

  await page.goto("/audit-log.html");
  await expect(page.locator("#audit-total-count")).toHaveText("26");
  await expect(page.locator("#audit-latest-action")).toHaveText("ขายสินค้า");
  await expect(page.locator("#audit-latest-time")).toContainText("cashier_a");
  await expect(page.locator("#audit-log-body tr")).toHaveCount(25);
  await expect(page.locator(".nav-menu-item[aria-current='page']")).toHaveAttribute(
    "href",
    "/audit-log.html",
  );

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const tablePanel = page.locator(".audit-table-panel");
  const tablePanelTopBefore = await tablePanel.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  await page.locator("#audit-next").click();
  await expect(page.locator("#audit-log-body tr")).toHaveCount(1);
  await expect
    .poll(() => tablePanel.evaluate((element) => element.getBoundingClientRect().top))
    .toBeGreaterThan(tablePanelTopBefore);
  await expect
    .poll(() => tablePanel.evaluate((element) => element.getBoundingClientRect().top))
    .toBeLessThan(await page.evaluate(() => window.innerHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator("#audit-action-filter").selectOption("product.created");
  await page.locator("#audit-filter-form button[type='submit']").click();
  await expect(page.locator("#audit-total-count")).toHaveText("1");
  await expect(page.locator("#audit-log-body")).toContainText("Notebook");
  expect(
    requests.some(
      (request) =>
        request.path === "/api/audit-logs" &&
        new URL(request.url).searchParams.get("limit") === "5000",
    ),
  ).toBe(true);

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#audit-export").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(
    "audit-log-product-created-all-time.csv",
  );
  const csv = await fs.readFile(await download.path(), "utf8");
  expect(csv).toContain("กิจกรรม");
  expect(csv).toContain("เพิ่มสินค้า");
  expect(csv).toContain("Notebook");

  await page.locator("#audit-period-filter").selectOption("month");
  await page.locator("#audit-date-filter").fill("2026-10");
  await page.locator("#audit-filter-form button[type='submit']").click();
  const monthlyDownloadPromise = page.waitForEvent("download");
  await page.locator("#audit-export").click();
  const monthlyDownload = await monthlyDownloadPromise;
  expect(monthlyDownload.suggestedFilename()).toBe(
    "audit-log-product-created-month-2026-10.csv",
  );
});

test("audit log explains user deactivation and reactivation details", async ({
  page,
}) => {
  const auditLogs = [
    {
      log_id: 102,
      action: "user.deactivated",
      entity_type: "user",
      entity_id: 10,
      details: {
        username: "testkub",
        role: "staff",
        reason: "ไม่ปฏิบัติตามระเบียบ",
      },
      created_at: "2026-10-05T07:32:00.000Z",
      username: "admin",
    },
    {
      log_id: 101,
      action: "user.activated",
      entity_type: "user",
      entity_id: 10,
      details: { username: "testkub", role: "staff" },
      created_at: "2026-10-05T07:30:00.000Z",
      username: "admin",
    },
  ];
  await mockApi(
    page,
    permissions({ can_manage_users: true }),
    async ({ path }) => {
      if (path === "/api/users") return { body: [] };
      if (path === "/api/audit-logs") return { body: auditLogs };
      return undefined;
    },
  );

  await page.goto("/audit-log.html");
  const details = page.locator(".audit-detail-cell");
  await expect(details).toHaveCount(2);
  await expect(details.nth(0)).toHaveText(
    "บัญชี testkub · Role staff · สาเหตุ: ไม่ปฏิบัติตามระเบียบ",
  );
  await expect(details.nth(1)).toHaveText(
    "บัญชี testkub · Role staff · เปิดใช้งานอีกครั้ง",
  );
  await expect(page.locator(".audit-action-pill").nth(0)).toHaveText(
    "ปิดบัญชีผู้ใช้",
  );

  await page.locator("#audit-search").fill("ไม่ปฏิบัติตามระเบียบ");
  await expect(page.locator("#audit-log-body tr")).toHaveCount(1);
  await expect(details.first()).toContainText("testkub");

  await page.locator("#audit-search").fill("");
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#audit-export").click();
  const download = await downloadPromise;
  const csv = await fs.readFile(await download.path(), "utf8");
  expect(csv).toContain("ไม่ปฏิบัติตามระเบียบ");
  expect(csv).toContain("เปิดใช้งานอีกครั้ง");
});

test("audit log formats supplier price and multi-item purchase activity in Thai", async ({
  page,
}) => {
  const auditLogs = [
    {
      log_id: 302,
      action: "supplier.product_price_updated",
      entity_type: "supplier",
      entity_id: 5,
      details: {
        supplierName: "บริษัททดสอบ",
        productName: "ปากกาทดสอบ",
        unitCost: 12.5,
        minOrderQuantity: 10,
        leadTimeDays: null,
      },
      created_at: "2026-10-07T13:00:00.000Z",
      username: "admin",
    },
    {
      log_id: 301,
      action: "purchase.created",
      entity_type: "purchase_order",
      entity_id: 20,
      details: {
        supplierName: "บริษัททดสอบ",
        documentNo: "QT-20",
        items: [
          { productName: "ปากกาทดสอบ", quantity: 100, unitCost: 9 },
          { productName: "สมุดทดสอบ", quantity: 100, unitCost: 7.5 },
          { productName: "ยางลบทดสอบ", quantity: 100, unitCost: 3 },
        ],
        shippingCost: 25,
      },
      created_at: "2026-10-07T12:00:00.000Z",
      username: "admin",
    },
    {
      log_id: 300,
      action: "purchase.received",
      entity_type: "purchase_order",
      entity_id: 20,
      details: {
        supplierName: "บริษัททดสอบ",
        documentNo: "QT-20",
        receivedThisSession: 150,
        receivedItems: [
          { productName: "ปากกาทดสอบ", quantity: 100, unitCost: 9.25 },
          { productName: "สมุดทดสอบ", quantity: 50, unitCost: 7.75 },
        ],
        finalStatus: "received",
      },
      created_at: "2026-10-07T11:00:00.000Z",
      username: "admin",
    },
  ];
  await mockApi(
    page,
    permissions({ can_manage_users: true }),
    async ({ path }) => {
      if (path === "/api/users") return { body: [] };
      if (path === "/api/audit-logs") return { body: auditLogs };
      return undefined;
    },
  );

  await page.goto("/audit-log.html");
  const actions = page.locator(".audit-action-pill");
  const details = page.locator(".audit-detail-cell");
  await expect(actions.nth(0)).toHaveText("ปรับปรุงราคาสินค้าซัพพลายเออร์");
  await expect(details.nth(0)).toHaveText(
    "บริษัททดสอบ · ปากกาทดสอบ · ต้นทุน 12.50 ฿ / ชิ้น · ขั้นต่ำ 10 ชิ้น",
  );
  await expect(actions.nth(1)).toHaveText("สร้างคำสั่งซื้อ");
  await expect(details.nth(1)).toContainText(
    "บริษัททดสอบ · 3 รายการสินค้า (300 ชิ้น)",
  );
  await expect(details.nth(1)).toContainText(
    "ปากกาทดสอบ 100 ชิ้น × 9.00 ฿",
  );
  await expect(details.nth(1)).toContainText(
    "ยางลบทดสอบ 100 ชิ้น × 3.00 ฿",
  );
  await expect(details.nth(1)).toContainText("ค่าสินค้า 1,950.00 ฿");
  await expect(details.nth(1)).toContainText("ขนส่ง 25.00 ฿");
  await expect(details.nth(1)).toContainText("รวม 1,975.00 ฿");
  await expect(actions.nth(2)).toHaveText("รับสินค้าเข้าคลัง");
  await expect(details.nth(2)).toContainText("รับ 150 ชิ้น");
  await expect(details.nth(2)).toContainText(
    "ปากกาทดสอบ 100 ชิ้น × 9.25 ฿",
  );
  await expect(page.locator(".audit-entity-cell").nth(0)).toHaveText(
    "ซัพพลายเออร์ #5",
  );
});

test("user management shows six accounts per page and filters by role", async ({
  page,
}) => {
  const users = Array.from({ length: 14 }, (_, index) => ({
    user_id: index + 1,
    username: `user_${index + 1}`,
    first_name: `First${index + 1}`,
    last_name: "User",
    role: index < 8 ? "staff" : "manager",
    is_protected: index === 0,
    is_active: true,
  }));
  const requests = await mockApi(
    page,
    permissions({
      can_manage_users: true,
      can_manage_inventory: true,
      can_manage_purchasing: true,
      can_use_pos: true,
      can_view_sales: true,
    }),
    async ({ path }) => {
      if (path === "/api/users") return { body: users };
      if (path === "/api/users/disabled") return { body: [] };
      if (path === "/api/roles") {
        return {
          body: [
            {
              role_name: "staff",
              user_count: 8,
              can_use_pos: true,
            },
            {
              role_name: "manager",
              user_count: 6,
              can_manage_inventory: true,
              can_manage_purchasing: true,
            },
          ],
        };
      }
      return undefined;
    },
  );

  await page.goto("/users.html");
  await expect(page.locator("#userTableBody tr")).toHaveCount(6);
  await expect(page.locator("#user-result-count")).toHaveText("แสดง 6 จาก 14 บัญชี");
  await expect(page.locator("#user-page-number")).toHaveText("1 / 3");
  await expect(page.locator("#user-previous-page")).toBeDisabled();

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator("#user-next-page").click();
  await expect(page.locator("#userTableBody tr")).toHaveCount(6);
  await expect(page.locator("#user-page-number")).toHaveText("2 / 3");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.locator("#user-role-filter").selectOption("manager");
  await expect(page.locator("#userTableBody tr")).toHaveCount(6);
  await expect(page.locator("#user-result-count")).toHaveText("แสดง 6 จาก 6 บัญชี");
  await expect(page.locator("#user-page-number")).toHaveText("1 / 1");
  await expect(
    page.locator("#userTableBody tr td:nth-child(2)"),
  ).toHaveText([
    "user_9",
    "user_10",
    "user_11",
    "user_12",
    "user_13",
    "user_14",
  ]);

  await page.locator("#userTableBody .user-deactivate-button").first().click();
  await expect(page.locator("#deactivation-reason-field")).toBeVisible();
  await page.locator("#confirm-delete-button").click();
  await expect(page.locator("#deactivation-reason")).toBeFocused();
  await page.locator("#deactivation-reason").fill("ไม่ปฏิบัติตามระเบียบ");
  await page.locator("#confirm-delete-button").click();
  await expect
    .poll(
      () =>
        requests.find(
          (request) =>
            request.method === "PATCH" &&
            request.path.endsWith("/status"),
        )?.body,
    )
    .toEqual({ is_active: false, reason: "ไม่ปฏิบัติตามระเบียบ" });
});

test("disabled users show ten accounts per page and filter by role", async ({
  page,
}) => {
  const users = Array.from({ length: 23 }, (_, index) => ({
    user_id: index + 20,
    username: `disabled_${index + 1}`,
    first_name: `Former${index + 1}`,
    last_name: "User",
    role: index < 12 ? "manager" : "staff",
    is_active: false,
    is_deleted: false,
    disabled_at: index === 0 ? "2026-10-04T10:30:00.000Z" : null,
    disabled_reason: index === 0 ? "ไม่ปฏิบัติตามระเบียบ" : null,
  }));
  await mockApi(
    page,
    permissions({ can_manage_users: true }),
    async ({ path }) => {
      if (path === "/api/users/disabled") return { body: users };
      return undefined;
    },
  );

  await page.goto("/disabled-users.html");
  await expect(page.locator("#disabled-user-table tr")).toHaveCount(10);
  await expect(page.locator("#disabled-user-count")).toHaveText("23 บัญชี");
  await expect(page.locator("#disabled-user-result-count")).toHaveText(
    "แสดง 10 จาก 23 บัญชี",
  );
  await expect(page.locator("#disabled-user-page-number")).toHaveText("1 / 3");

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator("#disabled-user-next-page").click();
  await expect(page.locator("#disabled-user-table tr")).toHaveCount(10);
  await expect(page.locator("#disabled-user-page-number")).toHaveText("2 / 3");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page
    .locator("#disabled-user-role-filter")
    .selectOption("manager");
  await expect(page.locator("#disabled-user-table tr")).toHaveCount(10);
  await expect(page.locator("#disabled-user-result-count")).toHaveText(
    "แสดง 10 จาก 12 บัญชี",
  );
  await expect(page.locator("#disabled-user-page-number")).toHaveText("1 / 2");
  await expect(
    page.locator("#disabled-user-table tr td:nth-child(2)"),
  ).toHaveText([
    "disabled_1",
    "disabled_2",
    "disabled_3",
    "disabled_4",
    "disabled_5",
    "disabled_6",
    "disabled_7",
    "disabled_8",
    "disabled_9",
    "disabled_10",
  ]);
  await expect(
    page.locator("#disabled-user-table tr:first-child td").nth(4),
  ).not.toHaveText("ไม่มีข้อมูล");
  await expect(
    page.locator("#disabled-user-table tr:first-child td").nth(5),
  ).toHaveText("ไม่ปฏิบัติตามระเบียบ");

  const backButton = page.locator(".disabled-users-back-button");
  await expect(backButton).toHaveCSS("white-space", "normal");
  const buttonFits = await backButton.evaluate(
    (element) => element.scrollWidth <= element.clientWidth,
  );
  expect(buttonFits).toBe(true);
});

test("cashier logo navigates to POS", async ({ page }) => {
  await mockApi(page, permissions({ can_use_pos: true }), async ({ path }) => {
    if (path === "/api/me") {
      return {
        body: {
          loggedIn: true,
          user: {
            id: stocktakeUserId,
            username: "cashier_test",
            role: "cashier",
            avatar_emoji: null,
            has_avatar: false,
            work_status: "working",
          },
          permissions: permissions({ can_use_pos: true }),
        },
      };
    }
    return undefined;
  });

  await page.goto("/pos.html");
  const brand = page.locator(".navbar-brand");
  await expect(brand).toHaveAttribute("href", "/pos.html");
  await expect(brand).toHaveAttribute("aria-label", "กลับไปหน้าขายหน้าร้าน");
  await brand.click();
  await expect(page).toHaveURL(/\/pos\.html$/);
});

test("inventory dashboard filters stock movements and shows before and after balances", async ({
  page,
}) => {
  const products = [
    {
      product_id: 101,
      sku: "NB-101",
      product_name: "Notebook",
      current_stock: 10,
      is_active: true,
    },
    {
      product_id: 102,
      sku: "PN-102",
      product_name: "Pen",
      current_stock: 0,
      is_active: true,
    },
  ];
  const movements = [
    {
      movement_id: 2,
      movement_type: "OUT",
      quantity: 2,
      movement_delta: -2,
      previous_stock: 12,
      current_stock: 10,
      created_at: "2026-10-02T04:00:00.000Z",
      product_name: "Notebook",
      product_id: 101,
      sku: "NB-101",
      username: "manager",
      note: "ขายสินค้า",
    },
    {
      movement_id: 1,
      movement_type: "IN",
      quantity: 5,
      movement_delta: 5,
      previous_stock: 7,
      current_stock: 12,
      created_at: "2026-10-01T04:00:00.000Z",
      product_name: "Pen",
      product_id: 102,
      sku: "PN-102",
      username: "admin",
      note: "รับสินค้า",
    },
  ];
  const requests = await mockApi(
    page,
    permissions({ can_manage_inventory: true }),
    async ({ path, method, url }) => {
      if (path === "/api/products" && method === "GET") {
        return { body: products };
      }
      if (path === "/api/categories") return { body: [] };
      if (path === "/api/stock-movements") {
        const productId = url.searchParams.get("product_id");
        return {
          body: productId
            ? movements.filter(
                (movement) => String(movement.product_id) === productId,
              )
            : movements,
        };
      }
      return undefined;
    },
  );

  await page.goto("/index.html");
  const rows = page.locator("#movement-list tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Notebook");
  await expect(rows.first()).toContainText("12");
  await expect(rows.first()).toContainText("-2");
  await expect(rows.first()).toContainText("10");
  const outOfStockFilter = page.locator(
    '.insight-row[data-stock-filter="out"]',
  );
  await outOfStockFilter.press("Enter");
  await expect(
    page.locator("#product-list tr.product-row").filter({ hasText: "Pen" }),
  ).toBeVisible();
  await expect(
    page
      .locator("#product-list tr.product-row")
      .filter({ hasText: "Notebook" }),
  ).toBeHidden();
  await outOfStockFilter.click();
  await expect(
    page
      .locator("#product-list tr.product-row")
      .filter({ hasText: "Notebook" }),
  ).toBeVisible();
  await page.getByText("รายงานการเคลื่อนไหวสต็อก").click();
  await page.locator("#movement-product-filter").selectOption("101");
  await page.locator("#movement-from-date").fill("2026-10-01");
  await page.locator("#movement-to-date").fill("2026-10-02");
  await page.locator("#movement-filter-apply").click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Notebook");

  const filteredRequest = requests
    .filter((request) => request.path === "/api/stock-movements")
    .at(-1);
  const filteredUrl = new URL(filteredRequest.url);
  expect(filteredUrl.searchParams.get("product_id")).toBe("101");
  expect(filteredUrl.searchParams.get("from_date")).toBe("2026-10-01");
  expect(filteredUrl.searchParams.get("to_date")).toBe("2026-10-02");
});

test("inventory product list paginates ten rows and scrolls to the first item", async ({
  page,
}) => {
  const products = Array.from({ length: 13 }, (_, index) => ({
    product_id: index + 1,
    sku: `SKU-${index + 1}`,
    product_name: `Product ${index + 1}`,
    category_id: index < 7 ? 1 : 2,
    category_name: index < 7 ? "Paper" : "Tools",
    cost_price: 5,
    sell_price: 10,
    current_stock: index === 12 ? 0 : 20,
    reorder_point: 5,
    is_active: true,
  }));
  await mockApi(
    page,
    permissions({ can_manage_inventory: true }),
    async ({ path }) => {
      if (path === "/api/products") return { body: products };
      if (path === "/api/categories") {
        return {
          body: [
            { category_id: 1, category_name: "Paper" },
            { category_id: 2, category_name: "Tools" },
          ],
        };
      }
      if (path === "/api/stock-movements") return { body: [] };
      return undefined;
    },
  );

  await page.goto("/index.html");
  const rows = page.locator("#product-list tr.product-row");
  await expect(rows.filter({ visible: true })).toHaveCount(10);
  await expect(page.locator("#inventory-page-description")).toHaveText(
    "แสดง 10 จาก 13 รายการ",
  );
  await expect(page.locator("#inventory-page-number")).toHaveText("1 / 2");

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator("#inventory-next-page").click();
  await expect(rows.filter({ visible: true })).toHaveCount(3);
  await expect(rows.filter({ visible: true }).first()).toContainText("Product 11");
  await expect(page.locator("#inventory-page-number")).toHaveText("2 / 2");
  await expect
    .poll(() =>
      rows
        .filter({ visible: true })
        .first()
        .evaluate((element) => element.getBoundingClientRect().top),
    )
    .toBeGreaterThanOrEqual(90);
  await expect
    .poll(() =>
      rows
        .filter({ visible: true })
        .first()
        .evaluate((element) => element.getBoundingClientRect().top),
    )
    .toBeLessThan(120);

  await page.locator("#product-search").fill("Product 2");
  await expect(rows.filter({ visible: true })).toHaveCount(1);
  await expect(rows.filter({ visible: true }).first()).toContainText("Product 2");
  await expect(page.locator("#inventory-page-number")).toHaveText("1 / 1");
});

test("profile menu saves an avatar color, uploads an image, and resets to initials", async ({
  page,
}) => {
  let avatarEmoji = "🎨";
  let avatarColor = "sage";
  let hasAvatarImage = false;
  let workStatus = "working";
  let currentUserOnline = true;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/eWQAAAAASUVORK5CYII=",
    "base64",
  );
  const requests = await mockApi(
    page,
    permissions({ can_manage_purchasing: true }),
    async ({ path, method, body }) => {
      if (path === "/api/me" && method === "GET") {
        return {
          body: {
            loggedIn: true,
            user: {
              id: stocktakeUserId,
              username: "browser_test",
              role: "test",
              avatar_emoji: avatarEmoji,
              avatar_color: avatarColor,
              has_avatar: hasAvatarImage,
              work_status: workStatus,
            },
            permissions: permissions({ can_manage_purchasing: true }),
          },
        };
      }
      if (path === "/api/me/avatar/color" && method === "PUT") {
        avatarEmoji = null;
        avatarColor = body.color;
        hasAvatarImage = false;
        return {
          body: {
            avatar_emoji: avatarEmoji,
            avatar_color: avatarColor,
            has_avatar: false,
          },
        };
      }
      if (path === "/api/me/status" && method === "PUT") {
        workStatus = body.work_status;
        return { body: { work_status: workStatus } };
      }
      if (path === "/api/me/presence" && method === "POST") {
        return { body: { online: true } };
      }
      if (path === "/api/team-status" && method === "GET") {
        return {
          body: [
            {
              user_id: stocktakeUserId,
              username: "browser_test",
              display_name: "Browser Test User",
              role: "staff",
              work_status: currentUserOnline ? workStatus : "offline",
              avatar_emoji: avatarEmoji,
              avatar_color: avatarColor,
            },
            {
              user_id: stocktakeUserId + 1,
              username: "colleague",
              display_name: "Test Colleague",
              role: "cashier",
              work_status: "offline",
              avatar_emoji: "✨",
              avatar_color: "teal",
              is_online: false,
            },
          ],
        };
      }
      if (path === "/api/me/avatar/image" && method === "PUT") {
        avatarEmoji = null;
        hasAvatarImage = true;
        return {
          body: {
            avatar_emoji: null,
            avatar_color: avatarColor,
            has_avatar: true,
          },
        };
      }
      if (path === "/api/me/avatar" && method === "DELETE") {
        avatarEmoji = null;
        avatarColor = "sage";
        hasAvatarImage = false;
        return {
          body: {
            avatar_emoji: null,
            avatar_color: avatarColor,
            has_avatar: false,
          },
        };
      }
      if (path === "/api/me/avatar" && method === "GET" && hasAvatarImage) {
        return { contentType: "image/png", rawBody: png };
      }
      return undefined;
    },
  );

  await page.goto("/purchasing.html");
  await expect(page.locator(".profile-avatar")).toHaveText("🎨");
  await expect
    .poll(() =>
      requests.some(
        (request) =>
          request.path === "/api/me/presence" && request.method === "POST",
      ),
    )
    .toBe(true);
  await page.locator(".profile-trigger").click();
  await expect(
    page.getByRole("button", { name: "ใช้สี เขียวหม่น" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "ใช้สี ฟ้าหม่น" }).click();
  await expect(page.locator(".profile-avatar-status")).toHaveText("บันทึกแล้ว");
  await expect(page.locator(".profile-avatar")).toHaveText("B");
  await expect(page.locator(".profile-avatar")).toHaveAttribute(
    "data-avatar-color",
    "blue",
  );
  await page.reload();
  await expect(page.locator(".profile-avatar")).toHaveText("B");
  await expect(page.locator(".profile-avatar")).toHaveAttribute(
    "data-avatar-color",
    "blue",
  );
  await page.locator(".profile-trigger").click();
  await expect(
    page.getByRole("button", { name: "ใช้สี ฟ้าหม่น" }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.locator(".profile-avatar-file-input").setInputFiles({
    name: "avatar.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.locator(".profile-avatar img")).toBeVisible();
  expect(
    requests.find((request) => request.path === "/api/me/avatar/image")
      .contentType,
  ).toBe("image/png");

  await page.getByRole("button", { name: "ใช้อักษรย่อ" }).click();
  await expect(page.locator(".profile-avatar")).toHaveText("B");
  await expect(page.locator(".profile-avatar")).toHaveAttribute(
    "data-avatar-color",
    "sage",
  );
  expect(
    requests.some(
      (request) =>
        request.path === "/api/me/avatar" && request.method === "DELETE",
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "ตั้งสถานะ พักอยู่" }).click();
  await expect(page.locator(".profile-current-status")).toContainText(
    "พักอยู่",
  );
  await expect(page.locator(".profile-work-status-feedback")).toHaveText(
    "บันทึกสถานะแล้ว",
  );
  await page.reload();
  await expect(page.locator(".profile-current-status")).toContainText(
    "พักอยู่",
  );
  await page.locator(".profile-trigger").click();
  await expect(
    page.getByRole("button", { name: "ตั้งสถานะ พักอยู่" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "ดูสถานะทีม" }).click();
  const teamDialog = page.getByRole("dialog", { name: "สถานะทีม" });
  await expect(teamDialog.getByText("Browser Test User")).toBeVisible();
  await expect(teamDialog.getByText("Test Colleague")).toBeVisible();
  await expect(
    teamDialog.locator(".team-status-member-avatar").nth(1),
  ).toHaveAttribute("data-avatar-color", "teal");
  await expect(
    teamDialog.locator(".team-status-badge.status-offline"),
  ).toContainText("ออฟไลน์");
  await teamDialog.getByRole("button", { name: "กรองสถานะ พักอยู่" }).click();
  await expect(teamDialog.getByText("Browser Test User")).toBeVisible();
  await expect(teamDialog.getByText("Test Colleague")).toHaveCount(0);
  await teamDialog.getByRole("button", { name: "กรองสถานะ ออฟไลน์" }).click();
  await expect(teamDialog.getByText("Test Colleague")).toBeVisible();
  await expect(teamDialog.getByText("Browser Test User")).toHaveCount(0);
  await teamDialog.getByRole("button", { name: "กรองสถานะ ทั้งหมด" }).click();
  const teamStatusRequestCount = requests.filter(
    (request) => request.path === "/api/team-status",
  ).length;
  currentUserOnline = false;
  await page.evaluate(() =>
    window.sidebarRefreshEvents.dispatchEvent(new Event("team-status-refresh")),
  );
  await expect
    .poll(
      () =>
        requests.filter((request) => request.path === "/api/team-status")
          .length,
    )
    .toBe(teamStatusRequestCount + 1);
  await expect(
    teamDialog
      .locator(".team-status-member")
      .filter({ hasText: "Browser Test User" })
      .locator(".team-status-badge"),
  ).toContainText("ออฟไลน์");
  await teamDialog.getByRole("button", { name: "ปิดหน้าต่างสถานะทีม" }).click();
});

test("POS checkout adds products to the cart and submits the selected quantities", async ({
  page,
}) => {
  const product = {
    product_id: 11,
    sku: "NB-11",
    product_name: "Test Notebook",
    category_name: "Paper",
    sell_price: 10,
    current_stock: 3,
    is_active: true,
  };
  const requests = await mockApi(
    page,
    permissions({ can_use_pos: true }),
    async ({ path, method }) => {
      if (path === "/api/products" && method === "GET") {
        return { body: [product] };
      }
      if (path === "/api/checkout" && method === "POST") {
        return { body: { sale: { sale_id: 501 } } };
      }
      if (path === "/api/sales/501") {
        return {
          body: {
            sale: {
              sale_id: 501,
              total_amount: 20,
              gross_total_amount: 20,
              status: "completed",
              created_at: new Date().toISOString(),
              seller_username: "browser_test",
            },
            items: [
              {
                product_name: product.product_name,
                sku: product.sku,
                quantity: 2,
                unit_price: 10,
                subtotal: 20,
              },
            ],
          },
        };
      }
      return undefined;
    },
  );

  await page.goto("/pos.html");
  await expect(page.locator("#pos-product-grid")).toContainText(
    "Test Notebook",
  );
  const addButton = page.getByRole("button", { name: /เพิ่มในตะกร้า/ });
  await addButton.click();
  const decreaseQuantity = page.getByRole("button", {
    name: "ลดจำนวน Test Notebook",
  });
  const increaseQuantity = page.getByRole("button", {
    name: "เพิ่มจำนวน Test Notebook",
  });
  await expect(decreaseQuantity).toBeDisabled();
  await increaseQuantity.click();
  await expect(page.locator("#cart-count")).toHaveText("2 ชิ้น");
  await decreaseQuantity.click();
  await expect(page.locator("#cart-count")).toHaveText("1 ชิ้น");
  await increaseQuantity.click();
  await expect(page.locator("#cart-total")).toHaveText("20.00 ฿");
  await page.locator("#checkout-button").click();

  await expect(page.locator("#cart-count")).toHaveText("0 ชิ้น");
  await expect(page.locator(".app-toast")).toContainText("ชำระเงินสำเร็จ");
  const checkout = requests.find(
    (request) => request.path === "/api/checkout" && request.method === "POST",
  );
  expect(checkout.body).toEqual({
    items: [{ product_id: 11, quantity: 2 }],
  });
});

test("product editor previews and uploads a product image", async ({ page }) => {
  const product = {
    product_id: 51,
    sku: "PHOTO-51",
    product_name: "ภาพทดสอบ",
    category_id: null,
    cost_price: 5,
    sell_price: 10,
    current_stock: 8,
    reorder_point: 2,
    is_active: true,
    has_image: false,
  };
  const requests = await mockApi(
    page,
    permissions({ can_manage_inventory: true }),
    async ({ path, method }) => {
      if (path === "/api/products" && method === "GET") {
        return { body: [product] };
      }
      if (path === "/api/products/51/image" && method === "PUT") {
        return { body: { has_image: true } };
      }
      return undefined;
    },
  );

  await page.goto("/product-edit.html?id=51");
  const imageFile = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/eWQAAAAASUVORK5CYII=",
    "base64",
  );
  await page.locator("#product-image-file").setInputFiles({
    name: "product.png",
    mimeType: "image/png",
    buffer: imageFile,
  });
  await expect(page.locator("#product-image-preview")).toBeVisible();
  await expect(page.locator("#save-product-image")).toBeEnabled();
  await page.locator("#save-product-image").click();
  await expect(page.locator("#product-image-status")).toHaveText(
    "บันทึกรูปสินค้าเรียบร้อยแล้ว",
  );
  const upload = requests.find(
    (request) =>
      request.path === "/api/products/51/image" && request.method === "PUT",
  );
  expect(upload.contentType).toBe("image/png");
  await expect(page.locator("#remove-product-image")).toBeVisible();
});

test("POS product selection paginates six cards and scrolls to the first item", async ({
  page,
}) => {
  const products = Array.from({ length: 13 }, (_, index) => ({
    product_id: index + 1,
    sku: `POS-${index + 1}`,
    product_name: `POS Product ${index + 1}`,
    category_name: index < 7 ? "Paper" : "Tools",
    sell_price: 10,
    current_stock: 20,
    is_active: true,
    has_image: index === 0,
    image_updated_at: index === 0 ? "2026-10-07T10:00:00.000Z" : null,
  }));
  await mockApi(
    page,
    permissions({ can_use_pos: true, can_view_sales: true }),
    async ({ path }) => {
      if (path === "/api/products") return { body: products };
      if (path === "/api/sales") return { body: [] };
      if (path === "/api/sales-summary") {
        return {
          body: { total_amount: 0, bill_count: 0, total_quantity: 0 },
        };
      }
      return undefined;
    },
  );

  await page.goto("/pos.html");
  const cards = page.locator("#pos-product-grid .pos-product-card");
  await expect(cards).toHaveCount(6);
  const productImage = page.locator(".pos-product-image").first();
  await expect(productImage).toHaveAttribute(
    "src",
    /\/api\/products\/1\/image\?v=/,
  );
  await expect(productImage).toHaveCSS("object-fit", "contain");
  const imageFrame = page.locator(".pos-product-image-wrap").first();
  const { width, height } = await imageFrame.boundingBox();
  expect(width / height).toBeCloseTo(4 / 3, 1);
  await expect(page.locator("#pos-product-page-description")).toHaveText(
    "แสดง 6 จาก 13 รายการ",
  );
  await expect(page.locator("#pos-product-page-number")).toHaveText("1 / 3");

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator("#pos-product-next-page").click();
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toContainText("POS Product 7");
  await expect(page.locator("#pos-product-page-number")).toHaveText("2 / 3");
  await expect
    .poll(() =>
      cards.first().evaluate((element) => element.getBoundingClientRect().top),
    )
    .toBeGreaterThanOrEqual(90);
  await expect
    .poll(() =>
      cards.first().evaluate((element) => element.getBoundingClientRect().top),
    )
    .toBeLessThan(120);

  await page.locator("#pos-product-search").fill("POS Product 13");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("POS Product 13");
  await expect(page.locator("#pos-product-page-number")).toHaveText("1 / 1");

  await page.locator("#pos-product-search").fill("");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(cards).toHaveCount(6);
  const tabletCards = await Promise.all(
    [0, 1, 2].map((index) => cards.nth(index).boundingBox()),
  );
  expect(tabletCards[0].y).toBeCloseTo(tabletCards[1].y, 0);
  expect(tabletCards[1].y).toBeCloseTo(tabletCards[2].y, 0);
  await expect(page.locator(".pos-cart-card")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileCards = await Promise.all(
    [0, 1, 2].map((index) => cards.nth(index).boundingBox()),
  );
  expect(mobileCards[0].y).toBeCloseTo(mobileCards[1].y, 0);
  expect(mobileCards[2].y).toBeGreaterThan(mobileCards[0].y);
});

test("POS sales history paginates ten bills and filters by day, month, and year", async ({
  page,
}) => {
  const sales = Array.from({ length: 23 }, (_, index) => ({
    sale_id: 500 - index,
    total_amount: 100 + index,
    status: "completed",
    created_at: new Date(Date.UTC(2026, 9, 5 - index, 12)).toISOString(),
    seller_username: "browser_test",
    item_count: 2,
    total_quantity: 3,
  }));
  const requests = await mockApi(
    page,
    permissions({ can_use_pos: true, can_view_sales: true }),
    async ({ path, url }) => {
      if (path === "/api/products") return { body: [] };
      if (path === "/api/sales-summary") {
        return {
          body: { total_amount: 0, bill_count: 0, total_quantity: 0 },
        };
      }
      if (path === "/api/sales") {
        const period = url.searchParams.get("period");
        if (period === "day") return { body: sales.slice(0, 4) };
        if (period === "month") return { body: sales.slice(0, 12) };
        return { body: sales };
      }
      return undefined;
    },
  );

  await page.goto("/pos.html");
  const rows = page.locator("#sales-list tr");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText("#500");
  await expect(page.locator("#sales-page-description")).toHaveText(
    "แสดง 10 จาก 23 บิล",
  );
  await expect(page.locator("#sales-page-number")).toHaveText("1 / 3");

  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator("#sales-next-page").click();
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText("#490");
  await expect(page.locator("#sales-page-number")).toHaveText("2 / 3");
  await expect
    .poll(() =>
      rows
        .first()
        .evaluate((element) => element.getBoundingClientRect().top),
    )
    .toBeGreaterThanOrEqual(50);
  await expect
    .poll(() =>
      rows
        .first()
        .evaluate((element) => element.getBoundingClientRect().top),
    )
    .toBeLessThan(120);

  await page.locator("#sales-period-filter").selectOption("day");
  await expect(page.locator("#sales-date-filter")).toHaveAttribute(
    "type",
    "date",
  );
  await page.locator("#sales-date-filter").fill("2026-10-05");
  await page.locator("#sales-filter-button").click();
  await expect(rows).toHaveCount(4);
  await expect(page.locator("#sales-page-description")).toHaveText(
    "แสดง 4 จาก 4 บิล",
  );
  const dailyRequest = requests
    .filter((request) => request.path === "/api/sales")
    .at(-1);
  expect(new URL(dailyRequest.url).searchParams.get("period")).toBe("day");
  expect(new URL(dailyRequest.url).searchParams.get("date")).toBe("2026-10-05");

  await page.locator("#sales-period-filter").selectOption("month");
  await expect(page.locator("#sales-date-filter")).toHaveAttribute(
    "type",
    "month",
  );
  await page.locator("#sales-date-filter").fill("2026-10");
  await page.locator("#sales-filter-button").click();
  await expect(rows).toHaveCount(10);
  await expect(page.locator("#sales-page-number")).toHaveText("1 / 2");
  const monthlyRequest = requests
    .filter((request) => request.path === "/api/sales")
    .at(-1);
  expect(new URL(monthlyRequest.url).searchParams.get("period")).toBe("month");
  expect(new URL(monthlyRequest.url).searchParams.get("date")).toBe("2026-10-01");

  await page.locator("#sales-period-filter").selectOption("year");
  await expect(page.locator("#sales-date-filter")).toHaveAttribute(
    "type",
    "number",
  );
  await page.locator("#sales-date-filter").fill("2026");
  await page.locator("#sales-filter-button").click();
  await expect(page.locator("#sales-page-description")).toHaveText(
    "แสดง 10 จาก 23 บิล",
  );
  const yearlyRequest = requests
    .filter((request) => request.path === "/api/sales")
    .at(-1);
  expect(new URL(yearlyRequest.url).searchParams.get("period")).toBe("year");
  expect(new URL(yearlyRequest.url).searchParams.get("date")).toBe("2026-01-01");

  await page.locator("#sales-clear-filters").click();
  await expect(page.locator("#sales-period-filter")).toHaveValue("all");
  await expect(page.locator("#sales-date-filter-wrap")).toBeHidden();
  await expect(page.locator("#sales-page-number")).toHaveText("1 / 3");
});

test("cashier submits a partial return request with the chosen quantity and reason", async ({
  page,
}) => {
  const sale = {
    sale_id: 502,
    status: "completed",
    created_at: new Date().toISOString(),
    seller_username: "browser_test",
    item_count: 1,
    total_quantity: 2,
    total_amount: 20,
  };
  const requests = await mockApi(
    page,
    permissions({ can_use_pos: true, can_view_sales: true }),
    async ({ path, method }) => {
      if (path === "/api/products" && method === "GET") {
        return { body: [] };
      }
      if (path === "/api/sales" && method === "GET") {
        return { body: [sale] };
      }
      if (path === "/api/sales/502" && method === "GET") {
        return {
          body: {
            sale,
            items: [
              {
                item_id: 603,
                product_name: "Test Notebook",
                sku: "NB-11",
                available_quantity: 2,
              },
            ],
          },
        };
      }
      if (path === "/api/sales/502/return-requests" && method === "POST") {
        return { status: 201, body: { message: "ส่งคำขอคืนสินค้าแล้ว" } };
      }
      return undefined;
    },
  );

  await page.goto("/pos.html");
  await page.getByRole("button", { name: "ขอคืนสินค้า" }).click();
  await page.locator(".return-qty-input").fill("1");
  await page.locator("#return-sale-reason").fill("สินค้าเสียหาย");
  await page.locator("#confirm-return-sale").click();

  await expect(page.locator(".app-toast")).toContainText(
    "ส่งคำขอคืนสินค้าแล้ว",
  );
  const request = requests.find(
    (item) =>
      item.path === "/api/sales/502/return-requests" && item.method === "POST",
  );
  expect(request.body).toEqual({
    items: [{ item_id: 603, quantity: 1 }],
    reason: "สินค้าเสียหาย",
  });
});

test("manager inspects returned items and submits the discounted damaged-stock disposition", async ({
  page,
}) => {
  const requests = await mockApi(
    page,
    permissions({ can_manage_inventory: true, can_use_pos: true }),
    async ({ path, method }) => {
      if (path === "/api/sale-return-requests" && method === "GET") {
        return {
          body: [
            {
              request_id: 91,
              sale_id: 502,
              reason: "สินค้าเสียหาย",
              requested_by: "browser_cashier",
              created_at: new Date().toISOString(),
              items: [
                {
                  item_id: 603,
                  product_name: "Test Notebook",
                  sku: "NB-11",
                  quantity: 1,
                  unit_price: 20,
                },
              ],
            },
          ],
        };
      }
      if (
        path === "/api/sale-return-requests/91/approve" &&
        method === "POST"
      ) {
        return { body: { message: "อนุมัติสำเร็จ" } };
      }
      return undefined;
    },
  );

  await page.goto("/return-requests.html");
  await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
  await page
    .getByLabel("ผลตรวจสภาพ Test Notebook")
    .selectOption("damaged");
  await page
    .getByLabel("ราคาขายสินค้าตำหนิ Test Notebook")
    .fill("12");
  await page.getByRole("button", { name: "ยืนยันผลตรวจและอนุมัติ" }).click();

  await expect(page.locator("#return-approval-modal")).toBeHidden();
  const approval = requests.find(
    (request) =>
      request.path === "/api/sale-return-requests/91/approve" &&
      request.method === "POST",
  );
  expect(approval.body).toEqual({
    dispositions: [{ item_id: 603, condition: "damaged", sell_price: 12 }],
  });
});

test("staff starts a stocktake, records a count, saves it, and submits the round", async ({
  page,
}) => {
  let session = null;
  const sessionItems = [
    {
      item_id: 701,
      product_id: 11,
      sku: "NB-11",
      product_name: "Test Notebook",
      previous_stock: 8,
      lot_stock: 8,
      counted_stock: null,
      note: "",
      recount_reason: null,
      is_required: true,
    },
  ];
  const requests = await mockApi(
    page,
    permissions({ can_submit_stocktake: true, can_use_pos: true }),
    async ({ path, method, body }) => {
      if (path === "/api/stocktake-session" && method === "GET") {
        return { body: { session, items: session ? sessionItems : [] } };
      }
      if (path === "/api/stocktake-sessions" && method === "POST") {
        session = {
          session_id: 801,
          title: body.title,
          status: "draft",
          created_by: stocktakeUserId,
        };
        return {
          status: 201,
          body: { message: "เริ่มรอบตรวจนับแล้ว", product_count: 1 },
        };
      }
      if (path === "/api/stocktake-sessions/801/items" && method === "PUT") {
        for (const item of body.items) {
          Object.assign(
            sessionItems.find(
              (sessionItem) => sessionItem.item_id === item.item_id,
            ),
            item,
          );
        }
        return { body: { message: "บันทึกร่างแล้ว" } };
      }
      if (path === "/api/stocktake-sessions/801/submit" && method === "POST") {
        session.status = "submitted";
        return { body: { message: "ส่งผลตรวจนับแล้ว" } };
      }
      return undefined;
    },
  );

  await page.addInitScript(() => {
    window.__stocktakeCountInputEvents = 0;
    document.addEventListener(
      "input",
      (event) => {
        if (event.target.matches(".stocktake-table input[type=number]")) {
          window.__stocktakeCountInputEvents += 1;
        }
      },
      true,
    );
  });
  await page.goto("/stocktake.html");
  await page.locator("#start-stocktake-button").click();
  await expect(page.locator("#active-stocktake-session")).toBeVisible();
  const countInput = page.locator(".stocktake-table tbody input[type=number]");
  await expect(page.locator(".stocktake-system-stock")).toContainText("8 ชิ้น");
  await expect(page.locator(".stocktake-system-stock")).toContainText(
    "ล็อต 8 ชิ้น",
  );
  await countInput.fill("10");
  await expect
    .poll(() => page.evaluate(() => window.__stocktakeCountInputEvents))
    .toBe(1);
  await expect(page.locator("#stocktake-progress-label")).toHaveText(
    "นับแล้ว 1/1 รายการ",
  );
  await expect(page.locator(".stocktake-line-variance.is-over")).toHaveText(
    "+2 ชิ้น",
  );
  await expect(page.locator("#stocktake-variance-summary")).toContainText(
    "เพิ่ม 2",
  );
  await page.locator("#submit-stocktake-session").click();
  const confirmation = page.locator(".app-dialog-confirm");
  await expect(confirmation).toBeVisible();
  await confirmation.locator(".app-dialog-submit").click();

  await expect(page.locator("#stocktake-status")).toContainText("ส่งแล้ว");
  const draftSave = requests.find(
    (request) =>
      request.path === "/api/stocktake-sessions/801/items" &&
      request.method === "PUT",
  );
  expect(draftSave.body.items).toEqual([
    { item_id: 701, counted_stock: 10, note: "" },
  ]);
  expect(
    requests.some(
      (request) =>
        request.path === "/api/stocktake-sessions/801/submit" &&
        request.method === "POST",
    ),
  ).toBe(true);
});

test("stocktake history opens a printable report with balances and signatures", async ({
  page,
}) => {
  const session = {
    session_id: 905,
    title: "ตรวจนับประจำเดือน ตุลาคม 2569",
    status: "approved",
    created_at: "2026-10-01T02:00:00.000Z",
    submitted_at: "2026-10-01T03:00:00.000Z",
    decided_at: "2026-10-01T04:00:00.000Z",
    created_by: "staff_test",
    submitted_by: "staff_test",
    decided_by: "manager_test",
    decision_note: "ตรวจสอบแล้ว",
  };
  await mockApi(
    page,
    permissions({ can_submit_stocktake: true }),
    async ({ path }) => {
      if (path === "/api/stocktake-session-history") {
        return {
          body: [
            {
              session_id: session.session_id,
              title: session.title,
              status: session.status,
              created_at: session.created_at,
              submitted_at: session.submitted_at,
              decided_at: session.decided_at,
              created_by: session.created_by,
              submitted_by: session.submitted_by,
              decided_by: session.decided_by,
              product_count: 1,
              variance_count: 1,
            },
          ],
        };
      }
      if (path === `/api/stocktake-session-history/${session.session_id}`) {
        return {
          body: {
            session,
            items: Array.from({ length: 13 }, (_, index) => ({
              product_id: 11 + index,
              sku: index === 0 ? "NB-11" : `IT-${index + 1}`,
              product_name:
                index === 0 ? "Test Notebook" : `Test Item ${index + 1}`,
              previous_stock: 8 + index,
              lot_stock: 8 + index,
              counted_stock: index === 0 ? 10 : 8 + index,
              difference: index === 0 ? 2 : 0,
              note: index === 0 ? "พบสินค้าเพิ่ม" : "",
              recount_reason: null,
              is_required: true,
            })),
          },
        };
      }
      return undefined;
    },
  );

  await page.goto("/stocktake.html");
  await page.getByRole("button", { name: "ดูรายละเอียด" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "พิมพ์รายงาน" }).click();
  const printPage = await popupPromise;
  await expect(
    printPage.getByRole("heading", { name: "รายงานผลการตรวจนับสต็อก" }),
  ).toBeVisible();
  await expect(printPage.locator(".report")).toContainText(session.title);
  await expect(printPage.locator(".report")).toContainText("Test Notebook");
  await expect(printPage.locator(".report")).toContainText("+2");
  await expect(printPage.locator(".report")).toContainText("manager_test");
  await printPage.emulateMedia({ media: "print" });
  const reportPdf = await printPage.pdf({
    format: "A4",
    landscape: true,
    printBackground: true,
  });
  const pageCount = (
    reportPdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []
  ).length;
  expect(pageCount).toBe(1);
  await printPage.close();
});

test("inventory user submits a product deletion request with a reason", async ({
  page,
}) => {
  const product = {
    product_id: 34,
    sku: "DEL-34",
    product_name: "Test Product",
    category_id: 1,
    category_name: "Paper",
    cost_price: 10,
    sell_price: 25,
    current_stock: 4,
    reorder_point: 2,
    is_active: true,
  };
  const requests = await mockApi(
    page,
    permissions({ can_manage_inventory: true }),
    async ({ path, method }) => {
      if (path === "/api/products" && method === "GET") {
        return { body: [product] };
      }
      if (path === "/api/categories")
        return { body: [{ category_id: 1, category_name: "Paper" }] };
      if (path === "/api/products/34/delete-requests" && method === "POST") {
        return {
          status: 201,
          body: { message: "ส่งคำขอลบสินค้าแล้ว รออนุมัติ" },
        };
      }
      return undefined;
    },
  );

  await page.goto("/product-edit.html?id=34");
  await expect(page.locator("#product-heading")).toHaveText("Test Product");
  await page.locator("#delete-button").click();
  await expect(page.locator("#delete-modal")).toBeVisible();
  await page.locator("#delete-reason").fill("สินค้าชำรุด");
  await page.locator("#confirm-delete-button").click();

  await expect(page.locator("#page-status")).toContainText(
    "ส่งคำขอลบสินค้าแล้ว",
  );
  await expect(page.locator("#delete-modal")).toBeHidden();
  const request = requests.find(
    (item) =>
      item.path === "/api/products/34/delete-requests" &&
      item.method === "POST",
  );
  expect(request.body).toEqual({ reason: "สินค้าชำรุด" });
});

test("purchase order combines products and applies supplier-specific costs", async ({
  page,
}) => {
  const products = [
    {
      product_id: 21,
      sku: "PEN-21",
      product_name: "ปากกาทดสอบ",
      cost_price: 14,
      current_stock: 3,
      reorder_point: 5,
    },
    {
      product_id: 22,
      sku: "PAD-22",
      product_name: "สมุดทดสอบ",
      cost_price: 9,
      current_stock: 2,
      reorder_point: 5,
    },
  ];
  let submittedOrder;
  const requests = await mockApi(
    page,
    permissions({ can_manage_purchasing: true }),
    async ({ path, method, body }) => {
      if (path === "/api/products") return { body: products };
      if (path === "/api/suppliers" && method === "GET") {
        return {
          body: [
            {
              supplier_id: 5,
              supplier_name: "บริษัททดสอบ",
              contact_name: "คุณทดสอบ",
              phone: "020000000",
              order_count: 0,
              product_count: 2,
            },
            {
              supplier_id: 6,
              supplier_name: "ร้านราคาสูง",
              contact_name: "คุณร้าน",
              phone: "021111111",
              order_count: 0,
              product_count: 2,
            },
          ],
        };
      }
      if (path === "/api/products/21/supplier-offers") {
        return {
          body: [
            {
              supplier_id: 5,
              supplier_name: "บริษัททดสอบ",
              contact_name: "คุณทดสอบ",
              unit_cost: "12.50",
              min_order_quantity: 2,
              lead_time_days: 3,
              price_source: "catalog",
            },
            {
              supplier_id: 6,
              supplier_name: "ร้านราคาสูง",
              unit_cost: "13.50",
              min_order_quantity: 1,
              lead_time_days: 5,
              price_source: "history",
            },
          ],
        };
      }
      if (path === "/api/products/22/supplier-offers") {
        return {
          body: [
            {
              supplier_id: 5,
              supplier_name: "บริษัททดสอบ",
              contact_name: "คุณทดสอบ",
              unit_cost: "8.00",
              min_order_quantity: 1,
              lead_time_days: 3,
              price_source: "catalog",
            },
            {
              supplier_id: 6,
              supplier_name: "ร้านราคาสูง",
              contact_name: "คุณร้าน",
              unit_cost: "9.00",
              min_order_quantity: 1,
              lead_time_days: 5,
              price_source: "history",
            },
          ],
        };
      }
      if (path === "/api/suppliers/5/products") {
        return {
          body: products.map((product, index) => ({
            ...product,
            supplier_sku: `V-${product.sku}`,
            unit_cost: index === 0 ? "12.50" : "8.00",
            min_order_quantity: index === 0 ? 2 : 1,
            lead_time_days: 3,
          })),
        };
      }
      if (path === "/api/purchase-orders" && method === "POST") {
        submittedOrder = body;
        return {
          status: 201,
          body: {
            message: "สร้างใบสั่งซื้อสำเร็จ",
            order: { po_id: 51 },
          },
        };
      }
      return undefined;
    },
  );

  await page.goto("/purchasing.html");
  await page.locator("#purchase-product-picker").selectOption("21");
  await expect(page.locator("#supplier-offer-modal")).toBeVisible();
  await expect(page.locator(".supplier-offer-option")).toHaveCount(2);
  await expect(page.locator(".supplier-offer-option").first()).toContainText(
    "12.50 ฿",
  );
  await expect(page.locator(".supplier-cheapest-badge")).toContainText(
    "ราคาต่ำสุด",
  );
  await page
    .locator(".supplier-offer-option")
    .filter({ hasText: "บริษัททดสอบ" })
    .click();
  await expect(page.locator("#supplier-offer-modal")).toBeHidden();
  await expect(page.locator("#purchase-supplier-info")).toContainText(
    "บริษัททดสอบ",
  );
  await page.locator("#purchase-product-picker").selectOption("22");
  await expect(page.locator("#supplier-offer-modal")).toBeVisible();
  await expect(
    page
      .locator(".supplier-offer-option")
      .filter({ hasText: "ร้านราคาสูง" }),
  ).toBeDisabled();
  await page
    .locator(".supplier-offer-option")
    .filter({ hasText: "บริษัททดสอบ" })
    .click();

  const lines = page.locator(".purchase-line-row");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0).locator(".purchase-line-cost")).toHaveValue("12.5");
  await expect(lines.nth(0).locator(".purchase-line-quantity")).toHaveValue("2");
  await expect(lines.nth(1).locator(".purchase-line-cost")).toHaveValue("8");
  await lines.nth(0).locator(".purchase-line-quantity").fill("3");
  await lines.nth(1).locator(".purchase-line-quantity").fill("4");
  await page.locator("#shipping_cost").fill("10");
  await expect(page.locator("#purchase-estimate-value")).toHaveText("79.50 ฿");

  await page.locator("#document_no").fill("QUOTE-TEST-51");
  await page.locator("#purchase-form button[type=submit]").click();
  await expect(page.locator("#inline-banner")).toContainText(
    "สร้างใบสั่งซื้อสำเร็จ",
  );
  expect(submittedOrder).toEqual({
    supplier_id: "5",
    document_no: "QUOTE-TEST-51",
    items: [
      { product_id: 21, quantity: 3, unit_cost: 12.5 },
      { product_id: 22, quantity: 4, unit_cost: 8 },
    ],
    shipping_cost: "10",
    notes: "",
  });
  expect(
    requests.some(
      (request) =>
        request.path === "/api/products/21/supplier-offers" &&
        request.method === "GET",
    ),
  ).toBe(true);
});

test("supplier history groups every product line under one purchase order", async ({
  page,
}) => {
  const orderLines = [
    {
      po_id: 20,
      supplier_id: 5,
      supplier_name: "บริษัททดสอบ",
      status: "received",
      order_date: "2026-10-07T12:00:00.000Z",
      product_name: "ปากกาทดสอบ",
      sku: "PEN-21",
      quantity: 100,
      unit_cost: "9.00",
      shipping_per_unit: "0",
      document_no: null,
    },
    {
      po_id: 20,
      supplier_id: 5,
      supplier_name: "บริษัททดสอบ",
      status: "received",
      order_date: "2026-10-07T12:00:00.000Z",
      product_name: "สมุดทดสอบ",
      sku: "PAD-22",
      quantity: 100,
      unit_cost: "7.50",
      shipping_per_unit: "0",
      document_no: null,
    },
    {
      po_id: 20,
      supplier_id: 5,
      supplier_name: "บริษัททดสอบ",
      status: "received",
      order_date: "2026-10-07T12:00:00.000Z",
      product_name: "ยางลบทดสอบ",
      sku: "ER-23",
      quantity: 100,
      unit_cost: "3.00",
      shipping_per_unit: "0",
      document_no: null,
    },
    {
      po_id: 19,
      supplier_id: 5,
      supplier_name: "บริษัททดสอบ",
      status: "received",
      order_date: "2026-10-06T12:00:00.000Z",
      product_name: "ปากกาทดสอบ",
      sku: "PEN-21",
      quantity: 50,
      unit_cost: "10.00",
      shipping_per_unit: "0",
      document_no: "INV-19",
    },
  ];
  await mockApi(
    page,
    permissions({ can_manage_purchasing: true }),
    async ({ path, method, url }) => {
      if (path === "/api/suppliers" && method === "GET") {
        return {
          body: [
            {
              supplier_id: 5,
              supplier_name: "บริษัททดสอบ",
              contact_name: "คุณทดสอบ",
              order_count: 2,
              product_count: 3,
            },
          ],
        };
      }
      if (path === "/api/purchase-orders") {
        return {
          body: url.searchParams.get("status") === "all" ? orderLines : [],
        };
      }
      return undefined;
    },
  );

  await page.goto("/purchasing.html");
  await page
    .locator(".supplier-select-button")
    .filter({ hasText: "บริษัททดสอบ" })
    .click();

  const historyRows = page.locator("#supplier-history-list tr");
  await expect(historyRows).toHaveCount(2);
  const firstOrder = historyRows.filter({ hasText: "ดูคำสั่งซื้อ #20" });
  await expect(firstOrder).toHaveCount(1);
  await expect(firstOrder).toContainText("ปากกาทดสอบ");
  await expect(firstOrder).toContainText("สมุดทดสอบ");
  await expect(firstOrder).toContainText("ยางลบทดสอบ");
  await expect(firstOrder).toContainText("300 ชิ้น");
  await expect(firstOrder).toContainText("3 รายการสินค้า");
  await expect(firstOrder).toContainText("1,950.00 ฿");
  await expect(firstOrder.locator("a")).toHaveCount(1);
  await expect(
    historyRows.filter({ hasText: "ดูคำสั่งซื้อ #19" }),
  ).toHaveCount(1);
});

test("receiving a multi-line purchase order records the quantity for each product", async ({
  page,
}) => {
  const lines = [
    {
      po_id: 61,
      po_item_id: 101,
      supplier_id: 5,
      status: "pending",
      order_date: new Date().toISOString(),
      received_at: null,
      supplier_name: "บริษัททดสอบ",
      supplier_contact: "020000000",
      document_no: "PO-61",
      shipping_cost: "10",
      product_id: 21,
      product_name: "ปากกาทดสอบ",
      sku: "PEN-21",
      unit_cost: "12.50",
      quantity: 5,
      quantity_ordered: 5,
      quantity_received: 0,
      quantity_remaining: 5,
      shipping_per_unit: "1.00",
    },
    {
      po_id: 61,
      po_item_id: 102,
      supplier_id: 5,
      status: "pending",
      order_date: new Date().toISOString(),
      received_at: null,
      supplier_name: "บริษัททดสอบ",
      supplier_contact: "020000000",
      document_no: "PO-61",
      shipping_cost: "10",
      product_id: 22,
      product_name: "สมุดทดสอบ",
      sku: "PAD-22",
      unit_cost: "8.00",
      quantity: 6,
      quantity_ordered: 6,
      quantity_received: 0,
      quantity_remaining: 6,
      shipping_per_unit: "1.00",
    },
  ];
  let received = false;
  let submittedReceipt;
  await mockApi(
    page,
    permissions({ can_manage_purchasing: true }),
    async ({ path, method, body, url }) => {
      if (path === "/api/purchase-orders" && method === "GET") {
        return {
          body: url.searchParams.get("status") === "pending" && !received
            ? lines
            : [],
        };
      }
      if (
        path === "/api/purchase-orders/61/receive" &&
        method === "POST"
      ) {
        submittedReceipt = body;
        received = true;
        return {
          body: { message: "รับสินค้าบางส่วนเข้าสต็อกสำเร็จ", status: "partially_received" },
        };
      }
      return undefined;
    },
  );

  await page.goto("/receiving.html");
  await expect(page.locator("#pending-list tr[data-po-id='61']")).toHaveCount(1);
  await expect(page.locator("#pending-list tr[data-po-id='61']")).toContainText(
    "ปากกาทดสอบ",
  );
  await expect(page.locator("#pending-list tr[data-po-id='61']")).toContainText(
    "สมุดทดสอบ",
  );
  await expect(page.locator("#pending-count")).toHaveText("1 ใบ");
  await expect(
    page.locator("#pending-list tr[data-po-id='61'] button"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "ตรวจรับเข้าสต็อก" }).first().click();
  await expect(page.locator("#modal-order-lines tr")).toHaveCount(2);
  await page.locator(".receive-line-quantity").nth(0).fill("2");
  await page.locator(".receive-line-quantity").nth(1).fill("0");
  await page.locator("#confirm-receive-button").click();
  await expect(page.locator(".app-toast")).toContainText(
    "รับสินค้าบางส่วนเข้าสต็อกสำเร็จ",
  );
  expect(submittedReceipt).toEqual({
    receive_items: [
      { po_item_id: 101, receive_quantity: 2 },
      { po_item_id: 102, receive_quantity: 0 },
    ],
    close_remaining: false,
  });
});
