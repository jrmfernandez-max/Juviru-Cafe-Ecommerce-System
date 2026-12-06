// =====================================
// JUVIRU CAFÉ - STAFF PAGE
// (needs shared.js and tracker.js loaded first. Sign-in happens on login.html)
// Staff run the day: confirm orders, follow each delivery on the live map, look at the proof photo, and look after the
// couriers (time-in, profile, accounts). A confirmed delivery goes to the next free courier in line by itself; the staff
// can still pick or change the courier. Picking up, starting and completing a delivery is done by the courier.
// The server decides what is allowed (api/orders_lib.php). This page only shows its answers.
// =====================================

(function () {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  if (!getSession() || !["staff", "admin"].includes(getSession().role)) { location.replace(PAGES.login); return; }
  document.body.classList.add("authed");

  const MIN_PASSWORD = (Store.config && Store.config.minPassword) || 8;
  const USERNAME_RULE = /^[a-z0-9._-]{3,20}$/;
  const MAX_ACTIVE = (Store.config && Store.config.courierMaxActive) || 3;
  const TITLES = { orders: "Orders", couriers: "Couriers", profile: "Settings" };

  let orderFilter = "open";
  let orderType = "all";
  let orderWhen = "all";
  let courierShow = "all";                       // "all" | "on" | "free" (picked with the number cards)
  let orderQuery = "";
  let courierQuery = "";
  let orderLimit = 200;
  let openOrderNumber = null;
  let orderModalSig = "";
  let mapHandle = null;
  let toastTimer;

  pollOrderQuery = () => ({ limit: orderLimit });

  // ---------- small helpers ----------

  function toast(message, kind = "success") {
    const box = $("#adminToast");
    box.textContent = message;
    box.classList.toggle("success", kind === "success");
    box.classList.toggle("warn", kind === "warn");
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), kind === "warn" ? 5000 : 3400);
  }

  // Puts a spinner on a button while the server works, and blocks a second click (no double confirm / double assign).
  async function busy(button, work) {
    if (button && button.classList.contains("is-busy")) return;
    if (button) { button.classList.add("is-busy"); button.disabled = true; }
    try { return await work(); }
    finally { if (button && document.contains(button)) { button.classList.remove("is-busy"); button.disabled = false; } }
  }

  const statusClass = status => slug(status);
  const orderOf = number => getOrders().find(entry => String(entry.number) === String(number));
  const dayLabel = ms => ms ? new Date(ms).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" }) : "";

  // After the server says no (somebody else changed the order first ...): show its message, download the newest data.
  async function resync(error) {
    if (error) toast(error.message, "warn");
    if (error && error.status === 401) { location.replace(PAGES.login + "?expired=1"); return; }
    try { await Promise.all([loadOrders({ limit: orderLimit }), loadCouriers()]); } catch { /* the next automatic refresh tries again */ }
    renderAll();
  }

  // ---------- sections ----------

  function showSection(name) {
    if (!TITLES[name]) name = "orders";
    $$(".content-section").forEach(section => section.classList.toggle("hidden", section.id !== name));
    $$(".nav-btn").forEach(button => {
      const on = button.dataset.section === name;
      button.classList.toggle("active", on);
      if (on) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    });
    $("#pageTitle").textContent = TITLES[name];
    try { history.replaceState(null, "", "#" + name); } catch { /* file:// can refuse this */ }
    window.scrollTo({ top: 0 });
  }
  $$("[data-section]").forEach(button => button.addEventListener("click", () => showSection(button.dataset.section)));

  const me = getSession();
  $("#topEyebrow").textContent = "JUVIRU CAFÉ / " + (me.role === "admin" ? "ADMIN VIEW" : "STAFF");

  // ---------- dialogs (one overlay shared by the order window and the small forms) ----------

  let lastFocus = null;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function showDialog(modal) {
    if (!$(".admin-modal.open")) lastFocus = document.activeElement;
    modal.classList.add("open");
    $("#modalOverlay").classList.add("open");
    const target = $("[autofocus]", modal) || $(".modal-x", modal) || $(FOCUSABLE, modal);
    const go = () => { if (target && modal.classList.contains("open") && !modal.contains(document.activeElement)) target.focus({ preventScroll: true }); };
    requestAnimationFrame(go);
    setTimeout(go, 120);
  }

  function hideDialog(modal) {
    modal.classList.remove("open");
    if (!$(".admin-modal.open")) {
      $("#modalOverlay").classList.remove("open");
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
      lastFocus = null;
    }
  }

  function stopMap() {
    if (mapHandle) { try { mapHandle.destroy(); } catch { /* ignore */ } mapHandle = null; }
  }

  function closeOrderModal() {
    openOrderNumber = null;
    orderModalSig = "";
    stopMap();
    hideDialog($("#orderModal"));
  }
  function closeEditModal() {
    hideDialog($("#editModal"));
    $("#editModalBody").innerHTML = "";
  }
  $("#closeOrderModal").addEventListener("click", closeOrderModal);
  $("#closeEditModal").addEventListener("click", closeEditModal);
  $("#modalOverlay").addEventListener("click", () => { if ($("#editModal").classList.contains("open")) closeEditModal(); else closeOrderModal(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if ($("#editModal").classList.contains("open")) closeEditModal();
      else if ($("#orderModal").classList.contains("open")) closeOrderModal();
    }
    if (event.key === "Tab") {                                   // keep Tab inside the top window
      const modal = $("#editModal.open") || $("#orderModal.open");
      if (!modal) return;
      const items = $$(FOCUSABLE, modal).filter(el => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });

  // A small form in the "editModal". onSubmit(form) may throw an Error: its message is shown inside the form.
  function openForm(html, onSubmit) {
    $("#editModalBody").innerHTML = html;
    const form = $("form", $("#editModalBody"));
    if (form) {
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const error = $(".form-error", form);
        const submit = $('[type="submit"]', form);
        if (error) error.textContent = "";
        try {
          await busy(submit, () => onSubmit(form));
          closeEditModal();
        } catch (problem) {
          if (error) error.textContent = problem.message || "That did not work. Please try again.";
          else toast(problem.message, "warn");
        }
      });
    }
    showDialog($("#editModal"));
  }
  document.addEventListener("click", event => { if (event.target.closest("[data-dialog-close]")) closeEditModal(); });

  // =====================================
  // ORDERS
  // =====================================

  const FILTERS = [
    ["open", "Open"], ["Pending", "Pending"], ["Processing", "Processing"], ["Ready", "Ready"],
    ["Out for delivery", "Out for delivery"], ["done", "Finished"], ["Cancelled", "Cancelled"], ["all", "All"]
  ];
  const isOpenStatus = status => !["Delivered", "Completed", "Cancelled"].includes(status);

  function matchesFilter(order, filter) {
    const status = getStatus(order);
    if (filter === "all") return true;
    if (filter === "open") return isOpenStatus(status);
    if (filter === "done") return status === "Delivered" || status === "Completed";
    return status === filter;
  }

  function payPill(order) {
    const label = PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus || "";
    return label ? `<span class="sp-pill ${slug(label)}">${escapeHTML(label)}</span>` : "";
  }

  function itemsLine(order) {
    const list = (order.items || []).map(item => `${item.quantity} × ${escapeHTML(item.name)}`);
    return list.length > 3 ? list.slice(0, 3).join(", ") + ` +${list.length - 3} more` : list.join(", ");
  }

  // The buttons for one order. What can be pressed depends on the status (the server checks again).
  function orderActions(order) {
    const number = escapeHTML(order.number);
    const status = getStatus(order);
    const delivery = isDelivery(order);
    const out = [];

    if (status === "Pending") {
      out.push(`<button class="sp-btn primary" data-confirm="${number}">Confirm order</button>`);
    } else if (delivery && status === "Processing") {
      out.push(order.courier
        ? `<button class="sp-btn" data-assign="${number}">Change courier</button>`
        : `<button class="sp-btn primary" data-assign="${number}">Assign courier</button>`);
    } else if (!delivery && (status === "Processing" || status === "Ready")) {
      const next = nextStatusOf(order);
      if (next) out.push(`<button class="sp-btn primary" data-advance="${number}" data-next="${escapeHTML(next)}">${next === "Ready" ? "Mark ready" : next === "Completed" ? (order.type === "Dine in" ? "Mark served" : "Mark picked up") : "Mark " + escapeHTML(next)}</button>`);
    } else if (status === "Out for delivery") {
      out.push(`<button class="sp-btn blue" data-view="${number}" data-map="1">Track live</button>`);
    } else if (status === "Delivered" && order.proof) {
      out.push(`<button class="sp-btn primary" data-view="${number}">View proof</button>`);
    }
    out.push(`<button class="sp-btn" data-view="${number}">Details</button>`);
    if (!["Delivered", "Completed", "Cancelled"].includes(status)) out.push(`<button class="sp-btn danger" data-cancel="${number}">Cancel</button>`);
    return out.join("");
  }

  function orderCard(order) {
    const status = getStatus(order);
    const delivery = isDelivery(order);
    const fee = Number(order.deliveryFee || 0);
    const hint = status === "Pending"
      ? `<p class="sp-hint">New order. Confirm it so the customer knows the café has it.</p>`
      : delivery && status === "Processing" && !order.courier
        ? `<p class="sp-hint">${order.autoHold
            ? "No courier. Choose one: this order is not given out automatically any more."
            : "Waiting for a free courier. The next one in line gets it automatically (a scheduled order shortly before its time)."}</p>` : "";
    return `
      <article class="sp-card ${status === "Pending" ? "is-new" : ""}" data-card="${escapeHTML(order.number)}">
        <div class="sp-card-head">
          <div><h3>#${escapeHTML(order.number)}</h3><small>${escapeHTML(clockTime(order.createdAt))} · ${escapeHTML(timeAgo(order.createdAt))}</small></div>
          <div class="sp-pills"><span class="sp-pill ${statusClass(status)}">${escapeHTML(status)}</span>${payPill(order)}</div>
        </div>
        <div class="sp-meta">
          <div class="sp-row"><span>Customer</span><span>${escapeHTML(order.customer || "Guest")}${order.phone ? ` · ${escapeHTML(order.phone)}` : ""}</span></div>
          <div class="sp-row"><span>Type</span><span>${escapeHTML(orderTypeLine(order))}</span></div>
          <div class="sp-row"><span>Payment</span><span>${escapeHTML(order.payment || "—")}</span></div>
          ${order.notes ? `<div class="sp-row"><span>Notes</span><span>${escapeHTML(order.notes)}</span></div>` : ""}
          ${delivery ? `<div class="sp-row"><span>Address</span><span>${escapeHTML(order.address || "—")}</span></div>
          <div class="sp-row"><span>Courier</span><span>${order.courierName ? `<b>${escapeHTML(order.courierName)}</b>${status === "Processing" ? (order.pickedUpAt ? " · picked up " + escapeHTML(dayLabel(order.pickedUpAt)) : " · waiting for pick-up") : ""}` : "Not assigned yet"}</span></div>` : ""}
        </div>
        <p class="sp-items">${itemsLine(order)}</p>
        <div class="sp-total"><span>Total</span><span>${money(order.total)}${fee ? ` <small>incl. ${money(fee)} delivery</small>` : ""}</span></div>
        ${hint}
        <div class="sp-actions">${orderActions(order)}</div>
      </article>`;
  }

  const PRIORITY = { Pending: 0, Processing: 1, Ready: 2, "Out for delivery": 3 };

  // The sidebar badge shows how many orders wait for confirmation. (The row of count cards that used to sit above the filters
  // repeated the filter counts, so it is gone: the filters below are the one place that shows the numbers.)
  function renderStats() {
    const pending = getOrders().filter(order => getStatus(order) === "Pending").length;
    const badge = $("#pendingBadge");
    badge.hidden = pending === 0;
    badge.textContent = pending;
  }

  function renderOrders() {
    const everything = getOrders();
    renderStats();
    fillWhenSelect($("#orderWhen"), countDays(everything.map(order => order.createdAt)), { selected: orderWhen });
    const orders = everything.filter(order => inWhen(order.createdAt, orderWhen));

    // only the choices that have orders are shown (plus Open, All and the one that is picked)
    $("#orderFilters").innerHTML = FILTERS.filter(([key]) => key === "open" || key === "all" || key === orderFilter || orders.some(order => matchesFilter(order, key))).map(([key, label]) =>
      `<button type="button" class="chip ${orderFilter === key ? "active" : ""} ${key === "Pending" && orders.some(order => getStatus(order) === "Pending") ? "is-hot" : ""}" data-filter="${escapeHTML(key)}" aria-pressed="${orderFilter === key}">${escapeHTML(label)}<b>${orders.filter(order => matchesFilter(order, key)).length}</b></button>`
    ).join("");

    const query = orderQuery.trim().toLowerCase();
    let list = orders.filter(order =>
      matchesFilter(order, orderFilter) &&
      (orderType === "all" || order.type === orderType) &&
      (!query || [order.number, order.customer, order.email, order.phone, order.address, order.courierName].join(" ").toLowerCase().includes(query))
    );
    if (orderFilter === "open") {
      list = [...list].sort((a, b) => (PRIORITY[getStatus(a)] - PRIORITY[getStatus(b)]) || ((a.createdAt || 0) - (b.createdAt || 0)));   // needs-action first, longest waiting first
    }

    $("#orderGrid").innerHTML = list.length
      ? list.map(orderCard).join("")
      : `<p class="sp-empty">${orders.length ? "No orders match that filter." : "No orders yet. New orders from the website show up here by themselves."}</p>`;

    const more = (Store.orderMeta.total || 0) > everything.length;
    $("#orderMore").hidden = !more;
    refreshOrderModal();
  }

  $("#orderFilters").addEventListener("click", event => {
    const chip = event.target.closest("[data-filter]");
    if (!chip) return;
    orderFilter = chip.dataset.filter;
    renderOrders();
  });
  $("#orderType").addEventListener("change", event => { orderType = event.target.value; renderOrders(); });
  $("#orderWhen").addEventListener("change", event => { orderWhen = event.target.value; renderOrders(); });
  let searchTimer;
  $("#orderSearch").addEventListener("input", event => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { orderQuery = event.target.value; renderOrders(); }, 150);
  });
  $("#loadMore").addEventListener("click", async () => {
    orderLimit += 200;
    try { await loadOrders({ limit: orderLimit }); renderOrders(); } catch (error) { toast(error.message, "warn"); }
  });

  // ---------- actions on an order ----------

  async function changeStatus(number, status, reason = "", button = null) {
    await busy(button, async () => {
      try {
        await setOrderStatus(number, status, reason);
        await loadCouriers();
        renderAll();
        const saved = orderOf(number);
        toast(status === "Processing"
          ? `Order #${number} confirmed.${saved && saved.courierName ? ` Given to ${saved.courierName} (next in line).` : " The customer was told it is now processing."}`
          : `Order #${number} is now ${status}.`);
      } catch (error) { await resync(error); }
    });
  }

  function askCancel(number) {
    openForm(`
      <p class="eyebrow">CANCEL ORDER</p>
      <h2 class="modal-title" id="editTitle">Cancel #${escapeHTML(number)}?</h2>
      <p class="modal-lede">The customer is told why. A cancelled order cannot be brought back.</p>
      <form class="dialog-form" novalidate>
        <label for="cancelWhy">Reason</label>
        <select id="cancelWhy" autofocus>
          <option>Item sold out</option>
          <option>Customer asked to cancel</option>
          <option>Cannot deliver to that address</option>
          <option>Café is closing</option>
          <option value="other">Other (write it below)</option>
        </select>
        <input id="cancelOther" type="text" maxlength="120" placeholder="Write the reason" hidden aria-label="Other reason">
        <p class="form-error" role="alert"></p>
        <div class="modal-actions">
          <button type="submit" class="delete-btn">Yes, cancel the order</button>
          <button type="button" class="text-btn" data-dialog-close>Keep the order</button>
        </div>
      </form>`,
      async form => {
        const pick = $("#cancelWhy", form).value;
        const reason = pick === "other" ? $("#cancelOther", form).value.trim() : pick;
        if (reason.length < 3) throw new Error("Please write a short reason (at least 3 letters).");
        try {
          await setOrderStatus(number, "Cancelled", reason);
          await loadCouriers();
          renderAll();
          toast(`Order #${number} was cancelled.`);
        } catch (error) { await resync(); throw error; }
      });
    $("#cancelWhy").addEventListener("change", event => {
      const other = $("#cancelOther");
      other.hidden = event.target.value !== "other";
      if (!other.hidden) other.focus();
    });
  }

  // The list of couriers who can take a delivery RIGHT NOW (timed in, switched on, below the limit), earliest time-in first.
  async function askAssign(number) {
    const order = orderOf(number);
    if (!order) return;
    $("#editModalBody").innerHTML = `<p class="eyebrow">ASSIGN COURIER</p><h2 class="modal-title" id="editTitle">Order #${escapeHTML(number)}</h2><p class="modal-lede">Loading the couriers on duty…</p>`;
    showDialog($("#editModal"));
    let data;
    try { data = await api("GET", "couriers/eligible"); }
    catch (error) { closeEditModal(); toast(error.message, "warn"); return; }
    const list = data.couriers || [];
    const current = order.courier ? `<p class="sp-hint">Now with <b>${escapeHTML(order.courierName)}</b>. Choosing someone else, or "Take off", changes only this order.</p>` : "";
    $("#editModalBody").innerHTML = `
      <p class="eyebrow">ASSIGN COURIER</p>
      <h2 class="modal-title" id="editTitle">Order #${escapeHTML(number)}</h2>
      <p class="modal-lede">${escapeHTML(order.address || "")}</p>
      ${current}
      ${list.length ? `<p class="modal-lede">In line order: free couriers first, the one waiting the longest on top. Only couriers below ${MAX_ACTIVE} deliveries are listed.</p>
      <ul class="sp-pick" data-order="${escapeHTML(number)}">${list.map((c, i) => `
        <li>
          <span class="sp-rank" title="${c.queue ? "Place in line" : "On a delivery"}">${c.queue || "–"}</span>
          <div><strong>${escapeHTML(c.name)}</strong>
            <small>Timed in ${escapeHTML(dayLabel(c.timeIn))} · ${c.activeOrders ? c.activeOrders + " active" : "free"} · ${escapeHTML(c.vehicleModel || c.vehicle || "no vehicle yet")}</small></div>
          <button type="button" class="sp-btn primary" data-pick="${escapeHTML(c.username)}" ${order.courier === c.username ? "disabled" : ""}>${order.courier === c.username ? "Current" : "Assign"}</button>
        </li>`).join("")}</ul>`
        : `<p class="sp-hint">No courier is available.</p>`}
      <div class="modal-actions">
        ${order.courier ? `<button type="button" class="delete-btn" data-unassign="${escapeHTML(number)}">Take off ${escapeHTML(order.courierName)}</button>` : ""}
        <button type="button" class="text-btn" data-dialog-close>Close</button>
      </div>`;
  }

  async function assignTo(number, username, button) {
    const had = orderOf(number);
    await busy(button, async () => {
      try {
        await assignCourier(number, username, had && had.courier);
        await loadCouriers();
        closeEditModal();
        renderAll();
        const order = orderOf(number);
        toast(username ? `Order #${number} assigned to ${order && order.courierName ? order.courierName : "the courier"}.` : `Order #${number} has no courier now.`);
      } catch (error) { closeEditModal(); await resync(error); }
    });
  }

  async function markRefunded(number, button) {
    if (!await confirmDialog({ title: "Mark as refunded", message: `Mark order #${number} as refunded? Do this only after you returned the money to the customer.`, confirmText: "Yes, refunded" })) return;
    await busy(button, async () => {
      try { await refundOrder(number); renderAll(); toast(`Order #${number} marked as refunded.`); }
      catch (error) { await resync(error); }
    });
  }

  // one click handler for every button on the order cards and inside the order window
  document.addEventListener("click", event => {
    const el = event.target.closest("[data-confirm],[data-assign],[data-unassign],[data-pick],[data-advance],[data-cancel],[data-view],[data-refund],[data-print-order]");
    if (!el || !document.body.contains(el)) return;
    if (el.hasAttribute("data-print-order")) { window.print(); return; }

    const number = el.dataset.confirm || el.dataset.assign || el.dataset.unassign || el.dataset.advance || el.dataset.cancel || el.dataset.view || el.dataset.refund;

    if (el.dataset.confirm) changeStatus(number, "Processing", "", el);
    else if (el.dataset.advance) changeStatus(number, el.dataset.next, "", el);
    else if (el.dataset.assign) askAssign(number);
    else if (el.dataset.pick) assignTo(el.closest(".sp-pick").dataset.order, el.dataset.pick, el);
    else if (el.dataset.unassign) assignTo(number, "", el);
    else if (el.dataset.cancel) {
      if ($("#orderModal").classList.contains("open")) closeOrderModal();
      askCancel(number);
    } else if (el.dataset.refund) markRefunded(number, el);
    else if (el.dataset.view) openOrderModal(number);
  });

  // ---------- the order window: details, live map, proof photo, history ----------

  const orderSig = order => [getStatus(order), order.courier, order.pickedUpAt, order.autoHold, order.proof && order.proof.at, order.paymentStatus, order.tracking, (order.history || []).length].join("|");

  function openOrderModal(number) {
    openOrderNumber = String(number);
    stopMap();
    renderOrderModal();
    showDialog($("#orderModal"));
  }

  function refreshOrderModal() {
    if (!openOrderNumber) return;
    const order = orderOf(openOrderNumber);
    if (!order) { closeOrderModal(); return; }
    if (orderSig(order) !== orderModalSig) renderOrderModal();
  }

  function renderOrderModal() {
    const order = orderOf(openOrderNumber);
    if (!order) return;
    orderModalSig = orderSig(order);
    stopMap();

    const status = getStatus(order);
    const delivery = isDelivery(order);
    const number = escapeHTML(order.number);
    const canRefund = order.paymentMethod === "cashless" && order.paid && status === "Cancelled" && order.paymentStatus === "Paid";
    const stamp = ms => new Date(ms).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

    $("#orderModalBody").innerHTML = `
      <p class="eyebrow">ORDER DETAILS</p>
      <h2 class="modal-title" id="orderModalTitle">#${number} <span class="sp-pill ${statusClass(status)}">${escapeHTML(status)}</span> ${payPill(order)}</h2>

      ${status === "Out for delivery" ? `<div class="sp-map-box" id="liveMap"></div>` : ""}

      <div class="detail-grid">
        ${orderFactsHTML(order, { forCafe: true })}
        ${delivery && order.pin ? `<div class="wide"><span>Map pin</span><a href="${escapeHTML(mapLinkFor(order))}" target="_blank" rel="noopener">Open the exact spot in Google Maps</a></div>` : ""}
      </div>

      <div class="item-lines">${orderMoneyHTML(order)}</div>

      ${order.proof ? `
        <figure class="sp-proof">
          <p class="sp-section-title">Proof of delivery · ${escapeHTML(order.proof.ref)}</p>
          <img src="${escapeHTML(proofUrl(order.number))}" alt="Photo the courier took at the handover of order ${number}" loading="lazy">
          <figcaption>Photo saved ${escapeHTML(stamp(order.proof.at))}${order.courierName ? " by " + escapeHTML(order.courierName) : ""}.</figcaption>
        </figure>` : (delivery && status === "Out for delivery" ? `<p class="sp-hint">The courier has not uploaded the proof photo yet. The order can only be completed after that.</p>` : "")}

      <div class="modal-actions">
        ${status === "Pending" ? `<button class="primary-btn" data-confirm="${number}">Confirm order</button>` : ""}
        ${delivery && status === "Processing" ? `<button class="primary-btn" data-assign="${number}">${order.courier ? "Change courier" : "Assign courier"}</button>` : ""}
        ${!["Delivered", "Completed", "Cancelled"].includes(status) ? `<button class="delete-btn" data-cancel="${number}">Cancel order…</button>` : ""}
        ${canRefund ? `<button class="primary-btn" data-refund="${number}">Mark as refunded</button>` : ""}
        <button type="button" class="text-btn" data-print-order>🖨 Print slip</button>
      </div>

      ${(order.history || []).length ? `
        <p class="sp-section-title">History</p>
        <ul class="sp-timeline">
          ${order.history.map(item => `<li><b>${escapeHTML(item.status)}</b> <small>${escapeHTML(stamp(item.at))} · ${escapeHTML(item.by)}${item.note ? " · " + escapeHTML(item.note) : ""}</small></li>`).join("")}
        </ul>` : ""}
      `;

    if (status === "Out for delivery" && window.JuviruTracker) {
      mapHandle = JuviruTracker.mount($("#liveMap"), { number: order.number, address: order.address || "" });
    }
  }

  // =====================================
  // COURIERS
  // =====================================

  function courierCard(c) {
    const duty = !c.timedIn ? "Off duty" : c.queue ? (c.queue === 1 ? "Next in line" : `#${c.queue} in line`) : c.activeOrders ? "On a delivery" : "On duty (switched off)";
    const dutyClass = !c.timedIn ? "" : c.queue ? "on" : "busy";
    return `
      <article class="sp-card">
        <div class="sp-rider-head">
          <span class="sp-photo">${c.hasPhoto ? `<img src="${escapeHTML(courierPhotoUrl(c.id))}" alt="" loading="lazy" onerror="this.remove()">` : escapeHTML((c.name || "?").charAt(0).toUpperCase())}</span>
          <div style="min-width:0">
            <h3 style="margin:0;font-size:1.02rem">${c.queue ? `<span class="sp-rank" title="Place in line">${c.queue}</span> ` : ""}${escapeHTML(c.name)}</h3>
            <small style="color:var(--muted)">@${escapeHTML(c.username)}</small>
          </div>
        </div>
        <span class="sp-duty ${dutyClass}"><i></i>${escapeHTML(duty)}${c.timedIn && c.timeIn ? ` · in since ${escapeHTML(dayLabel(c.timeIn))}` : ""}</span>
        <div class="sp-meta">
          <div class="sp-row"><span>Active</span><span>${c.activeOrders} of ${MAX_ACTIVE} deliveries</span></div>
          <div class="sp-row"><span>Today</span><span>${c.deliveredToday} delivered · ${c.delivered} in total</span></div>
          <div class="sp-row"><span>Phone</span><span>${c.phone ? escapeHTML(c.phone) : "—"}</span></div>
          <div class="sp-row"><span>Vehicle</span><span>${c.vehicle ? escapeHTML([c.vehicle, c.vehicleModel].filter(Boolean).join(" · ")) : "—"}</span></div>
        </div>
        ${c.profileComplete ? "" : `<p class="sp-hint">Profile is not complete yet. The courier can fill it in under Settings.</p>`}
        <div class="sp-actions">
          <button class="sp-btn primary" data-courier-profile="${c.id}">Profile</button>
          <button class="sp-btn" data-courier-password="${c.id}" data-name="${escapeHTML(c.name)}">Reset password</button>
          <button class="sp-btn danger" data-courier-remove="${c.id}" data-name="${escapeHTML(c.name)}" data-busy="${c.activeOrders}">Remove</button>
        </div>
      </article>`;
  }

  function renderCouriers() {
    const all = getCouriers();
    const query = courierQuery.trim().toLowerCase();
    const list = all.filter(c => (!query || (c.name + " " + c.username).toLowerCase().includes(query))
      && (courierShow === "all" || (courierShow === "on" ? c.timedIn : c.eligible)));
    $("#courierGrid").innerHTML = list.length
      ? list.map(courierCard).join("")
      : `<p class="sp-empty">${all.length ? "No courier matches that." : "No couriers yet. Use “Add courier” to create the first account."}</p>`;

    const on = all.filter(c => c.timedIn).length;
    $("#courierStats").innerHTML = [
      ["all", "Couriers", all.length], ["on", "On duty now", on], ["free", "Free to assign", all.filter(c => c.eligible).length],
      ["deliveries", "Active deliveries", all.reduce((sum, c) => sum + c.activeOrders, 0)]
    ].map(([key, label, n]) => `<button type="button" class="sp-stat ${courierShow === key ? "active" : ""}" data-courier-show="${key}"><b>${n}</b><span>${escapeHTML(label)}</span></button>`).join("");
  }

  // the number cards are buttons: they show what they count
  $("#courierStats").addEventListener("click", event => {
    const card = event.target.closest("[data-courier-show]");
    if (!card) return;
    if (card.dataset.courierShow === "deliveries") {
      orderFilter = "open"; orderType = "Delivery"; orderWhen = "all"; $("#orderType").value = "Delivery";
      renderOrders();
      showSection("orders");
      return;
    }
    courierShow = card.dataset.courierShow;
    renderCouriers();
  });

  $("#courierSearch").addEventListener("input", event => { courierQuery = event.target.value; renderCouriers(); });

  $("#addCourierBtn").addEventListener("click", () => {
    showSection("couriers");
    openForm(`
      <p class="eyebrow">NEW ACCOUNT</p>
      <h2 class="modal-title" id="editTitle">Add a courier</h2>
      <p class="modal-lede">The courier signs in with the username below and then completes their own profile.</p>
      <form class="dialog-form" novalidate autocomplete="off">
        <label for="cName">Full name</label>
        <input id="cName" type="text" maxlength="60" autocomplete="off" autofocus>
        <label for="cUser">Username (3–20 letters, numbers, . _ -)</label>
        <input id="cUser" type="text" maxlength="20" autocapitalize="none" autocomplete="off">
        <label for="cPass">Password (at least ${MIN_PASSWORD} characters)</label>
        <input id="cPass" type="password" minlength="${MIN_PASSWORD}" autocomplete="new-password">
        <p class="form-error" role="alert"></p>
        <div class="modal-actions">
          <button type="submit" class="primary-btn">Create courier</button>
          <button type="button" class="text-btn" data-dialog-close>Cancel</button>
        </div>
      </form>`,
      async form => {
        const name = $("#cName", form).value.trim();
        const username = $("#cUser", form).value.trim().toLowerCase();
        const password = $("#cPass", form).value;
        if (name.length < 2) throw new Error("Please type the courier's full name.");
        if (!USERNAME_RULE.test(username)) throw new Error("Username: 3–20 characters, only letters, numbers, dot, dash or underscore.");
        if (password.length < MIN_PASSWORD) throw new Error(`Password needs at least ${MIN_PASSWORD} characters.`);
        await createCourier({ name, username, password });
        renderCouriers();
        toast(`Courier ${name} was added.`);
      });
  });

  document.addEventListener("click", async event => {
    const profile = event.target.closest("[data-courier-profile]");
    const reset = event.target.closest("[data-courier-password]");
    const remove = event.target.closest("[data-courier-remove]");

    if (profile) {
      const id = profile.dataset.courierProfile;
      await busy(profile, async () => {
        try { openCourierProfile((await api("GET", "courier/profile", null, { id })).profile); }
        catch (error) { toast(error.message, "warn"); }
      });
    } else if (reset) {
      const id = reset.dataset.courierPassword, name = reset.dataset.name;
      openForm(`
        <p class="eyebrow">COURIER ACCOUNT</p>
        <h2 class="modal-title" id="editTitle">New password for ${escapeHTML(name)}</h2>
        <p class="modal-lede">Give the courier this password in person. They can sign in with it right away.</p>
        <form class="dialog-form" novalidate autocomplete="off">
          <label for="rPass">New password (at least ${MIN_PASSWORD} characters)</label>
          <input id="rPass" type="password" minlength="${MIN_PASSWORD}" autocomplete="new-password" autofocus>
          <p class="form-error" role="alert"></p>
          <div class="modal-actions">
            <button type="submit" class="primary-btn">Save password</button>
            <button type="button" class="text-btn" data-dialog-close>Cancel</button>
          </div>
        </form>`,
        async form => {
          const password = $("#rPass", form).value;
          if (password.length < MIN_PASSWORD) throw new Error(`Password needs at least ${MIN_PASSWORD} characters.`);
          await resetCourierPassword(id, password);
          toast(`Password changed for ${name}.`);
        });
    } else if (remove) {
      const id = remove.dataset.courierRemove, name = remove.dataset.name;
      if (Number(remove.dataset.busy) > 0) { toast(`${name} still has ${remove.dataset.busy} unfinished deliveries. Reassign or finish them first.`, "warn"); return; }
      if (!await confirmDialog({ title: "Remove courier", message: `Remove ${name}? Their account is switched off and cannot sign in. Old deliveries keep their history.`, confirmText: "Yes, remove", danger: true })) return;
      await busy(remove, async () => {
        try { await removeCourier(id); renderCouriers(); toast(`${name} was removed.`); }
        catch (error) { await resync(error); }
      });
    }
  });

  function openCourierProfile(p) {
    const row = (label, value) => `<div><span>${escapeHTML(label)}</span>${value ? escapeHTML(value) : "—"}</div>`;
    $("#editModalBody").innerHTML = `
      <p class="eyebrow">COURIER PROFILE</p>
      <div class="sp-rider-head" style="margin:6px 0 14px">
        <span class="sp-photo" style="width:64px;height:64px">${p.hasPhoto ? `<img src="${escapeHTML(courierPhotoUrl(p.id, p.updatedAt || ""))}" alt="Photo of ${escapeHTML(p.fullName)}" onerror="this.remove()">` : escapeHTML((p.fullName || "?").charAt(0).toUpperCase())}</span>
        <div><h2 class="modal-title" id="editTitle" style="margin:0">${escapeHTML(p.fullName)}</h2><small>@${escapeHTML(p.username)}</small></div>
      </div>
      <div class="detail-grid">
        ${row("Contact number", p.phone)}${row("Email", p.email)}
        ${row("Employee ID", p.employeeId)}${row("Vehicle", [p.vehicleType, p.vehicleModel].filter(Boolean).join(" · "))}
        ${row("Plate number", p.plateNo)}${row("License number", p.licenseNo)}
        ${p.emergencyName ? row("Emergency contact", p.emergencyName + (p.emergencyRelation ? " (" + p.emergencyRelation + ")" : "") + (p.emergencyPhone ? " · " + p.emergencyPhone : "")) : ""}
      </div>
      ${p.complete ? "" : `<p class="sp-hint">Still missing: ${escapeHTML(p.missing.join(", "))}.</p>`}
      <div class="modal-actions"><button type="button" class="text-btn" data-dialog-close>Close</button></div>`;
    showDialog($("#editModal"));
  }

  // =====================================
  // NOTIFICATIONS (the shared bell, right of the profile button)
  // =====================================

  const bell = mountNotificationBell($("#profileMenuBtn"), {
    empty: "New orders and deliveries show up here.",
    onPick: n => { if (n.order && orderOf(n.order)) { showSection("orders"); openOrderModal(n.order); } },
    onFresh: fresh => toast(fresh.length === 1 ? fresh[0].message : `${fresh.length} new notifications. ${fresh[0].message}`)
  });

  // =====================================
  // THE CIRCLE AT THE TOP RIGHT: Profile (look at your details, in a panel on the right) / Settings (change them) / Log out
  // =====================================

  const roleText = () => me.role === "admin" ? "Administrator" : "Staff";
  const loginText = () => me.email || me.username || "";

  function paintChip() {
    $("#profileName").textContent = me.name || "Staff";
    $("#profileAvatar").textContent = (me.name || "S").charAt(0).toUpperCase();
    $("#profileRole").textContent = roleText();
  }

  function showSettings() {
    $("#pfAvatar").textContent = (me.name || "S").charAt(0).toUpperCase();
    $("#pfName").textContent = me.name || "Staff";
    $("#pfRole").textContent = roleText();
    $("#pfFullName").value = me.name || "";
    $("#pfLogin").value = loginText();
    if (me.role === "admin") $("#pfLoginHint").textContent = "🔒 This is the café's owner account. Its name and sign-in are locked, so the shop's records always point to the same administrator.";
    $("#pwPanel").open = false;             // Change password starts closed and empty every time
    $("#passwordForm").reset();
    $("#pwError").textContent = "";
    showSection("profile");
  }

  $("#pfDone").addEventListener("click", () => showSection("orders"));
  wirePasswordForm($("#passwordForm"), () => toast("Password changed. Other devices were signed out."));

  function showProfilePanel() {
    openProfilePanel({
      name: me.name || "Staff",
      role: roleText(),
      rows: [["Full name", me.name], ["Role", me.role === "admin" ? "Administrator (full access)" : "Staff (orders and couriers)"], ["Sign in with", loginText()]],
      onEdit: showSettings,
      editLabel: "Open Settings"
    });
  }

  mountAccountMenu($("#profileMenuBtn"), () => ({
    head: [me.name || "Staff", loginText() || roleText()],
    items: [
      { label: "Profile", icon: "user", onSelect: showProfilePanel },
      { label: "Settings", icon: "gear", onSelect: showSettings },
      { divider: true },
      { label: "Log out", icon: "out", danger: true, onSelect: () => confirmSignOutAndGoHome() }
    ]
  }));

  paintChip();

  // =====================================
  // START
  // =====================================

  function renderAll() {
    renderOrders();
    renderCouriers();
    $("#lastUpdated").textContent = "Updated " + new Date().toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  }

  renderAll();
  const hash = (location.hash || "").slice(1);
  if (hash === "profile") showSettings();
  else if (TITLES[hash]) showSection(hash);

  // New data from the server (an order came in, a courier timed in) -> redraw, and look for new notifications.
  startPolling({
    onChange: changed => {
      if (changed.orders || changed.couriers) { renderAll(); }
      if (changed.orders) bell.refresh();
    },
    onConnection: connectionBanner
  });
  // The "x minutes ago" texts need a redraw now and then
  setInterval(() => { if (!document.hidden && !$(".admin-modal.open")) renderOrders(); }, 60000);
})();
