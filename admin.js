// =====================================
// JUVIRU CAFÉ - ADMIN DASHBOARD
// (needs shared.js loaded first. Sign-in happens on login.html)
// The admin looks after the menu and the stock (Inventory) and reads the Orders History, customers and reports.
// Confirming and delivering orders is the staff's and couriers' job: this page only shows orders, it never changes them.
// Everything is read from / saved to the server (api/). Each action waits for the server's answer,
// so what you see here is what is really saved. (Customers and Reports live in admin-extras.js.)
// =====================================

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// A staff member or courier may be signed in on this tab: send them to their own page instead.
function guardAdmin() {
  const session = getSession();
  if (session && session.role === "admin") return true;
  const role = session && session.role;
  location.replace(role === "courier" ? PAGES.courier : role === "staff" ? PAGES.staff : PAGES.login);
  return false;
}

// The price rule (the server checks exactly the same thing): whole pesos only, 3 or 4 digits, 100 to 9,999.
const PRICE_MIN = 100;
const PRICE_MAX = 9999;
const PRICE_MESSAGE = "Price must be a whole number from 100 to 9,999 pesos (no decimals, no negative numbers).";

function parsePrice(raw) {
  const text = String(raw === null || raw === undefined ? "" : raw).trim();
  if (!/^[0-9]{3,4}$/.test(text)) return { ok: false, error: PRICE_MESSAGE };
  const value = Number(text);
  if (value < PRICE_MIN || value > PRICE_MAX) return { ok: false, error: PRICE_MESSAGE };
  return { ok: true, value };
}

// A whole number of items (never a decimal, never negative).
function parseWhole(raw, min, max, label) {
  const text = String(raw === null || raw === undefined ? "" : raw).trim();
  if (!/^[0-9]+$/.test(text)) return { ok: false, error: `${label} must be a whole number (no decimals, no negative numbers).` };
  const value = Number(text);
  if (value < min || value > max) return { ok: false, error: `${label} must be between ${min.toLocaleString("en-PH")} and ${max.toLocaleString("en-PH")}.` };
  return { ok: true, value };
}

