// =====================================
// JUVIRU CAFÉ - ADMIN EXTRAS
// Customers, Reports and the two extra Overview cards (registered customers, low stock).
// Loaded after admin.js (it uses the helpers from shared.js: api, $, $$, escapeHTML, money, Store ...).
// =====================================
(function () {
  const when = ms => ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  let toastTimer;
  function say(message, kind = "success") {
    const box = $("#adminToast");
    box.textContent = message;
    box.classList.toggle("success", kind === "success");
    box.classList.toggle("warn", kind === "warn");
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), 3400);
  }
  const fail = error => say(error.message || "Something went wrong.", "warn");

  // ---------- Overview: two extra cards (registered customers, low stock) ----------
  const grid = $(".stats-grid");
  if (grid) {
    grid.insertAdjacentHTML("beforeend", `
      <div class="stat-card" data-goto="customers" role="button" tabindex="0"><div class="stat-top"><p>Registered customers</p><span class="stat-icon">👤</span></div>
        <h2 id="xCustomers">0</h2><small>Accounts that can order</small></div>
      <div class="stat-card" data-goto="lowstock" role="button" tabindex="0"><div class="stat-top"><p>Low stock products</p><span class="stat-icon">⚠</span></div>
        <h2 id="xLowStock">0</h2><small>5 or fewer left (or out)</small></div>`);
  }

  function refreshOverview() {
    const counted = getProducts().filter(p => !p.archived && p.stock !== null && p.stock !== undefined);
    $("#xLowStock").textContent = counted.filter(p => p.stock <= p.lowAt).length;
  }
  async function refreshCustomerCount() {
    try { $("#xCustomers").textContent = (await api("GET", "customers")).customers.length; } catch { /* retry later */ }
  }

  // ---------- Customers ----------
  let customers = [];
  async function loadCustomers() {
    const data = await api("GET", "customers", null, { q: $("#customerSearch").value.trim() });
    customers = data.customers;
    $("#customerList").innerHTML = customers.length ? `
      <table class="stack-table"><thead><tr><th>Customer</th><th>Orders</th><th>Spent</th><th>Joined</th><th>Status</th><th>Action</th></tr></thead><tbody>
      ${customers.map(c => `<tr>
        <td data-label="Customer"><strong>${escapeHTML(c.name)}</strong><small>${escapeHTML(c.email || "")}</small></td>
        <td data-label="Orders">${c.orders}</td>
        <td data-label="Spent">${money(c.spent)}</td>
        <td data-label="Joined">${escapeHTML(when(c.since))}</td>
        <td data-label="Status">${c.active ? "Active" : '<span class="x-stock out">Switched off</span>'}</td>
        <td data-label="Action"><div class="row-actions">
          <button class="link-btn" data-cust-orders="${c.id}">Orders</button>
          <button class="${c.active ? "delete-btn" : "link-btn"}" data-cust-toggle="${c.id}">${c.active ? "Switch off" : "Switch on"}</button>
        </div></td></tr>`).join("")}
      </tbody></table>` : '<p class="empty">No customers found.</p>';
    $("#xCustomers").textContent = $("#customerSearch").value.trim() ? $("#xCustomers").textContent : customers.length;
  }

  let customerTimer;
  $("#customerSearch").addEventListener("input", () => { clearTimeout(customerTimer); customerTimer = setTimeout(() => loadCustomers().catch(fail), 300); });

  $("#customerList").addEventListener("click", async event => {
    const orders = event.target.closest("[data-cust-orders]");
    const toggle = event.target.closest("[data-cust-toggle]");
    try {
      if (orders) {
        const data = await api("GET", "customers/orders", null, { id: orders.dataset.custOrders });
        $("#customerOrdersPanel").hidden = false;
        $("#customerOrdersTitle").textContent = `${data.customer.name}'s orders`;
        $("#customerOrders").innerHTML = data.orders.length ? `<table class="stack-table"><thead><tr><th>Order</th><th>Date</th><th>Type</th><th>Total</th><th>Status</th><th>Payment</th></tr></thead><tbody>
          ${data.orders.map(o => `<tr><td data-label="Order">#${escapeHTML(o.number)}</td><td data-label="Date">${escapeHTML(o.date)}</td><td data-label="Type">${escapeHTML(o.type)}</td>
            <td data-label="Total">${money(o.total)}</td><td data-label="Status">${escapeHTML(o.status)}</td><td data-label="Payment">${escapeHTML(o.paymentStatus || "")}</td></tr>`).join("")}</tbody></table>`
          : '<p class="empty">No orders yet.</p>';
        $("#customerOrdersPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      if (toggle) {
        const c = customers.find(x => String(x.id) === toggle.dataset.custToggle);
        if (!c) return;
        const msg = c.active ? `Switch off ${c.name}'s account? They will not be able to sign in. Their orders stay.` : `Switch ${c.name}'s account back on?`;
        const yes = await confirmDialog({ title: c.active ? "Switch off this account?" : "Switch this account on?", message: msg, confirmText: c.active ? "Switch off" : "Switch on", cancelText: "Cancel", danger: c.active });
        if (!yes) return;
        await api("POST", "customers/active", { id: c.id, active: !c.active });
        await loadCustomers();
        say(c.active ? `${c.name} was switched off.` : `${c.name} was switched on.`);
      }
    } catch (error) { fail(error); }
  });

  // ---------- Reports ----------
  let period = "daily";
  let reportData = null;

  // ---------- charts ----------
  const PIE_COLORS = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)"];            // Delivery, Pick up, Dine in (fixed order)
  const shortDay = (label, long = false) => {
    const [y, m, d] = label.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    if (period === "monthly") return date.toLocaleDateString("en-PH", long ? { month: "long", year: "numeric" } : { month: "short" });
    const text = date.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
    return long ? (period === "weekly" ? "Week of " + text : date.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" })) : text;
  };
  const niceMax = value => {
    if (value <= 0) return 100;
    const step = Math.pow(10, Math.floor(Math.log10(value)));
    return step * [1, 2, 2.5, 5, 10].find(m => value <= m * step);
  };

  function columnChart(series) {
    const top = niceMax(Math.max(...series.map(s => s.revenue)));
    const best = Math.max(...series.map(s => s.revenue));
    const every = series.length > 8 ? 2 : 1;
    return `<div class="viz-columns">
      <div class="viz-yaxis" aria-hidden="true"><span>${money(top)}</span><span>${money(top / 2)}</span><span>${money(0)}</span></div>
      <div class="viz-plot">
        <i class="viz-grid" style="top:0"></i><i class="viz-grid" style="top:50%"></i><i class="viz-grid base" style="top:100%"></i>
        ${series.map((s, i) => {
          const tip = `${shortDay(s.label, true)}: ${money(s.revenue)} · ${s.completed} completed order${s.completed === 1 ? "" : "s"}`;
          const labelled = s.revenue > 0 && (s.revenue === best || i === series.length - 1);
          return `<div class="viz-slot" tabindex="0" data-tip="${escapeHTML(tip)}" aria-label="${escapeHTML(tip)}">
              <div class="viz-col" style="height:${s.revenue / top * 100}%">${labelled ? `<b>${money(s.revenue)}</b>` : ""}</div>
              <small>${(series.length - 1 - i) % every === 0 ? escapeHTML(shortDay(s.label)) : ""}</small>
            </div>`;
        }).join("")}
      </div>
    </div>`;
  }

  function pieChart(types) {
    const total = types.reduce((sum, t) => sum + t.orders, 0);
    if (!total) return '<p class="empty">No completed orders in this period.</p>';
    const R = 62, C = 2 * Math.PI * R;
    const parts = types.filter(t => t.orders).length;
    let start = 0;
    const slices = types.map((t, i) => {
      if (!t.orders) return "";
      const length = t.orders / total * C;
      const tip = `${t.name}: ${t.orders} order${t.orders === 1 ? "" : "s"} (${Math.round(t.orders / total * 100)}%) · ${money(t.revenue)}`;
      const slice = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${PIE_COLORS[i]}" stroke-width="30" stroke-dasharray="${Math.max(0, length - (parts > 1 ? 2 : 0))} ${C}" stroke-dashoffset="${-start}" transform="rotate(-90 80 80)" tabindex="0" data-tip="${escapeHTML(tip)}" aria-label="${escapeHTML(tip)}"/>`;
      start += length;
      return slice;
    }).join("");
    return `<div class="viz-pie">
      <svg viewBox="0 0 160 160" role="img" aria-label="Completed orders by order type">${slices}
      </svg>
      <ul class="viz-legend">${types.map((t, i) => `<li><i style="background:${PIE_COLORS[i]}"></i><span>${escapeHTML(t.name)}</span><b>${t.orders}</b><small>${Math.round(t.orders / total * 100)}% · ${money(t.revenue)}</small></li>`).join("")}</ul>
    </div>`;
  }

  function sellerBars(products) {
    if (!products.length) return '<p class="empty">No completed orders in this period.</p>';
    const top = products;
    const most = Math.max(...top.map(p => p.quantity));
    return `<ul class="viz-bars">${top.map(p => `<li tabindex="0" data-tip="${escapeHTML(`${p.name}: ${p.quantity} sold in ${p.orders} order${p.orders === 1 ? "" : "s"} · ${money(p.revenue)}`)}">
        <span>${escapeHTML(p.name)}</span><b>${p.quantity} sold · ${money(p.revenue)}</b>
        <div><i style="width:${p.quantity / most * 100}%"></i></div></li>`).join("")}</ul>`;
  }

  // one small label that follows whatever mark is pointed at or focused
  const tip = document.createElement("div");
  tip.className = "viz-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.appendChild(tip);
  function showTip(mark) {
    tip.textContent = mark.dataset.tip;
    tip.hidden = false;
    const box = mark.getBoundingClientRect();
    const left = Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, box.left + box.width / 2 - tip.offsetWidth / 2));
    tip.style.left = left + "px";
    tip.style.top = Math.max(8, box.top - tip.offsetHeight - 6) + "px";
  }
  const hideTip = () => { tip.hidden = true; };
  ["pointerover", "focusin"].forEach(type => $("#reportBody").addEventListener(type, event => { const mark = event.target.closest("[data-tip]"); if (mark) showTip(mark); else hideTip(); }));
  ["pointerleave", "focusout"].forEach(type => $("#reportBody").addEventListener(type, hideTip));
  window.addEventListener("scroll", hideTip, true);

  let reportDrawn = "";

  async function loadReports() {
    const [r, rv] = await Promise.all([api("GET", "reports", null, { period }), api("GET", "reviews")]);
    reportData = r;
    const fresh = JSON.stringify([period, r, rv]);
    if (fresh === reportDrawn) return;                    // nothing changed: do not redraw under the reader
    reportDrawn = fresh;
    hideTip();
    const opened = new Set($$("#reportBody details[open]").map(d => d.dataset.drop));      // stay open across redraws
    const drop = (key, title, count, body) => `<details class="viz-drop" data-drop="${key}" ${opened.has(key) ? "open" : ""}>
        <summary><span>${title}</span>${count === null ? "" : `<b>${count}</b>`}</summary><div class="viz-drop-body">${body}</div></details>`;
    // the number on a dropdown always says what it counts
    const many = (n, one, more = one + "s") => `${n} ${n === 1 ? one : more}`;
    const delivered = r.couriers.reduce((sum, c) => sum + c.delivered, 0);
    $("#reportBody").innerHTML = `
      <div class="x-tiles">
        <div><b>${money(r.totals.revenue)}</b><span>Revenue</span></div>
        <div><b>${r.totals.completed}</b><span>Completed orders</span></div>
        <div><b>${r.totals.cancelled}</b><span>Cancelled orders</span></div>
        <div><b>${rv.summary.rating === null ? "-" : rv.summary.rating + " ★"}</b><span>Average rating (${rv.summary.count})</span></div>
      </div>
      <figure class="viz-card">
        <figcaption><h3>Sales per ${period === "daily" ? "day" : period === "weekly" ? "week" : "month"}</h3><small>Last ${period === "daily" ? "7 days" : period === "weekly" ? "12 weeks" : "12 months"}</small></figcaption>
        ${columnChart(r.series)}
      </figure>
      <figure class="viz-card"><figcaption><h3>Orders by type</h3></figcaption>${pieChart(r.types || [])}</figure>
      ${drop("products", "Best-selling products", many(r.products.length, "product"), sellerBars(r.products))}
      ${drop("couriers", "Courier performance", `${delivered} delivered`,r.couriers.length ? `<table class="stack-table"><thead><tr><th>Courier</th><th>Delivered</th><th>Average trip</th></tr></thead><tbody>
        ${r.couriers.map(c => `<tr><td data-label="Courier">${escapeHTML(c.name)}</td><td data-label="Delivered">${c.delivered}</td><td data-label="Trip">${c.avgMinutes === null ? "-" : c.avgMinutes + " min"}</td></tr>`).join("")}</tbody></table>` : '<p class="empty">No couriers yet.</p>')}
      ${drop("feedback", "Customer feedback", many(rv.summary.count, "review"),rv.reviews.length ? `<ul class="x-reviews">${rv.reviews.map(v => `<li><b>${"★".repeat(v.rating)}${"☆".repeat(5 - v.rating)}</b>
        ${v.deliveryRating ? ` · delivery ${v.deliveryRating}/5` : ""} · #${escapeHTML(v.number)} · ${escapeHTML(v.customer)} <small>${escapeHTML(when(v.at))}</small>
        ${v.comment ? `<p>${escapeHTML(v.comment)}</p>` : ""}</li>`).join("")}</ul>` : '<p class="empty">No reviews yet.</p>')}`;
  }

  $("#reportPeriod").addEventListener("click", event => {
    const b = event.target.closest("[data-period]");
    if (!b) return;
    period = b.dataset.period;
    $$("#reportPeriod button").forEach(x => x.classList.toggle("active", x === b));
    loadReports().catch(fail);
  });

  const cell = v => `"${String(v).replace(/"/g, '""')}"`;
  $("#exportReport").addEventListener("click", () => {
    if (!reportData) return say("Open a report first.", "warn");
    const rows = [["Period", "Orders placed", "Completed", "Cancelled", "Revenue"],
      ...reportData.series.map(s => [s.label, s.orders, s.completed, s.cancelled, s.revenue]), [],
      ["Product", "Sold", "In orders", "Sales"], ...reportData.products.map(p => [p.name, p.quantity, p.orders, p.revenue]), [],
      ["Courier", "Delivered", "Average minutes"], ...reportData.couriers.map(c => [c.name, c.delivered, c.avgMinutes === null ? "" : c.avgMinutes])];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    link.download = `juviru-report-${period}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    say("Report exported.");
  });

  // load a section whenever it is opened: the sidebar, an Overview card, or a reload on that page
  function loadSection(name) {
    if (name === "customers") loadCustomers().catch(fail);
    if (name === "reports") loadReports().catch(fail);
  }
  document.addEventListener("section-open", event => loadSection(event.detail));
  const shown = document.querySelector(".content-section:not(.hidden)");       // opened before this file was loaded
  if (shown) loadSection(shown.id);

  // quiet background refresh: the low-stock card, and the Reports page while it is open
  function tick() {
    if (document.hidden) return;
    refreshOverview();
    if (!$("#reports").classList.contains("hidden")) loadReports().catch(() => {});
  }
  refreshOverview();
  refreshCustomerCount();
  setInterval(tick, 6000);
})();
