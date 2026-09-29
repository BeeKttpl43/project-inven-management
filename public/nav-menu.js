(() => {
  "use strict";

  const categories = [
    { key: "sales", title: "ขายหน้าร้าน" },
    { key: "stock", title: "คลังสินค้า" },
    { key: "reports", title: "รายงาน" },
    { key: "admin", title: "จัดการ" },
    { key: "other", title: "อื่น ๆ" },
  ];
  const navigationItems = [
    {
      key: "pos",
      path: "/pos.html",
      label: "Point of Sale",
      group: "sales",
      permission: "can_use_pos",
    },
    {
      key: "inventory",
      path: "/index.html",
      label: "Inventory",
      group: "stock",
      permission: "can_manage_inventory",
      badge: "reorder-alert-badge",
    },
    {
      key: "stocktake",
      path: "/stocktake.html",
      label: "Stocktake",
      group: "stock",
      permission: "stocktake",
      badge: "stocktake-request-badge",
    },
    {
      key: "purchasing",
      path: "/purchasing.html",
      label: "Purchasing",
      group: "stock",
      permission: "can_manage_purchasing",
    },
    {
      key: "receiving",
      path: "/receiving.html",
      label: "Receiving",
      group: "stock",
      permission: "can_manage_purchasing",
      badge: "pending-receiving-badge",
    },
    {
      key: "sales",
      path: "/sales.html",
      label: "Sales Reports",
      group: "reports",
      permission: "can_view_sales",
    },
    {
      key: "users",
      path: "/users.html",
      label: "Staff Management",
      group: "admin",
      permission: "can_manage_users",
    },
    {
      key: "returns",
      path: "/return-requests.html",
      label: "Return Requests",
      group: "admin",
      permission: "can_manage_inventory",
      badge: "return-request-badge",
    },
    {
      key: "deletions",
      path: "/product-delete-requests.html",
      label: "Delete Requests",
      group: "admin",
      permission: "can_manage_inventory",
      badge: "product-delete-request-badge",
    },
    {
      key: "settings",
      path: "/shop-settings",
      label: "Shop Settings",
      group: "admin",
      permission: "admin",
    },
  ];
  const pageDetails = {
    "/index.html": { group: "คลังสินค้า", title: "Inventory" },
    "/pos.html": { group: "ขายหน้าร้าน", title: "Point of Sale" },
    "/stocktake.html": { group: "คลังสินค้า", title: "Stocktake" },
    "/purchasing.html": { group: "คลังสินค้า", title: "Purchasing" },
    "/receiving.html": { group: "คลังสินค้า", title: "Receiving" },
    "/sales.html": { group: "รายงาน", title: "Sales Reports" },
    "/users.html": { group: "จัดการ", title: "Staff Management" },
    "/disabled-users.html": { group: "จัดการ", title: "Disabled Users" },
    "/return-requests.html": { group: "จัดการ", title: "Return Requests" },
    "/product-delete-requests.html": {
      group: "จัดการ",
      title: "Delete Requests",
    },
    "/product-edit.html": { group: "จัดการ", title: "Edit Product" },
    "/role-edit.html": { group: "จัดการ", title: "Edit Role" },
  };
  const iconShapesByPath = {
    "/pos.html": [
      ["rect", { x: "3.5", y: "6.5", width: "17", height: "14", rx: "2" }],
      ["path", { d: "M8 6.5V5a4 4 0 0 1 8 0v1.5M8 11h8" }],
    ],
    "/index.html": [
      ["path", { d: "m3 7 9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10" }],
    ],
    "/purchasing.html": [
      ["rect", { x: "5", y: "3.5", width: "14", height: "17", rx: "2" }],
      ["path", { d: "M9 8h6M9 12h3m3 3v4m-2-2h4" }],
    ],
    "/receiving.html": [
      ["path", { d: "M4 8h16v12H4zM4 8l8-5 8 5M12 3v10m-4-4 4 4 4-4" }],
    ],
    "/stocktake.html": [
      ["rect", { x: "5", y: "4", width: "14", height: "17", rx: "2" }],
      ["path", { d: "M9 4V3h6v1m-7 7 2 2 4-4m-6 8h8" }],
    ],
    "/sales.html": [
      ["path", { d: "M4 19.5V4.5m0 15h16" }],
      ["rect", { x: "7", y: "12", width: "2.5", height: "5.5", rx: ".5" }],
      ["rect", { x: "11.5", y: "8", width: "2.5", height: "9.5", rx: ".5" }],
      ["rect", { x: "16", y: "5", width: "2.5", height: "12.5", rx: ".5" }],
    ],
    "/users.html": [
      ["circle", { cx: "9", cy: "8", r: "3" }],
      [
        "path",
        {
          d: "M3.5 20v-1a5.5 5.5 0 0 1 11 0v1m1-10a3 3 0 1 0 0-6m2 9a5 5 0 0 1 3 4.6v1.4",
        },
      ],
    ],
    "/return-requests.html": [
      ["path", { d: "M4 10a8 8 0 1 1 2.4 5.7M4 4v6h6" }],
      ["path", { d: "M12 8v4l2.5 1.5" }],
    ],
    "/product-delete-requests.html": [
      ["path", { d: "M4 7h16m-10-3h4m-8 3 1 13h10l1-13m-8 3v7m4-7v7" }],
    ],
    "/product-edit.html": [
      [
        "path",
        { d: "m14 5 5 5M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4ZM12 20h8" },
      ],
    ],
    "/role-edit.html": [
      ["path", { d: "M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-3Z" }],
      ["path", { d: "M9 11a3 3 0 1 0 6 0m-8 6a5 5 0 0 1 10 0" }],
    ],
    "/shop-settings": [
      ["circle", { cx: "12", cy: "12", r: "3" }],
      [
        "path",
        {
          d: "m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.7Z",
        },
      ],
    ],
  };
  const svgNamespace = "http://www.w3.org/2000/svg";

  const createMenuIcon = (path) => {
    const svg = document.createElementNS(svgNamespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    (
      iconShapesByPath[path] || [["path", { d: "M5 12h14m-6-6 6 6-6 6" }]]
    ).forEach(([tagName, attributes]) => {
      const shape = document.createElementNS(svgNamespace, tagName);
      Object.entries(attributes).forEach(([name, value]) => {
        shape.setAttribute(name, value);
      });
      svg.append(shape);
    });
    return svg;
  };

  document.querySelectorAll(".navbar").forEach((navbar) => {
    const container = navbar.querySelector(
      ":scope > .container, :scope > .container-fluid",
    );
    if (!container) return;
    const brand = container.querySelector(":scope > .navbar-brand");
    const account = container.querySelector(":scope > .navbar-account");
    if (!brand || !account) return;

    let actions = container.querySelector(":scope > .navbar-actions");
    if (!actions) {
      actions = document.createElement("div");
      actions.className = "navbar-actions";
      container.append(actions);
    }
    if (actions.dataset.menuInitialized) return;

    const existingLinks = Array.from(actions.children).filter((child) =>
      child.matches("a.nav-link-btn"),
    );
    const linksByKey = new Map();
    existingLinks.forEach((link) => {
      let path = "";
      try {
        path = new URL(link.href, window.location.href).pathname;
      } catch {
        path = "";
      }
      const item = navigationItems.find(
        ({ key, path: itemPath }) =>
          (link.id === "btn-shop-settings" && key === "settings") ||
          (itemPath === path && key !== "settings"),
      );
      if (item && !linksByKey.has(item.key)) linksByKey.set(item.key, link);
    });

    navigationItems.forEach((item) => {
      let link = linksByKey.get(item.key);
      if (!link) {
        link = document.createElement("a");
        link.href =
          item.key === "settings" ? "/index.html?openSettings=1" : item.path;
        link.className = "nav-link-btn";
        link.hidden = true;
        actions.append(link);
        linksByKey.set(item.key, link);
      } else if (item.key !== "settings") {
        link.href = item.path;
      }

      link.dataset.navItem = item.key;
      link.classList.add("nav-link-btn");
      const icon = document.createElement("span");
      icon.className = "nav-menu-item-icon";
      icon.dataset.icon = item.path.split("/").pop().replace(".html", "");
      icon.append(createMenuIcon(item.path));
      const label = document.createElement("span");
      label.className = "nav-menu-item-label";
      label.textContent = item.label;

      let badge = item.badge ? link.querySelector(`#${item.badge}`) : null;
      if (item.badge && !badge) {
        badge = document.createElement("span");
        badge.id = item.badge;
        badge.className = "nav-count-badge d-none";
        badge.textContent = "0";
      }
      link.replaceChildren(icon, label, ...(badge ? [badge] : []));
      link.title = item.label;
      link.setAttribute("aria-label", item.label);
      link.dataset.tooltip = item.label;
    });

    const links = navigationItems.map((item) => linksByKey.get(item.key));
    actions.dataset.menuInitialized = "true";

    navbar.classList.add("app-sidebar");
    container.classList.add("app-sidebar-inner");
    document.body.classList.add("has-app-sidebar");
    brand
      .querySelectorAll(":scope > span:not(.shop-name-text)")
      .forEach((subtitle) => subtitle.remove());

    const brandRow = document.createElement("div");
    brandRow.className = "sidebar-brand-row";
    brandRow.append(brand);

    const sidebarNavigation = document.createElement("nav");
    sidebarNavigation.className = "sidebar-navigation";
    sidebarNavigation.classList.add("is-loading");
    sidebarNavigation.setAttribute("aria-label", "เมนูหลัก");
    actions.classList.remove(
      "d-flex",
      "flex-wrap",
      "align-items-center",
      "gap-2",
    );
    actions.classList.add("nav-menu-links");
    sidebarNavigation.append(actions);
    container.replaceChildren(brandRow, sidebarNavigation);

    const groups = new Map();
    links.forEach((link) => {
      const navigationItem = navigationItems.find(
        ({ key }) => key === link.dataset.navItem,
      );
      const groupKey = navigationItem.group;
      const category = categories.find((item) => item.key === groupKey);
      if (!groups.has(groupKey)) {
        const section = document.createElement("section");
        section.className = "nav-menu-group";
        section.dataset.navMenuGroup = groupKey;

        const title = document.createElement("div");
        title.className = "nav-menu-group-title";
        title.textContent = category.title;

        const items = document.createElement("div");
        items.className = "nav-menu-items";
        section.append(title, items);
        groups.set(groupKey, section);
      }

      link.classList.add("nav-menu-item");
      const itemList = groups.get(groupKey).querySelector(".nav-menu-items");
      itemList.append(link);

      if (
        navigationItem.path === window.location.pathname ||
        (window.location.pathname === "/" &&
          navigationItem.path === "/index.html")
      ) {
        link.setAttribute("aria-current", "page");
      }
    });

    actions.replaceChildren(
      ...categories
        .filter(({ key }) => groups.has(key))
        .map(({ key }) => groups.get(key)),
    );

    const topbar = document.createElement("div");
    topbar.className = "app-topbar";

    const sidebarToggle = document.createElement("button");
    sidebarToggle.className = "sidebar-toggle";
    sidebarToggle.type = "button";
    sidebarToggle.setAttribute("aria-label", "ย่อหรือขยายเมนู");
    sidebarToggle.setAttribute("aria-expanded", "true");
    sidebarToggle.title = "ย่อหรือขยายเมนู";
    const toggleIcon = document.createElement("span");
    toggleIcon.className = "sidebar-toggle-icon";
    toggleIcon.setAttribute("aria-hidden", "true");
    sidebarToggle.append(toggleIcon);

    const currentPageDetails = pageDetails[window.location.pathname] || {
      group: "ระบบคลังสินค้า",
      title: document.title.split("|").pop().trim(),
    };
    const pageContext = document.createElement("div");
    pageContext.className = "topbar-page-context";
    const pageGroup = document.createElement("span");
    pageGroup.className = "topbar-page-group";
    pageGroup.textContent = currentPageDetails.group;
    const pageTitle = document.createElement("span");
    pageTitle.className = "topbar-page-title";
    pageTitle.textContent = currentPageDetails.title;
    pageContext.append(pageGroup, pageTitle);
    const topbarLeading = document.createElement("div");
    topbarLeading.className = "topbar-leading";
    topbarLeading.append(sidebarToggle, pageContext);

    const profileMenu = document.createElement("div");
    profileMenu.className = "profile-menu";
    const profileTrigger = document.createElement("button");
    profileTrigger.className = "profile-trigger";
    profileTrigger.type = "button";
    profileTrigger.setAttribute("aria-expanded", "false");
    profileTrigger.setAttribute("aria-controls", "profile-panel");
    const avatar = document.createElement("span");
    avatar.className = "profile-avatar";
    avatar.setAttribute("aria-hidden", "true");
    const profileCopy = document.createElement("span");
    profileCopy.className = "profile-copy";
    const profileCaption = document.createElement("span");
    profileCaption.className = "profile-caption";
    profileCaption.textContent = "ผู้ใช้งาน";
    const username = account.querySelector("strong");
    if (username) profileCopy.append(profileCaption, username);
    const profileChevron = document.createElement("span");
    profileChevron.className = "profile-chevron";
    profileChevron.setAttribute("aria-hidden", "true");
    profileTrigger.append(avatar, profileCopy, profileChevron);

    const profilePanel = document.createElement("div");
    profilePanel.className = "profile-panel";
    profilePanel.id = "profile-panel";
    profilePanel.hidden = true;
    const profilePanelCaption = document.createElement("span");
    profilePanelCaption.className = "profile-panel-caption";
    profilePanelCaption.textContent = "บัญชีที่กำลังใช้งาน";
    const profilePanelName = document.createElement("strong");
    profilePanelName.className = "profile-panel-name";
    if (username) profilePanelName.textContent = username.textContent;
    const logoutButton = account.querySelector("button");
    if (logoutButton) logoutButton.classList.add("profile-sign-out");
    profilePanel.append(profilePanelCaption, profilePanelName);
    if (logoutButton) profilePanel.append(logoutButton);
    profileMenu.append(profileTrigger, profilePanel);

    const notificationMenu = document.createElement("div");
    notificationMenu.className = "notification-menu";
    const notificationTrigger = document.createElement("button");
    notificationTrigger.className = "notification-trigger";
    notificationTrigger.type = "button";
    notificationTrigger.setAttribute("aria-label", "การแจ้งเตือน");
    notificationTrigger.setAttribute("aria-expanded", "false");
    notificationTrigger.setAttribute("aria-controls", "notification-panel");
    notificationTrigger.title = "การแจ้งเตือน";
    const bellIcon = document.createElementNS(svgNamespace, "svg");
    bellIcon.setAttribute("viewBox", "0 0 24 24");
    bellIcon.setAttribute("fill", "none");
    bellIcon.setAttribute("stroke", "currentColor");
    bellIcon.setAttribute("stroke-width", "1.8");
    bellIcon.setAttribute("stroke-linecap", "round");
    bellIcon.setAttribute("stroke-linejoin", "round");
    bellIcon.setAttribute("aria-hidden", "true");
    const bellShape = document.createElementNS(svgNamespace, "path");
    bellShape.setAttribute(
      "d",
      "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
    );
    bellIcon.append(bellShape);
    const notificationBadge = document.createElement("span");
    notificationBadge.className = "notification-count-badge";
    notificationBadge.hidden = true;
    notificationTrigger.append(bellIcon, notificationBadge);

    const notificationPanel = document.createElement("section");
    notificationPanel.className = "notification-panel";
    notificationPanel.id = "notification-panel";
    notificationPanel.hidden = true;
    notificationPanel.setAttribute("aria-label", "รายการแจ้งเตือน");
    const notificationHeader = document.createElement("div");
    notificationHeader.className = "notification-header";
    const notificationHeading = document.createElement("strong");
    notificationHeading.textContent = "การแจ้งเตือน";
    const notificationTotal = document.createElement("span");
    notificationTotal.className = "notification-total";
    notificationHeader.append(notificationHeading, notificationTotal);
    const notificationList = document.createElement("div");
    notificationList.className = "notification-list";
    notificationList.setAttribute("aria-live", "polite");
    notificationPanel.append(notificationHeader, notificationList);
    notificationMenu.append(notificationTrigger, notificationPanel);

    const topbarActions = document.createElement("div");
    topbarActions.className = "topbar-actions";
    topbarActions.append(notificationMenu, profileMenu);
    topbarActions.append(notificationPanel);
    topbar.append(topbarLeading, topbarActions);
    document.body.prepend(topbar);

    const scrim = document.createElement("button");
    scrim.className = "sidebar-scrim";
    scrim.type = "button";
    scrim.setAttribute("aria-label", "ปิดเมนู");
    scrim.hidden = true;
    document.body.append(scrim);
    account.remove();

    const setProfileOpen = (isOpen) => {
      profileMenu.classList.toggle("is-open", isOpen);
      profileTrigger.setAttribute("aria-expanded", String(isOpen));
      profilePanel.hidden = !isOpen;
    };

    const setNotificationsOpen = (isOpen) => {
      notificationMenu.classList.toggle("is-open", isOpen);
      notificationTrigger.setAttribute("aria-expanded", String(isOpen));
      notificationPanel.hidden = !isOpen;
      topbar.classList.toggle("has-open-notifications", isOpen);
    };

    const setMobileOpen = (isOpen) => {
      navbar.classList.toggle("is-mobile-open", isOpen);
      scrim.hidden = !isOpen;
      sidebarToggle.setAttribute("aria-expanded", String(isOpen));
    };

    const setCollapsed = (isCollapsed) => {
      navbar.classList.toggle("is-collapsed", isCollapsed);
      document.body.classList.toggle("sidebar-collapsed", isCollapsed);
      sidebarToggle.setAttribute("aria-expanded", String(!isCollapsed));
    };

    let startsCollapsed = false;
    try {
      startsCollapsed =
        localStorage.getItem("stationery-sidebar-collapsed") === "true";
    } catch {
      startsCollapsed = false;
    }
    setCollapsed(startsCollapsed);

    sidebarToggle.addEventListener("click", () => {
      if (window.matchMedia("(max-width: 760px)").matches) {
        setMobileOpen(!navbar.classList.contains("is-mobile-open"));
        return;
      }
      const isCollapsed = !navbar.classList.contains("is-collapsed");
      setCollapsed(isCollapsed);
      try {
        localStorage.setItem(
          "stationery-sidebar-collapsed",
          String(isCollapsed),
        );
      } catch {
        // The sidebar remains usable when storage is unavailable.
      }
    });

    profileTrigger.addEventListener("click", () => {
      setProfileOpen(profilePanel.hidden);
      setNotificationsOpen(false);
    });

    notificationTrigger.addEventListener("click", () => {
      setNotificationsOpen(notificationPanel.hidden);
      setProfileOpen(false);
    });

    document.addEventListener("pointerdown", (event) => {
      if (!profileMenu.contains(event.target)) setProfileOpen(false);
      if (
        !notificationMenu.contains(event.target) &&
        !notificationPanel.contains(event.target)
      ) {
        setNotificationsOpen(false);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        setNotificationsOpen(false);
        setMobileOpen(false);
      }
    });

    scrim.addEventListener("click", () => setMobileOpen(false));
    actions.addEventListener("click", (event) => {
      if (event.target.closest("a.nav-link-btn")) setMobileOpen(false);
    });

    const syncVisibility = () => {
      groups.forEach((section) => {
        const hasVisibleItems = Array.from(
          section.querySelectorAll(".nav-link-btn"),
        ).some(
          (link) => !link.hidden && getComputedStyle(link).display !== "none",
        );
        if (section.hidden !== !hasVisibleItems) {
          section.hidden = !hasVisibleItems;
        }
      });
    };

    const applyPermissions = (session) => {
      const permissions = session?.permissions || {};
      navigationItems.forEach((item) => {
        let allowed = Boolean(permissions[item.permission]);
        if (item.permission === "stocktake") {
          allowed = Boolean(
            permissions.can_submit_stocktake ||
            permissions.can_manage_inventory,
          );
        } else if (item.permission === "admin") {
          allowed = session?.user?.role === "admin";
        }
        linksByKey.get(item.key).hidden = !allowed;
      });
      sidebarNavigation.classList.remove("is-loading");
      syncVisibility();
    };

    const setBadgeCount = (id, count) => {
      const badge = document.getElementById(id);
      if (!badge || count === null) return;
      const hidden = Number(count) < 1;
      badge.textContent = String(count);
      badge.classList.toggle("d-none", hidden);
    };

    const readCount = async (url, getCount) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) return null;
        return getCount(await response.json());
      } catch {
        return null;
      }
    };

    const readNotifications = async (url, createNotification) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) return [];
        return (await response.json()).map(createNotification);
      } catch {
        return [];
      }
    };

    const refreshNotifications = async (permissions) => {
      const jobs = [];
      if (permissions.can_use_pos) {
        jobs.push(
          readNotifications("/api/my-return-notifications", (item) => ({
            id: item.request_id,
            type: "return",
            title: `คำขอคืนสินค้า #${item.request_id} · บิล #${item.sale_id}`,
            detail: `${(item.items || []).map((product) => `${product.product_name || "สินค้า"} · ${product.quantity} ชิ้น`).join(", ")} · ${item.status === "approved" ? "อนุมัติแล้วและคืนสินค้าเข้าสต็อก" : `ไม่อนุมัติ · ${item.decision_note || "ไม่ระบุเหตุผล"}`}`,
            endpoint: `/api/my-return-notifications/${item.request_id}/read`,
            date: item.decided_at,
          })),
        );
      }
      if (permissions.can_manage_inventory) {
        jobs.push(
          readNotifications("/api/my-product-delete-notifications", (item) => {
            const name = item.product_snapshot?.product_name || "สินค้า";
            return {
              id: item.request_id,
              type: "deletion",
              title: `คำขอลบ ${name}`,
              detail:
                item.status === "approved"
                  ? "ได้รับอนุมัติแล้ว สินค้าถูกลบออกจากแคตตาล็อก"
                  : `ไม่ได้รับอนุมัติ · ${item.decision_note || "ไม่ระบุเหตุผล"}`,
              endpoint: `/api/my-product-delete-notifications/${item.request_id}/read`,
              date: item.decided_at,
            };
          }),
        );
      }
      if (
        permissions.can_submit_stocktake ||
        permissions.can_manage_inventory
      ) {
        jobs.push(
          readNotifications("/api/my-stocktake-notifications", (item) => ({
            id: item.session_id,
            type: "stocktake",
            title: `รอบตรวจนับ ${item.title}`,
            detail:
              item.status === "approved"
                ? `ได้รับอนุมัติแล้ว (${item.product_count} รายการ)`
                : `ไม่ได้รับอนุมัติ · ${item.decision_note || "ไม่ระบุเหตุผล"}`,
            endpoint: `/api/my-stocktake-notifications/${item.session_id}/read`,
            date: item.decided_at,
          })),
        );
      }

      const notifications = (await Promise.all(jobs)).flat();
      notifications.sort(
        (first, second) =>
          new Date(second.date || 0).getTime() -
          new Date(first.date || 0).getTime(),
      );
      notificationBadge.hidden = notifications.length === 0;
      notificationBadge.textContent =
        notifications.length > 99 ? "99+" : String(notifications.length);
      notificationTrigger.setAttribute(
        "aria-label",
        notifications.length
          ? `การแจ้งเตือนใหม่ ${notifications.length} รายการ`
          : "ไม่มีการแจ้งเตือนใหม่",
      );
      notificationTotal.textContent = `${notifications.length} รายการใหม่`;
      notificationList.replaceChildren();

      if (!notifications.length) {
        const emptyState = document.createElement("p");
        emptyState.className = "notification-empty";
        emptyState.textContent = "ไม่มีการแจ้งเตือนใหม่";
        notificationList.append(emptyState);
        return;
      }

      notifications.forEach((notification) => {
        const row = document.createElement("article");
        row.className = `notification-item notification-${notification.type}`;
        const marker = document.createElement("span");
        marker.className = "notification-marker";
        marker.setAttribute("aria-hidden", "true");
        const copy = document.createElement("div");
        copy.className = "notification-copy";
        const title = document.createElement("strong");
        title.className = "notification-item-title";
        title.textContent = notification.title;
        const detail = document.createElement("p");
        detail.className = "notification-item-detail";
        detail.textContent = notification.detail;
        copy.append(title, detail);
        const acknowledge = document.createElement("button");
        acknowledge.className = "notification-acknowledge";
        acknowledge.type = "button";
        acknowledge.textContent = "รับทราบ";
        acknowledge.addEventListener("click", async () => {
          acknowledge.disabled = true;
          try {
            const response = await fetch(notification.endpoint, {
              method: "POST",
            });
            if (response.ok) await refreshNotifications(permissions);
          } finally {
            acknowledge.disabled = false;
          }
        });
        row.append(marker, copy, acknowledge);
        notificationList.append(row);
      });
    };

    const refreshNavigationBadges = async (permissions) => {
      const jobs = [];
      if (permissions.can_manage_purchasing) {
        jobs.push(
          readCount(
            "/api/purchase-orders?status=pending",
            (orders) => orders.length,
          ).then((count) => setBadgeCount("pending-receiving-badge", count)),
        );
      }
      if (permissions.can_manage_inventory) {
        jobs.push(
          readCount(
            "/api/products",
            (products) =>
              products.filter(
                (product) =>
                  product.is_active !== false &&
                  Number(product.current_stock || 0) <=
                    Number(product.reorder_point ?? 10),
              ).length,
          ).then((count) => setBadgeCount("reorder-alert-badge", count)),
          readCount(
            "/api/sale-return-requests",
            (requests) => requests.length,
          ).then((count) => setBadgeCount("return-request-badge", count)),
          readCount(
            "/api/product-delete-requests",
            (requests) => requests.length,
          ).then((count) =>
            setBadgeCount("product-delete-request-badge", count),
          ),
          Promise.all([
            readCount(
              "/api/stocktake-approval-sessions",
              (sessions) => sessions.length,
            ),
            readCount("/api/stocktake-requests", (requests) => requests.length),
          ]).then(([sessions, requests]) => {
            if (sessions !== null && requests !== null) {
              setBadgeCount("stocktake-request-badge", sessions + requests);
            }
          }),
        );
      }
      await Promise.all(jobs);
    };

    let activePermissions = null;
    window.refreshSidebarIndicators = () => {
      if (!activePermissions) return Promise.resolve();
      return Promise.all([
        refreshNavigationBadges(activePermissions),
        refreshNotifications(activePermissions),
      ]);
    };

    fetch("/api/me", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((session) => {
        applyPermissions(session);
        if (!session?.loggedIn) return;
        activePermissions = session.permissions || {};
        window.refreshSidebarIndicators();
        if (typeof EventSource !== "undefined") {
          window.sidebarRefreshEvents = new EventSource("/api/sidebar-events");
          window.sidebarRefreshEvents.addEventListener("sidebar-refresh", () =>
            window.refreshSidebarIndicators(),
          );
        }
        window.setInterval(
          () => refreshNavigationBadges(session.permissions || {}),
          30000,
        );
        window.setInterval(
          () => refreshNotifications(session.permissions || {}),
          30000,
        );
        if (
          window.location.pathname === "/index.html" &&
          new URLSearchParams(window.location.search).get("openSettings") ===
            "1" &&
          session.user?.role === "admin"
        ) {
          window.history.replaceState(null, "", "/index.html");
          window.requestAnimationFrame(() => window.openShopSettingsModal?.());
        }
      })
      .catch(() => applyPermissions(null));

    const syncProfile = () => {
      const name = username?.textContent.trim() || "U";
      avatar.textContent = name.slice(0, 1).toLocaleUpperCase("th-TH");
      profilePanelName.textContent = name;
    };

    if (username) {
      new MutationObserver(syncProfile).observe(username, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    syncProfile();

    new MutationObserver(syncVisibility).observe(actions, {
      attributes: true,
      attributeFilter: ["class", "hidden", "style"],
      subtree: true,
    });
    syncVisibility();
  });
})();
