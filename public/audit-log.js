(() => {
  "use strict";

  const actionLabels = {
    "checkout.completed": "ขายสินค้า",
    "settings.updated": "แก้ไขข้อมูลร้านค้า",
    "sale.cancelled": "ยกเลิกบิล / คืนสินค้า",
    "sale.return_requested": "ส่งคำขอคืนสินค้า",
    "sale.return_approved": "อนุมัติคืนสินค้า",
    "sale.return_rejected": "ไม่อนุมัติคำขอคืนสินค้า",
    "sale.items_returned": "คืนสินค้าเข้าสต็อก",
    "product.created": "เพิ่มสินค้า",
    "product.updated": "แก้ไขสินค้า",
    "product.deleted": "ลบสินค้า",
    "product.delete_requested": "ส่งคำขอลบสินค้า",
    "product.delete_rejected": "ไม่อนุมัติคำขอลบสินค้า",
    "stocktake.requested": "ส่งผลตรวจนับสต็อก",
    "stocktake.rejected": "ไม่อนุมัติผลตรวจนับสต็อก",
    "stocktake.session_created": "เริ่มรอบตรวจนับ",
    "stocktake.session_submitted": "ส่งรอบตรวจนับ",
    "stocktake.session_approved": "อนุมัติรอบตรวจนับ",
    "stocktake.session_rejected": "ไม่อนุมัติรอบตรวจนับ",
    "stocktake.session_cancelled": "ยกเลิกรอบตรวจนับ",
    "stocktake.recount_requested": "ส่งรายการกลับให้นับใหม่",
    "stock.restocked": "เติมสต็อก",
    "stock.counted": "ตรวจนับสต็อก",
    "stock.reconciled": "ปรับยอดสต็อก",
    "supplier.created": "เพิ่มซัพพลายเออร์",
    "supplier.product_price_updated": "ปรับปรุงราคาสินค้าซัพพลายเออร์",
    "purchase.created": "สร้างคำสั่งซื้อ",
    "purchase.received": "รับสินค้าเข้าคลัง",
    "purchase.partially_received": "รับสินค้าเข้าคลังบางส่วน",
    "purchase.cancelled_remaining": "ปิดยอดสินค้าค้างส่ง",
    "role.created": "เพิ่ม Role",
    "role.updated": "แก้ไข Role",
    "role.deleted": "ลบ Role",
    "user.created": "เพิ่มผู้ใช้",
    "user.updated": "แก้ไขผู้ใช้",
    "user.deleted": "ลบผู้ใช้",
    "user.deactivated": "ปิดบัญชีผู้ใช้",
    "user.activated": "เปิดใช้งานบัญชีผู้ใช้",
  };
  const entityLabels = {
    product: "สินค้า",
    product_delete_request: "คำขอลบสินค้า",
    stocktake_session: "รอบตรวจนับ",
    purchase_order: "คำสั่งซื้อ",
    sale: "บิลขาย",
    sale_return_request: "คำขอคืนสินค้า",
    supplier: "ซัพพลายเออร์",
    user: "ผู้ใช้",
    role: "Role",
    shop_settings: "ตั้งค่าร้านค้า",
  };
  const pageSize = 25;
  let logs = [];
  let users = [];
  let page = 1;

  const elements = {
    actorCount: document.getElementById("audit-actor-count"),
    actionCount: document.getElementById("audit-action-count"),
    actionFilter: document.getElementById("audit-action-filter"),
    dateField: document.getElementById("audit-date-field"),
    dateFilter: document.getElementById("audit-date-filter"),
    dateLabel: document.getElementById("audit-date-label"),
    exportButton: document.getElementById("audit-export"),
    filterForm: document.getElementById("audit-filter-form"),
    latestAction: document.getElementById("audit-latest-action"),
    latestTime: document.getElementById("audit-latest-time"),
    logBody: document.getElementById("audit-log-body"),
    nextButton: document.getElementById("audit-next"),
    pageDescription: document.getElementById("audit-page-description"),
    pageNumber: document.getElementById("audit-page-number"),
    periodFilter: document.getElementById("audit-period-filter"),
    previousButton: document.getElementById("audit-previous"),
    refreshButton: document.getElementById("audit-refresh"),
    resultRange: document.getElementById("audit-result-range"),
    search: document.getElementById("audit-search"),
    status: document.getElementById("audit-status"),
    totalCount: document.getElementById("audit-total-count"),
    userDisplay: document.getElementById("audit-user-display"),
    userFilter: document.getElementById("audit-user-filter"),
  };

  function labelForAction(action) {
    return actionLabels[action] || action.replaceAll(".", " ");
  }

  function getVisibleLogs() {
    const query = elements.search.value.trim().toLocaleLowerCase("th-TH");
    if (!query) return logs;
    return logs.filter((log) => {
      const content = [
        log.username || "ระบบ",
        labelForAction(log.action),
        log.action,
        entityLabels[log.entity_type] || log.entity_type || "",
        log.entity_id || "",
        formatDetails(log),
      ]
        .join(" ")
        .toLocaleLowerCase("th-TH");
      return content.includes(query);
    });
  }

  function formatDetails(log) {
    const details = log.details || {};
    const value = (...keys) => {
      for (const key of keys) {
        if (details[key] !== undefined && details[key] !== null) {
          return details[key];
        }
      }
      return "";
    };
    switch (log.action) {
      case "checkout.completed":
        return `ขาย ${value("itemCount") || 0} รายการ · ${value("totalQuantity") || 0} ชิ้น · ยอด ${formatMoney(value("totalAmount"))}`;
      case "sale.cancelled":
        return `ยกเลิกบิล · ${value("itemCount") || 0} รายการ · ยอด ${formatMoney(value("totalAmount"))}`;
      case "sale.return_requested":
        return `เหตุผล: ${value("reason") || "ไม่ระบุ"} · คำขอ #${value("requestId") || log.entity_id || "-"}`;
      case "sale.return_approved":
      case "sale.items_returned":
        return `คืนสินค้า ${value("returnQuantity") || 0} ชิ้น · มูลค่า ${formatMoney(value("returnAmount"))}`;
      case "sale.return_rejected":
      case "product.delete_rejected":
      case "stocktake.rejected":
      case "stocktake.session_rejected":
        return `เหตุผล: ${value("note") || "ไม่ระบุ"}`;
      case "product.created":
        return `${value("productName") || "สินค้าใหม่"} · SKU ${value("sku") || "-"}`;
      case "product.updated":
        return `${value("productName") || "สินค้า"}${value("previousStock") !== "" ? ` · สต็อก ${value("previousStock")} → ${value("currentStock")}` : " · แก้ไขข้อมูลสินค้า"}`;
      case "product.deleted":
        return `${value("productName") || details.product?.product_name || "นำสินค้าออกจากรายการ"} · SKU ${value("sku") || details.product?.sku || "-"}`;
      case "product.delete_requested":
        return `ขอลบ ${value("productName") || "สินค้า"} · เหตุผล: ${value("reason") || "ไม่ระบุ"}`;
      case "stocktake.session_created":
        return `${value("title") || "รอบตรวจนับ"} · ${value("productCount") || 0} รายการ`;
      case "stocktake.session_approved":
        return `${value("title") || "รอบตรวจนับ"} · ${value("productCount") || 0} รายการ · มีส่วนต่าง ${value("varianceCount") || 0}`;
      case "stocktake.session_submitted":
      case "stocktake.session_cancelled":
        return value("title") || "รอบตรวจนับ";
      case "stocktake.recount_requested":
        return `ส่งกลับให้นับใหม่: ${(Array.isArray(value("products")) ? value("products") : []).join(", ") || "บางรายการ"}`;
      case "stock.counted":
        return `${value("productName") || "สินค้า"} · ก่อนนับ ${value("previousStock")} · นับได้ ${value("countedStock")} · ${value("note") || "บันทึกผลตรวจนับ"}`;
      case "stock.restocked":
        return `เติมสินค้า ${value("quantity") || 0} ชิ้น`;
      case "stock.reconciled":
        return `${value("productName") || "สินค้า"} · ${value("previousStock")} → ${value("correctedStock")} ชิ้น`;
      case "purchase.created":
        {
          const items = Array.isArray(details.items) ? details.items : [];
          if (items.length) {
            const totalQuantity = items.reduce(
              (sum, item) => sum + (Number(item.quantity) || 0),
              0,
            );
            const itemTotal = items.reduce(
              (sum, item) =>
                sum + (Number(item.quantity) || 0) * (Number(item.unitCost) || 0),
              0,
            );
            const shippingCost = Number(value("shippingCost")) || 0;
            const itemSummary = items
              .map(
                (item) =>
                  `${item.productName || "สินค้า"} ${Number(item.quantity) || 0} ชิ้น × ${formatMoney(item.unitCost)}`,
              )
              .join(" · ");
            return `${value("supplierName") || "ซัพพลายเออร์"} · ${items.length} รายการสินค้า (${totalQuantity} ชิ้น) · ${itemSummary} · ค่าสินค้า ${formatMoney(itemTotal)} · ขนส่ง ${formatMoney(shippingCost)} · รวม ${formatMoney(itemTotal + shippingCost)}`;
          }
          return `${value("productName") || "สินค้า"} ${value("quantity") || 0} ชิ้น · ${value("supplierName") || "ซัพพลายเออร์"}`;
        }
      case "purchase.received":
      case "purchase.partially_received": {
        const items = Array.isArray(details.receivedItems)
          ? details.receivedItems
          : [];
        const itemSummary = items
          .map(
            (item) =>
              `${item.productName || "สินค้า"} ${Number(item.quantity) || 0} ชิ้น × ${formatMoney(item.unitCost)}`,
          )
          .join(" · ");
        return `${value("supplierName") || "ซัพพลายเออร์"} · เอกสาร ${value("documentNo") || "-"} · รับ ${value("receivedThisSession", "itemCount") || 0} ชิ้น${itemSummary ? ` · ${itemSummary}` : ""}`;
      }
      case "purchase.cancelled_remaining":
        return `ปิดยอดค้างส่ง · ${value("supplierName") || "ซัพพลายเออร์"}`;
      case "supplier.created":
        return `${value("supplierName") || "ซัพพลายเออร์ใหม่"} · เพิ่มข้อมูลคู่ค้า`;
      case "supplier.product_price_updated": {
        const leadTimeDays = value("leadTimeDays");
        return `${value("supplierName") || "ซัพพลายเออร์"} · ${value("productName") || "สินค้า"} · ต้นทุน ${formatMoney(value("unitCost"))} / ชิ้น · ขั้นต่ำ ${value("minOrderQuantity") || 1} ชิ้น${leadTimeDays === "" ? "" : ` · จัดส่ง ${leadTimeDays} วัน`}`;
      }
      case "user.created":
      case "user.updated":
      case "user.deleted":
        return `${[value("firstName"), value("lastName")].filter(Boolean).join(" ")} (${value("username") || "ผู้ใช้"}) · Role ${value("role") || "-"}`;
      case "user.deactivated":
        return `บัญชี ${value("username") || `#${log.entity_id || "-"}`} · Role ${value("role") || "-"} · สาเหตุ: ${value("reason") || "ไม่มีการบันทึกสาเหตุ"}`;
      case "user.activated":
        return `บัญชี ${value("username") || `#${log.entity_id || "-"}`} · Role ${value("role") || "-"} · เปิดใช้งานอีกครั้ง`;
        return `${value("username") || "ผู้ใช้"} · Role ${value("role") || "-"}`;
      case "role.created":
      case "role.deleted":
        return value("roleName") || String(log.entity_id || "");
      case "role.updated":
        return value("previousName") ? `ชื่อเดิม ${value("previousName")}` : "ปรับปรุงสิทธิ์ Role";
      case "settings.updated":
        return "มีการปรับปรุงข้อมูลร้านค้า";
      default:
        return Object.keys(details).length
          ? Object.entries(details)
              .map(([key, item]) => `${key}: ${typeof item === "object" ? JSON.stringify(item) : item}`)
              .join(" · ")
          : "—";
    }
  }

  function collapseStocktakeSessionLogs(items) {
    const itemLogsBySession = new Map();
    const approvalLogsBySession = new Map();
    const collapsed = [];
    for (const log of items) {
      const details = log.details || {};
      if (log.action === "stock.counted" && details.sessionId != null) {
        const sessionId = String(details.sessionId);
        if (!itemLogsBySession.has(sessionId)) {
          itemLogsBySession.set(sessionId, []);
        }
        itemLogsBySession.get(sessionId).push(log);
      } else if (log.action === "stocktake.session_approved") {
        approvalLogsBySession.set(String(log.entity_id), log);
      } else {
        collapsed.push(log);
      }
    }
    for (const [sessionId, itemLogs] of itemLogsBySession) {
      const approval = approvalLogsBySession.get(sessionId);
      approvalLogsBySession.delete(sessionId);
      const differences = itemLogs.map((log) =>
        Number(log.details?.difference || 0),
      );
      collapsed.push({
        ...(approval || itemLogs[0]),
        action: "stocktake.session_approved",
        entity_type: "stocktake_session",
        entity_id: sessionId,
        details: {
          ...(approval?.details || {}),
          title:
            approval?.details?.title ||
            itemLogs[0].details?.sessionTitle ||
            `รอบตรวจนับ #${sessionId}`,
          productCount: itemLogs.length,
          varianceCount: differences.filter((difference) => difference !== 0)
            .length,
          addedUnits: differences
            .filter((difference) => difference > 0)
            .reduce((sum, difference) => sum + difference, 0),
          removedUnits: differences
            .filter((difference) => difference < 0)
            .reduce((sum, difference) => sum + Math.abs(difference), 0),
        },
      });
    }
    collapsed.push(...approvalLogsBySession.values());
    return collapsed.sort(
      (first, second) =>
        new Date(second.created_at) - new Date(first.created_at),
    );
  }

  function setStatus(message = "", isError = false) {
    elements.status.textContent = message;
    elements.status.hidden = !message;
    elements.status.classList.toggle("is-error", isError);
    elements.status.classList.toggle("is-success", Boolean(message) && !isError);
  }

  async function loadUsers() {
    const response = await fetch("/api/users", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.message || "โหลดรายชื่อผู้ใช้ไม่สำเร็จ");
    }
    users = result;
  }

  function populateFilters() {
    const selectedUser = elements.userFilter.value;
    const usernames = new Map();
    for (const user of users) {
      const fullName = [user.first_name, user.last_name]
        .filter(Boolean)
        .join(" ");
      usernames.set(user.username, fullName ? `${user.username} · ${fullName}` : user.username);
    }
    for (const log of logs) {
      if (log.username && !usernames.has(log.username)) {
        usernames.set(log.username, `${log.username} · บัญชีเดิม`);
      }
    }
    elements.userFilter.replaceChildren(new Option("ทุกคน", ""));
    for (const [username, label] of [...usernames].sort(([a], [b]) => a.localeCompare(b))) {
      elements.userFilter.add(new Option(label, username));
    }
    if (usernames.has(selectedUser)) elements.userFilter.value = selectedUser;

    const selectedAction = elements.actionFilter.value;
    const actions = new Set([
      ...Object.keys(actionLabels),
      ...logs.map((log) => log.action),
    ]);
    elements.actionFilter.replaceChildren(new Option("ทุกกิจกรรม", ""));
    for (const action of [...actions].sort((a, b) =>
      labelForAction(a).localeCompare(labelForAction(b), "th"),
    )) {
      elements.actionFilter.add(new Option(labelForAction(action), action));
    }
    if (actions.has(selectedAction)) elements.actionFilter.value = selectedAction;
  }

  function getFilterParams() {
    const period = elements.periodFilter.value;
    const date = elements.dateFilter.value;
    return new URLSearchParams({
      limit: "5000",
      action: elements.actionFilter.value,
      username: elements.userFilter.value,
      period,
      date: period === "all" ? "" : date,
    });
  }

  async function loadLogs() {
    elements.refreshButton.disabled = true;
    elements.exportButton.disabled = true;
    elements.logBody.innerHTML =
      '<tr><td colspan="5" class="audit-empty">กำลังโหลดประวัติกิจกรรม…</td></tr>';
    try {
      const response = await fetch(`/api/audit-logs?${getFilterParams()}`, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.message || "โหลดประวัติกิจกรรมไม่สำเร็จ");
      }
      logs = collapseStocktakeSessionLogs(result);
      page = 1;
      populateFilters();
      setStatus("");
      render();
      return true;
    } catch (error) {
      logs = [];
      render();
      setStatus(error.message, true);
      return false;
    } finally {
      elements.refreshButton.disabled = false;
      elements.exportButton.disabled = false;
    }
  }

  function makeCell(text, className = "") {
    const cell = document.createElement("td");
    cell.textContent = text;
    if (className) cell.className = className;
    return cell;
  }

  function render() {
    const visibleLogs = getVisibleLogs();
    const pageCount = Math.max(1, Math.ceil(visibleLogs.length / pageSize));
    page = Math.min(page, pageCount);
    const start = (page - 1) * pageSize;
    const pageLogs = visibleLogs.slice(start, start + pageSize);
    const fragment = document.createDocumentFragment();

    if (!pageLogs.length) {
      const row = document.createElement("tr");
      const empty = document.createElement("td");
      empty.colSpan = 5;
      empty.className = "audit-empty";
      empty.textContent = logs.length
        ? "ไม่พบรายการที่ตรงกับคำค้นหา"
        : "ไม่พบประวัติกิจกรรมในเงื่อนไขที่เลือก";
      row.append(empty);
      fragment.append(row);
    } else {
      for (const log of pageLogs) {
        const row = document.createElement("tr");
        const timestamp = new Date(log.created_at);
        const timeCell = document.createElement("td");
        timeCell.className = "audit-time-cell";
        const time = document.createElement("strong");
        time.textContent = timestamp.toLocaleDateString("th-TH", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
        const exactTime = document.createElement("small");
        exactTime.textContent = timestamp.toLocaleTimeString("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
        });
        timeCell.append(time, exactTime);
        row.append(timeCell);

        const actor = log.username || "ระบบ";
        row.append(makeCell(actor, "audit-actor-cell"));
        const actionCell = document.createElement("td");
        const actionPill = document.createElement("span");
        actionPill.className = `audit-action-pill ${getActionTone(log.action)}`;
        actionPill.textContent = labelForAction(log.action);
        actionCell.append(actionPill);
        row.append(actionCell);
        const entity =
          log.entity_type === "shop_settings"
            ? entityLabels.shop_settings
            : log.entity_id
              ? `${entityLabels[log.entity_type] || "รายการ"} #${log.entity_id}`
              : entityLabels[log.entity_type] || "—";
        row.append(makeCell(entity, "audit-entity-cell"));
        row.append(makeCell(formatDetails(log), "audit-detail-cell"));
        fragment.append(row);
      }
    }
    elements.logBody.replaceChildren(fragment);
    elements.totalCount.textContent = visibleLogs.length.toLocaleString("th-TH");
    elements.actionCount.textContent = new Set(
      visibleLogs.map((log) => log.action),
    ).size.toLocaleString("th-TH");
    elements.actorCount.textContent = new Set(
      visibleLogs.map((log) => log.username || "ระบบ"),
    ).size.toLocaleString("th-TH");
    const latestLog = visibleLogs[0];
    elements.latestAction.textContent = latestLog
      ? labelForAction(latestLog.action)
      : "—";
    elements.latestAction.title = latestLog
      ? labelForAction(latestLog.action)
      : "";
    elements.latestTime.textContent = latestLog
      ? `${new Date(latestLog.created_at).toLocaleString("th-TH", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })} · ${latestLog.username || "ระบบ"}`
      : "—";
    elements.resultRange.textContent = visibleLogs.length
      ? `รายการ ${start + 1}–${Math.min(start + pageSize, visibleLogs.length)} จาก ${visibleLogs.length.toLocaleString("th-TH")}`
      : "0 รายการ";
    elements.pageDescription.textContent = `แสดง ${pageLogs.length.toLocaleString("th-TH")} จาก ${visibleLogs.length.toLocaleString("th-TH")} รายการ`;
    elements.pageNumber.textContent = `${page} / ${pageCount}`;
    elements.previousButton.disabled = page <= 1;
    elements.nextButton.disabled = page >= pageCount;
    elements.exportButton.disabled = visibleLogs.length === 0;
  }

  function getActionTone(action) {
    if (action.startsWith("user.") || action.startsWith("role.")) return "tone-blue";
    if (action.startsWith("sale.") || action.startsWith("checkout.")) return "tone-violet";
    if (action.startsWith("stock") || action.startsWith("stocktake.")) return "tone-teal";
    if (action.startsWith("product.")) return "tone-coral";
    return "tone-slate";
  }

  function exportCsv() {
    const visibleLogs = getVisibleLogs();
    if (!visibleLogs.length) return;
    const rows = [
      ["วันและเวลา", "ผู้ทำรายการ", "กิจกรรม", "รายการที่เกี่ยวข้อง", "รายละเอียด"],
      ...visibleLogs.map((log) => [
        new Date(log.created_at).toLocaleString("th-TH"),
        log.username || "ระบบ",
        labelForAction(log.action),
        log.entity_id
          ? `${entityLabels[log.entity_type] || "รายการ"} #${log.entity_id}`
          : entityLabels[log.entity_type] || "",
        formatDetails(log),
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((value) => {
            const safeValue = String(value).replace(/[\r\n]+/g, " ");
            const spreadsheetSafeValue = /^[\s]*[=+\-@]/.test(safeValue)
              ? `'${safeValue}`
              : safeValue;
            return `"${spreadsheetSafeValue.replace(/"/g, '""')}"`;
          })
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    const actionSlug = (
      elements.actionFilter.value || "all-activities"
    ).replaceAll(".", "-");
    const period = elements.periodFilter.value;
    const periodSlug =
      period === "all"
        ? "all-time"
        : `${period}-${elements.dateFilter.value}`;
    link.download = `audit-log-${actionSlug}-${periodSlug}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`ส่งออก ${visibleLogs.length.toLocaleString("th-TH")} รายการเป็น CSV แล้ว`);
  }

  function updateDateFilter() {
    const period = elements.periodFilter.value;
    elements.dateField.hidden = period === "all";
    if (period === "day") {
      elements.dateLabel.textContent = "วันที่";
      elements.dateFilter.type = "date";
    } else if (period === "month") {
      elements.dateLabel.textContent = "เดือน";
      elements.dateFilter.type = "month";
    } else {
      elements.dateLabel.textContent = "ปี";
      elements.dateFilter.type = "number";
      elements.dateFilter.min = "2000";
      elements.dateFilter.max = String(new Date().getFullYear());
      elements.dateFilter.placeholder = "YYYY";
    }
    elements.dateFilter.required = period !== "all";
  }

  async function checkAuth() {
    try {
      const response = await fetch("/api/me", { cache: "no-store" });
      const data = await response.json();
      if (!data.loggedIn) {
        window.location.replace("/login.html");
        return;
      }
      if (!data.permissions?.can_manage_users) {
        window.location.replace("/pos.html");
        return;
      }
      elements.userDisplay.textContent = `${data.user.username} (${data.user.role})`;
      document.body.style.visibility = "visible";
      await loadUsers();
      await loadLogs();
      window.setInterval(loadLogs, 30000);
    } catch (error) {
      setStatus(error.message || "ตรวจสอบสิทธิ์ผู้ใช้ไม่สำเร็จ", true);
      document.body.style.visibility = "visible";
    }
  }

  elements.filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (elements.periodFilter.value !== "all" && !elements.dateFilter.value) {
      setStatus("กรุณาเลือกวันที่ ช่วงเดือน หรือปีที่ต้องการ", true);
      return;
    }
    await loadLogs();
  });
  elements.periodFilter.addEventListener("change", updateDateFilter);
  elements.search.addEventListener("input", () => {
    page = 1;
    render();
  });
  elements.refreshButton.addEventListener("click", loadLogs);
  elements.exportButton.addEventListener("click", exportCsv);
  elements.previousButton.addEventListener("click", () => {
    page = Math.max(1, page - 1);
    render();
    document
      .querySelector(".audit-table-panel")
      .scrollIntoView({ behavior: "smooth", block: "start" });
  });
  elements.nextButton.addEventListener("click", () => {
    page += 1;
    render();
    document
      .querySelector(".audit-table-panel")
      .scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("audit-reset").addEventListener("click", () => {
    elements.filterForm.reset();
    elements.periodFilter.value = "all";
    elements.dateFilter.value = "";
    elements.search.value = "";
    updateDateFilter();
    loadLogs();
  });

  updateDateFilter();
  checkAuth();
})();