async function initDashboard() {
  if (!guardAdmin()) return;

  // Dashboard numbers come from the server (it counts ALL orders, not only the ones loaded on screen).
  let stats = null;
  async function loadStats() {
    try { stats = (await api("GET", "stats")).stats; } catch { /* keep the old numbers */ }
  }
  await loadStats();

  // Only the newest few orders are needed here (the Overview list). The full record is Orders History.
  pollOrderQuery = () => ({ limit: 8 });

  document.body.classList.add("authed");

  const SECTION_TITLES = {
    overview: "Overview",
    inventory: "Inventory",
    ordersHistory: "Orders History",
    customers: "Customers",
    reports: "Reports",
    profile: "Settings"
  };

  const PAGE_SIZE = 25;

  let toastTimer;
  let openOrderNumber = null;
  const orderCache = new Map();                 // order number -> order (from the Overview list and from Orders History)

  const fmtDateTime = ms => ms ? new Date(ms).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
  const debounce = (fn, wait = 300) => { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); }; };

  // ---------- small helpers ----------

  // kind: "success" (green check, the default) or "warn" (amber !)
  function toast(message, kind = "success") {
    const box = $("#adminToast");
    box.textContent = message;
    box.classList.toggle("success", kind === "success");
    box.classList.toggle("warn", kind === "warn");
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), 3400);
  }

  function setStat(id, value, format = String) {
    const element = document.getElementById(id);
    if (!element) return;
    const from = Number(element.dataset.value || 0);
    element.dataset.value = value;

    if (reduceMotion || from === value) {
      element.textContent = format(value);
      return;
    }

    const start = performance.now();
    const duration = 700;

    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      element.textContent = t < 1 ? format(Math.round(from + (value - from) * eased)) : format(value);
      if (t < 1) requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  const statusClass = status => slug(status);
  const payLabel = order => PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus || "—";
  const payClass = order => "pay-" + slug(order.paymentStatus || "unpaid");

  // ---------- sections ----------

  const loaders = {};                           // section name -> function that loads its data when it is opened

  function showSection(name) {
    if (!SECTION_TITLES[name]) name = "overview";

    $$(".content-section").forEach(section => section.classList.toggle("hidden", section.id !== name));
    $$(".nav-btn").forEach(button => button.classList.toggle("active", button.dataset.section === name));
    $("#pageTitle").textContent = SECTION_TITLES[name];

    try { history.replaceState(null, "", "#" + name); } catch (error) { /* file:// can refuse this */ }
    window.scrollTo({ top: 0 });
    if (loaders[name]) loaders[name]();
    document.dispatchEvent(new CustomEvent("section-open", { detail: name }));      // admin-extras.js loads Customers / Reports
  }

  $$("[data-section]").forEach(button => button.addEventListener("click", () => showSection(button.dataset.section)));


  const hour = new Date().getHours();
  $("#greeting").textContent =
    (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening") +
    (Store.user.name ? ", " + Store.user.name.split(" ")[0] : "") + ".";

  // ---------- dialogs (the order window + the form window share one overlay) ----------

  let lastFocus = null;
  let lastFocusSelector = "";
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function selectorFor(el) {
    if (!el || el === document.body || !el.attributes) return "";
    if (el.id) return "#" + (window.CSS && CSS.escape ? CSS.escape(el.id) : el.id);
    const attr = [...el.attributes].find(a => a.name.startsWith("data-"));
    if (!attr) return "";
    return `[${attr.name}="${String(attr.value).replace(/["\\]/g, "")}"]`;
  }

  function showDialog(modal) {
    if (!$(".admin-modal.open")) { lastFocus = document.activeElement; lastFocusSelector = selectorFor(lastFocus); }
    modal.classList.add("open");
    $("#modalOverlay").classList.add("open");
    const target = $("[autofocus]", modal) || $(".modal-x", modal) || $(FOCUSABLE, modal);
    const focusTarget = () => { if (target && modal.classList.contains("open") && !modal.contains(document.activeElement)) target.focus({ preventScroll: true }); };
    requestAnimationFrame(focusTarget);
    setTimeout(focusTarget, 120);
  }

  function hideDialog(modal) {
    modal.classList.remove("open");
    if (!$(".admin-modal.open")) {
      $("#modalOverlay").classList.remove("open");
      const back = lastFocus && document.contains(lastFocus) ? lastFocus : (lastFocusSelector ? $(lastFocusSelector) : null);
      if (back) back.focus({ preventScroll: true });
      lastFocus = null;
      lastFocusSelector = "";
    }
  }

  function closeOrderModal() { openOrderNumber = null; hideDialog($("#orderModal")); }
  function closeEditModal() { hideDialog($("#editModal")); $("#editModalBody").innerHTML = ""; }

  $("#closeOrderModal").addEventListener("click", closeOrderModal);
  $("#closeEditModal").addEventListener("click", closeEditModal);
  $("#modalOverlay").addEventListener("click", () => {
    if ($("#editModal").classList.contains("open")) closeEditModal(); else closeOrderModal();
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if ($("#editModal").classList.contains("open")) closeEditModal();
      else if ($("#orderModal").classList.contains("open")) closeOrderModal();
    }
    if (event.key === "Tab") {                  // Tab / Shift+Tab loop inside the open window
      const modal = $("#editModal.open") || $("#orderModal.open");
      if (!modal) return;
      const items = $$(FOCUSABLE, modal).filter(el => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    }
  });

  // small forms inside the edit window: the handler may throw an Error, its message is shown in the form
  function openEditForm(html, onSubmit) {
    $("#editModalBody").innerHTML = html;
    const form = $("#editModalBody form");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const button = $("button[type=submit]", form);
      const errorBox = $(".form-error", form);
      button.disabled = true;
      errorBox.textContent = "";
      try {
        const keepOpen = await onSubmit(form);
        if (!keepOpen) closeEditModal();
      } catch (error) {
        errorBox.textContent = error.message;
        if (error.status === 401) location.replace(PAGES.login + "?expired=1");
      } finally {
        button.disabled = false;
      }
    });
    showDialog($("#editModal"));
    return form;
  }

  $("#editModalBody").addEventListener("click", event => {
    if (event.target.closest("[data-dialog-close]")) closeEditModal();
  });

  // =====================================
  // OVERVIEW (numbers + the latest orders, read-only)
  // =====================================

  function remember(orders) { orders.forEach(order => orderCache.set(String(order.number), order)); }

  function orderRows(list) {
    return `
      <table class="stack-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Type</th><th>Date</th><th>Total</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${list.map(order => {
            const status = getStatus(order);
            return `<tr>
              <td data-label="Order"><strong>#${escapeHTML(order.number || "N/A")}</strong></td>
              <td data-label="Customer">${escapeHTML(order.customer || "Guest")}</td>
              <td data-label="Type"><span class="type-tag ${slug(order.type || "")}">${escapeHTML(order.type || "—")}</span></td>
              <td data-label="Date">${escapeHTML(order.date || "N/A")}</td>
              <td data-label="Total">${money(order.total)}</td>
              <td data-label="Status"><span class="status ${statusClass(status)}">${escapeHTML(status)}</span></td>
              <td data-label=""><button class="link-btn" data-view-order="${escapeHTML(order.number)}">Details</button></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>`;
  }

  function renderOverview() {
    const orders = getOrders();
    remember(orders);
    const count = status => (stats && stats.counts ? stats.counts[status] || 0 : orders.filter(order => getStatus(order) === status).length);

    setStat("totalRevenue", stats ? stats.revenue : 0, money);
    setStat("totalOrders", stats ? stats.totalOrders : orders.length);
    setStat("pendingOrders", count("Pending"));
    setStat("outOrders", count("Out for delivery"));
    setStat("totalCouriers", stats ? stats.couriers : 0);

    $("#recentOrders").innerHTML = orders.length
      ? orderRows(orders.slice(0, 5))
      : '<p class="empty">No orders yet. New orders from the website show up here.</p>';

    refreshOrderModal();
  }

  // =====================================
  // ORDER DETAILS (read-only: status, payment, courier, proof of delivery, history)
  // =====================================

  let orderModalSig = "";
  const orderSig = order => [getStatus(order), order.paymentStatus || "", (order.history || []).length, order.courier || "", order.proof && order.proof.at, order.completedAt || ""].join("|");

  function refreshOrderModal() {
    if (!openOrderNumber) return;
    const order = orderCache.get(openOrderNumber);
    if (!order) return;
    if (orderSig(order) !== orderModalSig) renderOrderModal();
  }

  function openOrderModal(number) {
    openOrderNumber = String(number);
    renderOrderModal();
    showDialog($("#orderModal"));
  }

  function renderOrderModal() {
    const order = orderCache.get(openOrderNumber);
    if (!order) return;
    orderModalSig = orderSig(order);

    const status = getStatus(order);

    $("#orderModalBody").innerHTML = `
      <p class="eyebrow">ORDER DETAILS</p>
      <h2 class="modal-title" id="orderModalTitle">#${escapeHTML(order.number)}
        <span class="status ${statusClass(status)}">${escapeHTML(status)}</span>
        <span class="status ${payClass(order)}">${escapeHTML(payLabel(order))}</span>
      </h2>

      <div class="detail-grid">${orderFactsHTML(order, { forCafe: true })}</div>

      <div class="item-lines">${orderMoneyHTML(order)}</div>

      ${order.proof ? `
        <figure class="ap-proof-fig">
          <p class="eyebrow">PROOF OF DELIVERY · <span class="ap-proof-ref">${escapeHTML(order.proof.ref)}</span></p>
          <img src="${escapeHTML(proofUrl(order.number))}" alt="Photo taken by the courier at the handover of order ${escapeHTML(order.number)}" loading="lazy">
          <figcaption>Saved ${escapeHTML(fmtDateTime(order.proof.at))}${order.courierName ? " by " + escapeHTML(order.courierName) : ""}.</figcaption>
        </figure>` : ""}

      ${(order.history || []).length ? `
        <div class="order-history-admin">
          <p class="eyebrow">ORDER HISTORY</p>
          <ul class="ap-timeline">
            ${order.history.map(item => `<li><b>${escapeHTML(item.status)}</b> · ${escapeHTML(fmtDateTime(item.at))} · ${escapeHTML(item.by || "")}${item.note ? ` · ${escapeHTML(item.note)}` : ""}</li>`).join("")}
          </ul>
        </div>` : ""}

      <p class="ap-readonly-note">The staff confirm, assign and finish orders on the Staff page. This record is read-only.</p>
      <div class="modal-actions"><button type="button" class="text-btn" data-print-order>🖨 Print slip</button></div>`;
  }

  document.addEventListener("click", event => {
    const view = event.target.closest("[data-view-order]");
    if (view) openOrderModal(view.dataset.viewOrder);
    if (event.target.closest("[data-print-order]")) window.print();
  });

  // =====================================
  // ORDERS HISTORY (search, filters, dates, sorting, proof reference)
  // =====================================

  const oh = { rows: [], total: 0, token: 0, loaded: false };

  function historyQuery() {
    const query = {};
    const add = (key, id) => { const v = $(id).value.trim(); if (v) query[key] = v; };
    add("q", "#ohSearch"); add("status", "#ohStatus"); add("type", "#ohType"); add("payment", "#ohPayment");
    add("from", "#ohFrom"); add("to", "#ohTo"); add("sort", "#ohSort");
    return query;
  }

  // reset=true: start again from the newest page. Otherwise the next page is added below. keep=N: quietly refresh the first N rows.
  async function loadHistory({ reset = true, keep = 0 } = {}) {
    const query = historyQuery();
    if (query.from && query.to && query.from > query.to) {
      oh.token++;                               // a request that is still on its way must not overwrite this message
      $("#ohCount").textContent = "The From date is after the To date. Please fix the dates.";
      $("#ohList").innerHTML = "";
      $("#ohMore").hidden = true;
      return;
    }
    const token = ++oh.token;
    query.limit = keep ? Math.min(100, keep) : PAGE_SIZE;
    query.offset = reset ? 0 : oh.rows.length;
    try {
      const data = await api("GET", "orders/history", null, query);
      if (token !== oh.token) return;           // a newer search already started
      oh.rows = reset ? data.orders : oh.rows.concat(data.orders);
      oh.total = data.total;
      oh.loaded = true;
      fillWhenSelect($("#ohWhen"), data.days, { custom: true });
      remember(data.orders);
      renderHistory();
    } catch (error) {
      if (token !== oh.token) return;
      if (error.status === 401) { location.replace(PAGES.login + "?expired=1"); return; }
      $("#ohCount").textContent = error.message;
    }
  }

  // "Today · Wed, Nov 25, 2026" above the rows of one day
  function dayTitle(ms) {
    const nice = new Date(ms).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const day = dayKey(ms);
    return day === whenRange("today").from ? "Today · " + nice : day === whenRange("yesterday").from ? "Yesterday · " + nice : nice;
  }
  const timeOnly = ms => new Date(ms).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });

  // the "Filters" button says how many hidden choices are in use
  function paintFiltersButton() {
    const used = ["#ohType", "#ohPayment"].filter(id => $(id).value).length + ($("#ohSort").value !== "new" ? 1 : 0);
    $("#ohFiltersBtn").textContent = used ? `Filters (${used})` : "Filters";
  }

  function renderHistory() {
    const rows = oh.rows;
    const filtered = Object.keys(historyQuery()).some(key => key !== "sort");
    $("#ohCount").textContent = oh.total
      ? `${oh.total} order${oh.total === 1 ? "" : "s"}${filtered ? " found" : ""}${rows.length < oh.total ? ` · showing ${rows.length}` : ""}`
      : "";
    $("#ohReset").hidden = !filtered && $("#ohSort").value === "new";
    paintFiltersButton();
    $("#ohMore").hidden = rows.length >= oh.total;

    $("#ohList").innerHTML = !rows.length
      ? `<p class="empty">${filtered ? "No orders match those filters." : "No orders yet."}</p>`
      : orderTable(rows);
    refreshOrderModal();
  }

  function orderTable(rows) {
    const byDay = !["high", "low"].includes($("#ohSort").value);
    let last = "";
    const body = rows.map(order => {
      const status = getStatus(order);
      const number = escapeHTML(order.number);
      const day = dayKey(order.createdAt);
      const heading = byDay && day !== last ? `<tr class="hf-day"><th colspan="5">${escapeHTML(dayTitle(order.createdAt))}</th></tr>` : "";
      last = day;
      return heading + `<tr class="hf-row" data-view-order="${number}">
          <td data-label="Order"><strong>#${number}</strong><small>${escapeHTML(byDay ? timeOnly(order.createdAt) : fmtDateTime(order.createdAt))} · ${escapeHTML(order.type || "")}</small></td>
          <td data-label="Customer">${escapeHTML(order.customer || "Guest")}${order.courierName ? `<small>Rider: ${escapeHTML(order.courierName)}</small>` : ""}</td>
          <td data-label="Total">${money(order.total)}<small>${escapeHTML(payLabel(order))}</small></td>
          <td data-label="Status"><span class="status ${statusClass(status)}">${escapeHTML(status)}</span>${order.proof ? ' <span title="Proof photo saved">📷</span>' : ""}</td>
          <td data-label=""><button class="link-btn" data-view-order="${number}">View</button></td>
        </tr>`;
    }).join("");
    return `<table class="stack-table"><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
  }

  $("#ohFiltersBtn").addEventListener("click", () => {
    const show = $("#ohExtra").hidden;
    $("#ohExtra").hidden = !show;
    $("#ohFiltersBtn").setAttribute("aria-expanded", String(show));
  });

  const searchHistory = debounce(() => loadHistory(), 300);
  $("#ohSearch").addEventListener("input", searchHistory);
  ["#ohStatus", "#ohType", "#ohPayment", "#ohFrom", "#ohTo", "#ohSort"].forEach(id => $(id).addEventListener("change", () => loadHistory()));
  $("#ohMore").addEventListener("click", () => loadHistory({ reset: false }));
  $("#ohReset").addEventListener("click", () => {
    ["#ohSearch", "#ohStatus", "#ohType", "#ohPayment", "#ohFrom", "#ohTo"].forEach(id => { $(id).value = ""; });
    $("#ohSort").value = "new";
    pickWhen("oh", "all");
    loadHistory();
  });

  function csvCell(value) { return `"${String(value === null || value === undefined ? "" : value).replace(/"/g, '""')}"`; }

  $("#ohExport").addEventListener("click", () => {
    if (!oh.rows.length) return toast("There are no orders to export.", "warn");
    const rows = [["Order", "Customer", "Email", "Type", "Placed", "Total", "Order status", "Payment", "Courier", "Proof reference", "Finished on"],
      ...oh.rows.map(o => [o.number, o.customer, o.email, o.type, o.date, o.total, getStatus(o), payLabel(o), o.courierName || "", o.proof ? o.proof.ref : "", o.completedAt ? fmtDateTime(o.completedAt) : ""])];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    link.download = `juviru-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast(`Exported ${oh.rows.length} order${oh.rows.length === 1 ? "" : "s"}.`);
  });

  loaders.ordersHistory = () => { if (!oh.loaded) loadHistory(); };

  // =====================================
  // INVENTORY
  // =====================================

  // none = stock is not counted for this item, out = 0 left, low = a few left, in = plenty
  function stockState(product) {
    if (product.stock === null || product.stock === undefined) return "none";
    if (product.stock <= 0) return "out";
    if (product.stock <= product.lowAt) return "low";
    return "in";
  }

  let tileFilter = "";                          // set by clicking a summary tile

  function stockPill(product) {
    const state = stockState(product);
    if (state === "none") return '<span class="ap-pill none">Not counted</span>';
    if (state === "out") return '<span class="ap-pill out">Out of stock</span>';
    if (state === "low") return `<span class="ap-pill low">${product.stock} left · low</span>`;
    return `<span class="ap-pill">${product.stock} in stock</span>`;
  }

  function renderInventory() {
    const all = getProducts().filter(product => !product.archived);
    const lowOrOut = all.filter(product => ["low", "out"].includes(stockState(product))).length;

    setStat("totalProducts", all.length);
    const badge = $("#lowBadge");
    badge.hidden = lowOrOut === 0;
    badge.textContent = lowOrOut;

    // summary tiles (click one to filter the table)
    const tiles = [
      ["active", "All items", all.length, ""],
      ["in", "In stock", all.filter(product => stockState(product) === "in").length, ""],
      ["low", "Low stock", all.filter(product => stockState(product) === "low").length, "low"],
      ["out", "Out of stock", all.filter(product => stockState(product) === "out").length, "out"]
    ];
    const current = $("#invStatus").value;
    $("#invTiles").innerHTML = tiles.map(([key, label, n, cls]) =>
      `<button type="button" class="ap-tile ${cls} ${current === key ? "active" : ""}" data-tile="${key}"><b>${n}</b><span>${label}</span></button>`).join("");

    // filters
    const query = $("#invSearch").value.trim().toLowerCase();
    const category = $("#invCategory").value;
    const shown = all.filter(product => {
      if (["in", "low", "out", "none"].includes(current) && stockState(product) !== current) return false;
      if (current === "lowout" && !["low", "out"].includes(stockState(product))) return false;
      if (category !== "all" && product.category !== category) return false;
      if (query && !`${product.name} ${product.desc} ${product.tag}`.toLowerCase().includes(query)) return false;
      return true;
    });

    const list = $("#productList");
    if (!all.length) { list.innerHTML = '<p class="empty">No products yet. Add your first one above.</p>'; return; }
    if (!shown.length) { list.innerHTML = '<p class="empty">No products match those filters.</p>'; return; }

    list.innerHTML = `
      <p class="ap-count">Showing ${shown.length} of ${all.length} item${all.length === 1 ? "" : "s"}.</p>
      <table class="stack-table">
        <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Action</th></tr></thead>
        <tbody>
          ${shown.map(product => {
            const id = escapeHTML(product.id);
            return `
            <tr>
              <td data-label="Product">
                <div class="product-cell">
                  <img class="thumb" src="${escapeHTML(product.image)}" alt="" loading="lazy" decoding="async">
                  <div>
                    <strong>${escapeHTML(product.name)}${product.tag ? ` <span class="mini-tag">${escapeHTML(product.tag)}</span>` : ""}</strong>
                    <small>${escapeHTML(product.desc)}</small>
                  </div>
                </div>
              </td>
              <td data-label="Category">${escapeHTML(CATEGORY_LABELS[product.category] || product.category)}</td>
              <td data-label="Price">${money(product.price)}</td>
              <td data-label="Stock">${stockPill(product)}</td>
              <td data-label="Action">
                <div class="row-actions">
                  <button class="ap-act" data-edit-product="${id}" aria-label="Edit ${escapeHTML(product.name)}">Edit</button>
                </div>
              </td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>`;
  }

  $("#invTiles").addEventListener("click", event => {
    const tile = event.target.closest("[data-tile]");
    if (!tile) return;
    $("#invStatus").value = tile.dataset.tile;
    renderInventory();
  });
  $("#invSearch").addEventListener("input", debounce(renderInventory, 150));
  $("#invCategory").addEventListener("change", renderInventory);
  $("#invStatus").addEventListener("change", renderInventory);

  // ----- the price and quantity fields only accept digits (a decimal point, minus, plus and "e" cannot even be typed) -----
  // Pasted text is cleaned to digits too. A number that is too small or too big is explained under the box while typing.
  const BLOCKED_KEYS = ["e", "E", "+", "-", ".", ","];
  function guardWholeNumberInput(input, check) {
    input.addEventListener("keydown", event => { if (BLOCKED_KEYS.includes(event.key)) event.preventDefault(); });
    input.addEventListener("input", () => {
      const clean = input.value.replace(/[^0-9]/g, "");
      if (clean !== input.value) input.value = clean;
      input.classList.remove("ap-bad");
      if (check) check(input);
    });
  }
  // under the price box: the rule in grey, turning red when the number typed breaks it
  function priceHint(input, hint) {
    const bad = input.value !== "" && !parsePrice(input.value).ok;
    hint.classList.toggle("ap-field-error", bad);
    hint.textContent = bad ? PRICE_MESSAGE : "Whole pesos only, 100 to 9,999.";
    input.classList.toggle("ap-bad", bad);
  }
  guardWholeNumberInput($("#productPrice"), input => priceHint(input, $("#productPriceHint")));
  guardWholeNumberInput($("#productStock"));
  document.addEventListener("keydown", event => {
    if (event.target.matches && event.target.matches("[data-whole]") && BLOCKED_KEYS.includes(event.key)) event.preventDefault();
  });
  document.addEventListener("input", event => {
    const input = event.target;
    if (!input.matches || !input.matches("[data-whole]")) return;
    const clean = input.value.replace(/[^0-9]/g, "");
    if (clean !== input.value) input.value = clean;
    input.classList.remove("ap-bad");
  });

  // ----- add a product (the form is hidden until the admin opens it) -----
  function showProductForm(show) {
    $("#productPanel").hidden = !show;
    $("#addProductBar").hidden = show;
    $("#openProductForm").setAttribute("aria-expanded", String(show));
    (show ? $("#productName") : $("#openProductForm")).focus();
  }
  $("#openProductForm").addEventListener("click", () => showProductForm(true));
  $("#closeProductForm").addEventListener("click", () => showProductForm(false));   // what was typed stays until the page is reloaded

  $("#productForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    const form = this;
    const errorBox = $("#productError");
    errorBox.textContent = "";
    $("#productPrice").classList.remove("ap-bad");

    const name = $("#productName").value.trim();
    if (name.length < 2) { errorBox.textContent = "Please enter a product name."; $("#productName").focus(); return; }

    const price = parsePrice($("#productPrice").value);
    if (!price.ok) { errorBox.textContent = price.error; $("#productPrice").classList.add("ap-bad"); $("#productPrice").focus(); return; }

    const body = {
      name, price: price.value,
      category: $("#productCategory").value,
      desc: $("#productDesc").value.trim(),
      image: $("#productImage").value.trim(),
      tag: $("#productTag").value.trim()
    };
    const stockText = $("#productStock").value.trim();
    if (stockText !== "") {
      const stock = parseWhole(stockText, 0, 100000, "Starting stock");
      if (!stock.ok) { errorBox.textContent = stock.error; $("#productStock").focus(); return; }
      body.stock = stock.value;
    }

    const button = $("button[type=submit]", form);
    button.disabled = true;
    try {
      await createProduct(body);                // the server checks everything again and says exactly what is wrong
      form.reset();
      $("#productImage").value = "";
      $("#productPreview").hidden = true;
      $("#productPreviewNote").textContent = "Choose a JPG, PNG or WebP picture (up to 2 MB). Leave it empty to use a plain cup picture.";
      renderInventory();
      loadStats().then(renderOverview);
      if (body.stock !== undefined) loadLog();
      toast(`${name} added. It's on the website menu now.`);
      showProductForm(false);
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  // choosing a picture uploads it right away and shows a preview, so a wrong picture is noticed BEFORE saving
  $("#productImageFile").addEventListener("change", async event => {
    const file = event.target.files[0];
    const img = $("#productPreview");
    const note = $("#productPreviewNote");
    $("#productImage").value = "";
    if (!file) { img.hidden = true; return; }
    note.textContent = "Uploading…";
    try {
      const path = await uploadProductImage(file);
      $("#productImage").value = path;
      img.dataset.noFallback = "";
      img.src = path;
      img.hidden = false;
      note.textContent = "This is how it will look.";
    } catch (error) {
      img.hidden = true;
      event.target.value = "";
      note.textContent = error.message;
    }
  });

  // ----- edit a product (name, price, category, description, picture, badge). Stock In / Out are opened from in here. -----
  // draft = what was typed but not saved yet, so it is still there after a visit to the stock window.
  function openProductEditor(product, draft = {}) {
    const value = {
      name: product.name,
      price: Number.isInteger(product.price) ? String(product.price) : "",
      category: product.category,
      desc: product.desc,
      tag: product.tag,
      image: product.image === PLACEHOLDER ? "" : product.image,
      ...draft
    };
    const cats = Object.entries(CATEGORY_LABELS).map(([key, label]) =>
      `<option value="${key}" ${value.category === key ? "selected" : ""}>${escapeHTML(label)}</option>`).join("");
    const counted = product.stock !== null && product.stock !== undefined;

    const form = openEditForm(`
      <p class="eyebrow">EDIT PRODUCT</p>
      <h2 class="modal-title" id="editTitle">${escapeHTML(product.name)}</h2>
      <form class="dialog-form" novalidate>
        <div class="ap-stockbox">
          <div><span class="ap-stockbox-label">Stock</span>${stockPill(product)}</div>
          <div class="ap-stockbox-actions">
            <button type="button" class="ap-act in" data-edit-stock="in">Stock In</button>
            <button type="button" class="ap-act out" data-edit-stock="out" ${counted && product.stock > 0 ? "" : "disabled"} title="${counted ? (product.stock > 0 ? "" : "Nothing left to remove") : "Stock is not counted yet. Use Stock In first."}">Stock Out</button>
          </div>
        </div>
        <label for="editName">Product name</label>
        <input id="editName" maxlength="60" value="${escapeHTML(value.name)}" autofocus>
        <div class="two-cols">
          <div><label for="editPrice">Price (₱)</label>
            <input id="editPrice" type="number" inputmode="numeric" min="100" max="9999" step="1" data-whole="4" value="${escapeHTML(value.price)}" placeholder="100 to 9,999">
            <small class="ap-hint">${Number.isInteger(product.price) ? "Whole pesos only, 100 to 9,999." : `Now ${escapeHTML(money(product.price))}: please set a whole-peso price from 100 to 9,999.`}</small></div>
          <div><label for="editCategory">Category</label><select id="editCategory">${cats}</select></div>
        </div>
        <label for="editDesc">Short description</label>
        <input id="editDesc" maxlength="70" value="${escapeHTML(value.desc)}">
        <div class="two-cols">
          <div><label for="editTag">Badge</label><input id="editTag" maxlength="20" value="${escapeHTML(value.tag)}" placeholder="e.g. New"></div>
          <div><label for="editImageFile">Product picture</label>
            <input id="editImageFile" type="file" accept="image/jpeg,image/png,image/webp">
            <input id="editImage" type="hidden" value="${escapeHTML(value.image)}">
            <img id="editImagePreview" class="thumb big" alt="" ${value.image ? "" : "hidden"} src="${escapeHTML(value.image)}">
            <small id="editImageNote">Choose a new picture to replace it (JPG, PNG or WebP, up to 2 MB).</small></div>
        </div>
        <p class="form-error" role="alert"></p>
        <div class="modal-actions">
          <button type="submit" class="primary-btn">Save changes</button>
          <button type="button" class="text-btn" data-dialog-close>Cancel</button>
        </div>
      </form>`,
      async form => {
        if ($("#editImageFile", form).dataset.busy) throw new Error("Please wait, the picture is still uploading.");
        const name = $("#editName", form).value.trim();
        if (name.length < 2) throw new Error("Please enter a product name.");
        const price = parsePrice($("#editPrice", form).value);
        if (!price.ok) { $("#editPrice", form).classList.add("ap-bad"); throw new Error(price.error); }

        await updateProduct(product.id, {
          name, price: price.value,
          category: $("#editCategory", form).value,
          desc: $("#editDesc", form).value.trim(),
          tag: $("#editTag", form).value.trim(),
          image: $("#editImage", form).value.trim()
        });
        renderInventory();
        toast(`${name} was updated. The website shows the change right away.`);
      });

    form.addEventListener("click", event => {
      const button = event.target.closest("[data-edit-stock]");
      if (!button) return;
      if ($("#editImageFile", form).dataset.busy) { $(".form-error", form).textContent = "Please wait, the picture is still uploading."; return; }
      const typed = {
        name: $("#editName", form).value,
        price: $("#editPrice", form).value,
        category: $("#editCategory", form).value,
        desc: $("#editDesc", form).value,
        tag: $("#editTag", form).value,
        image: $("#editImage", form).value
      };
      openStockEditor(product, button.dataset.editStock,
        () => openProductEditor(getProducts().find(entry => entry.id === product.id) || product, typed));
    });
    return form;
  }

  // the edit window: choosing a new picture uploads it and swaps the preview (saved together with "Save changes")
  document.addEventListener("change", async event => {
    if (event.target.id !== "editImageFile") return;
    const input = event.target;
    const file = input.files[0];
    const note = $("#editImageNote");
    if (!file) return;
    input.dataset.busy = "1";
    note.textContent = "Uploading…";
    try {
      const path = await uploadProductImage(file);
      $("#editImage").value = path;
      const img = $("#editImagePreview");
      img.dataset.noFallback = "";
      img.src = path;
      img.hidden = false;
      note.textContent = "New picture ready. Press Save changes.";
    } catch (error) {
      input.value = "";
      note.textContent = error.message;
    } finally {
      delete input.dataset.busy;
    }
  });

  // ----- Stock In / Stock Out / Recount. Every change needs a reason and is written to the Stock History. -----
  const REASONS = {
    in: ["Delivery from supplier", "Restock", "Returned item", "Counted again (more than recorded)"],
    out: ["Spoiled or expired", "Damaged", "Staff meal or sample", "Counted again (less than recorded)"],
    set: ["Counted again at closing", "Monthly stock count", "Correction"]
  };

  // back() returns to the Edit window (after saving, or with the Back button).
  function openStockEditor(product, mode, back) {
    const counted = product.stock !== null && product.stock !== undefined;
    const form = openEditForm(`
      <p class="eyebrow">STOCK</p>
      <h2 class="modal-title" id="editTitle">${escapeHTML(product.name)}</h2>
      <p class="modal-lede">${counted ? `In stock now: <b>${product.stock}</b>.` : "Stock is not counted for this item yet. The first Stock In starts the count."} Every change is saved in the Stock History with your name and the reason.</p>
      <form class="dialog-form" novalidate autocomplete="off">
        <label for="stockType">What happened?</label>
        <select id="stockType">
          <option value="in">Stock In: add items</option>
          <option value="out" ${counted ? "" : "disabled"}>Stock Out: remove items</option>
          <option value="set" ${counted ? "" : "disabled"}>Recount: set the exact number</option>
        </select>
        <label for="stockQty" id="stockQtyLabel">How many to add</label>
        <input id="stockQty" type="number" inputmode="numeric" min="1" max="100000" step="1" data-whole="6" placeholder="e.g. 20" autofocus>
        <small class="ap-hint" id="stockPreview"></small>
        <label for="stockReason">Reason (required)</label>
        <input id="stockReason" maxlength="80" list="stockReasons" placeholder="Pick one or type your own">
        <datalist id="stockReasons"></datalist>
        <p class="form-error" role="alert"></p>
        <div class="modal-actions">
          <button type="submit" class="primary-btn">Save stock</button>
          <button type="button" class="text-btn" data-stock-back>← Back to edit</button>
        </div>
      </form>`,
      async form => {
        const type = $("#stockType", form).value;
        const reason = $("#stockReason", form).value.trim();
        const qty = parseWhole($("#stockQty", form).value, type === "set" ? 0 : 1, 100000, type === "set" ? "The stock number" : "The quantity");
        if (!qty.ok) { $("#stockQty", form).classList.add("ap-bad"); throw new Error(qty.error); }
        if (reason.length < 3) throw new Error("Please write a short reason (for example: Restock, Spoiled, Counted again).");
        const have = counted ? product.stock : 0;
        if (type === "out" && qty.value > have) throw new Error(`That would make the stock negative. There are only ${have} left.`);
        if (type === "set" && qty.value === have) throw new Error("That is already the stock number.");

        const body = type === "set" ? { id: product.id, set: qty.value, reason } : { id: product.id, delta: type === "out" ? -qty.value : qty.value, reason };
        await api("POST", "products/stock", body);
        await loadProducts();
        renderInventory();
        loadLog();
        toast(type === "in" ? `Stock In saved: +${qty.value} ${product.name}.` : type === "out" ? `Stock Out saved: −${qty.value} ${product.name}.` : `Recount saved: ${product.name} is now ${qty.value}.`);
        back();
        return true;                              // keep the window open: it now shows the Edit form again
      });

    $("[data-stock-back]", form).addEventListener("click", back);
    const type = $("#stockType", form), qty = $("#stockQty", form), preview = $("#stockPreview", form);
    function sync() {
      const t = type.value;
      const have = counted ? product.stock : 0;
      $("#stockQtyLabel", form).textContent = t === "in" ? "How many to add" : t === "out" ? "How many to remove" : "The exact number in stock";
      qty.min = t === "set" ? "0" : "1";
      $("#stockReasons", form).innerHTML = REASONS[t].map(r => `<option value="${escapeHTML(r)}"></option>`).join("");
      const n = qty.value === "" ? null : Number(qty.value);
      preview.classList.remove("ap-field-error");
      if (n === null || !Number.isFinite(n)) preview.textContent = t === "out" && counted ? `Most you can remove: ${have}.` : "";
      else if (t === "in") preview.textContent = `New stock: ${have + n}.`;
      else if (t === "out") {
        if (n > have) { preview.textContent = `Only ${have} left, you cannot remove ${n}.`; preview.classList.add("ap-field-error"); }
        else preview.textContent = `New stock: ${have - n}.`;
      } else preview.textContent = `New stock: ${n} (${n - have >= 0 ? "+" : "−"}${Math.abs(n - have)}).`;
    }
    type.value = mode === "out" && counted ? "out" : "in";
    type.addEventListener("change", sync);
    qty.addEventListener("input", sync);
    sync();
    return form;
  }

  // ----- the Edit button in the inventory table -----
  $("#productList").addEventListener("click", event => {
    const edit = event.target.closest("[data-edit-product]");
    if (!edit) return;
    const product = getProducts().find(entry => entry.id === edit.dataset.editProduct);
    if (product) openProductEditor(product);
  });

  // put back any missing starter items (handy right after importing the database)
  $("#restoreMenu").addEventListener("click", async () => {
    try {
      const result = await restoreStarterMenu();
      renderInventory();
      toast(result.added || result.fixed
        ? `Starter menu restored (${result.added} added, ${result.fixed} pictures fixed).`
        : "Nothing to restore: all starter items are already on the menu.");
    } catch (error) {
      toast(error.message, "warn");
    }
  });

  // ----- Stock History (every Stock In and Stock Out, with filters) -----
  const log = { rows: [], total: 0, token: 0, loaded: false };

  function logQuery() {
    const query = {};
    const add = (key, id) => { const v = $(id).value.trim(); if (v) query[key] = v; };
    add("q", "#logSearch"); add("type", "#logType"); add("from", "#logFrom"); add("to", "#logTo");
    return query;
  }

  async function loadLog({ reset = true, keep = 0 } = {}) {
    const query = logQuery();
    if (query.from && query.to && query.from > query.to) {
      log.token++;
      $("#logCount").textContent = "The From date is after the To date. Please fix the dates.";
      $("#logList").innerHTML = "";
      $("#logMore").hidden = true;
      return;
    }
    const token = ++log.token;
    query.limit = keep ? Math.min(100, keep) : PAGE_SIZE;
    query.offset = reset ? 0 : log.rows.length;
    try {
      const data = await api("GET", "products/stock-log", null, query);
      if (token !== log.token) return;
      log.rows = reset ? data.log : log.rows.concat(data.log);
      log.total = data.total;
      log.loaded = true;
      fillWhenSelect($("#logWhen"), data.days, { custom: true });
      renderLog();
    } catch (error) {
      if (token !== log.token) return;
      if (error.status === 401) { location.replace(PAGES.login + "?expired=1"); return; }
      $("#logCount").textContent = error.message;
    }
  }

  function renderLog() {
    const rows = log.rows;
    const filtered = Object.keys(logQuery()).length > 0;
    $("#logCount").textContent = log.total
      ? `${log.total} movement${log.total === 1 ? "" : "s"}${filtered ? " found" : ""}${rows.length < log.total ? ` · showing ${rows.length}` : ""}` : "";
    $("#logReset").hidden = !filtered;
    $("#logMore").hidden = rows.length >= log.total;
    let last = "";
    const body = rows.map(entry => {
      const day = dayKey(entry.at);
      const heading = day !== last ? `<tr class="hf-day"><th colspan="4">${escapeHTML(dayTitle(entry.at))}</th></tr>` : "";
      last = day;
      const detail = [timeOnly(entry.at), entry.reason, entry.order ? "#" + entry.order : ""].filter(Boolean).join(" · ");
      return heading + `<tr>
          <td data-label="Product"><strong>${escapeHTML(entry.product)}</strong><small>${escapeHTML(detail)}</small></td>
          <td data-label="Change"><b class="${entry.type === "IN" ? "ap-in" : "ap-out"}">${entry.type === "IN" ? "▲ +" : "▼ −"}${entry.qty}</b></td>
          <td data-label="Stock">${entry.before} → <b>${entry.after}</b></td>
          <td data-label="By">${entry.by ? escapeHTML(entry.by) : "System"}</td>
        </tr>`;
    }).join("");
    $("#logList").innerHTML = !rows.length
      ? `<p class="empty">${filtered ? "No stock movements match those filters." : "No stock movements yet. Use Stock In to start counting an item."}</p>`
      : `<table class="stack-table"><thead><tr><th>Product</th><th>Change</th><th>Stock</th><th>By</th></tr></thead><tbody>${body}</tbody></table>`;
  }

  $("#logSearch").addEventListener("input", debounce(() => loadLog(), 300));
  ["#logType", "#logFrom", "#logTo"].forEach(id => $(id).addEventListener("change", () => loadLog()));
  $("#logMore").addEventListener("click", () => loadLog({ reset: false }));
  $("#logReset").addEventListener("click", () => {
    ["#logSearch", "#logType", "#logFrom", "#logTo"].forEach(id => { $(id).value = ""; });
    pickWhen("log", "all");
    loadLog();
  });

  loaders.inventory = () => { if (!log.loaded) loadLog(); };

  // ----- "When" (Orders History and Stock History): it fills the From / To dates; "Choose dates…" shows them -----
  function pickWhen(prefix, value) {
    $(`#${prefix}When`).value = value;
    $$(`.${prefix}-custom`).forEach(box => { box.hidden = value !== "custom"; });
    if (value !== "custom") {
      const { from = "", to = "" } = whenRange(value);
      $(`#${prefix}From`).value = from;
      $(`#${prefix}To`).value = to;
    }
  }
  $("#ohWhen").addEventListener("change", event => { pickWhen("oh", event.target.value); loadHistory(); });
  $("#logWhen").addEventListener("change", event => { pickWhen("log", event.target.value); loadLog(); });

  // ----- the Overview cards are buttons: they open what they count -----
  function openCard(name) {
    if (name === "reports" || name === "customers") return showSection(name);
    if (name === "couriers") { location.href = PAGES.staff + "#couriers"; return; }      // couriers are managed on the Staff page
    if (name === "products" || name === "lowstock") {
      $("#invStatus").value = name === "lowstock" ? "lowout" : "active";
      renderInventory();
      return showSection("inventory");
    }
    ["#ohSearch", "#ohType", "#ohPayment"].forEach(id => { $(id).value = ""; });
    $("#ohStatus").value = name === "pending" ? "Pending" : name === "out" ? "Out for delivery" : "";
    pickWhen("oh", "all");
    showSection("ordersHistory");
    loadHistory();
  }
  const statsGrid = $(".stats-grid");
  statsGrid.addEventListener("click", event => { const card = event.target.closest("[data-goto]"); if (card) openCard(card.dataset.goto); });
  statsGrid.addEventListener("keydown", event => {
    const card = event.target.closest("[data-goto]");
    if (card && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openCard(card.dataset.goto); }
  });

  // =====================================
  // THE CIRCLE AT THE TOP RIGHT: Profile (look at your details, full screen) / Settings (change them) / Log out
  // =====================================

  const adminLogin = () => (Store.user && (Store.user.username || Store.user.email)) || "";

  function paintChip() {
    const name = (Store.user && Store.user.name) || "Administrator";
    $("#profileName").textContent = name;
    $("#profileAvatar").textContent = name.charAt(0).toUpperCase();
  }

  function showSettings() {
    const name = (Store.user && Store.user.name) || "Administrator";
    $("#pfAvatar").textContent = name.charAt(0).toUpperCase();
    $("#pfName").textContent = name;
    $("#pfRole").textContent = "Administrator";
    $("#pfFullName").value = name;
    $("#pfLogin").value = adminLogin();
    $("#pwPanel").open = false;             // Change password starts closed and empty every time
    $("#passwordForm").reset();
    $("#pwError").textContent = "";
    showSection("profile");
  }

  $("#pfDone").addEventListener("click", () => showSection("overview"));
  wirePasswordForm($("#passwordForm"), () => toast("Password changed. Other devices were signed out."));

  function showProfilePanel() {
    openProfilePanel({
      name: (Store.user && Store.user.name) || "Administrator",
      role: "Administrator",
      rows: [["Full name", Store.user && Store.user.name], ["Role", "Administrator (full access)"], ["Sign in with", adminLogin()]],
      onEdit: showSettings,
      editLabel: "Open Settings"
    });
  }

  mountAccountMenu($("#profileMenuBtn"), () => ({
    head: [(Store.user && Store.user.name) || "Administrator", adminLogin() || "Administrator"],
    items: [
      { label: "Profile", icon: "user", onSelect: showProfilePanel },
      { label: "Settings", icon: "gear", onSelect: showSettings },
      { divider: true },
      { label: "Log out", icon: "out", danger: true, onSelect: () => confirmSignOutAndGoHome() }
    ]
  }));
  paintChip();

  // =====================================
  // NOTIFICATIONS (the shared bell, right of the profile button): the admin is told about every finished order
  // =====================================

  const bell = mountNotificationBell($("#profileMenuBtn"), {
    box: "admin",
    empty: "Finished orders show up here.",
    onPick: () => showSection("ordersHistory"),
    onFresh: fresh => toast(fresh[0].message)
  });

  // =====================================
  // LIVE UPDATES (the website, the staff page and the couriers change things while this page is open)
  // =====================================

  let knownOrders = new Set(getOrders().map(order => order.number));

  // shared.js asks the server every few seconds "did anything change?" and calls this only when it did.
  async function onServerChange(changed) {
    if (changed.orders) {
      bell.refresh();
      await loadStats();
      const fresh = getOrders().filter(order => !knownOrders.has(order.number));
      if (fresh.length) {
        fresh.forEach(order => knownOrders.add(order.number));
        toast(`New order #${fresh[0].number} from ${fresh[0].customer}!`);
      }
      renderOverview();
      // the open Orders History refreshes quietly (the rows already loaded stay)
      if (oh.loaded && !$("#ordersHistory").classList.contains("hidden") && oh.rows.length <= 100) loadHistory({ keep: Math.max(PAGE_SIZE, oh.rows.length) });
    }
    if (changed.products) {
      renderInventory();
      if (log.loaded && log.rows.length <= 100) loadLog({ keep: Math.max(PAGE_SIZE, log.rows.length) });
    }
    if (changed.orders || changed.products) loadStats().then(renderOverview);
  }

  function stamp() {
    $("#lastUpdated").textContent = "Updated " + new Date().toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  }
  stamp();

  startPolling({
    onChange: async changed => { await onServerChange(changed); stamp(); },
    onConnection: connectionBanner,
    onSessionLost: () => location.replace(PAGES.login + "?expired=1")
  });

  // ---------- start ----------

  renderOverview();
  renderInventory();
  if (location.hash === "#profile") showSettings();          // fills in the account boxes
  else showSection(location.hash.replace("#", "") || "overview");
}

initDashboard().catch(error => showFatal("The dashboard could not start", error.message));
