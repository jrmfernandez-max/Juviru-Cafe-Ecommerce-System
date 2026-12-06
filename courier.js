// =====================================
// JUVIRU CAFÉ - COURIER PAGE
// (needs shared.js loaded first. Sign-in happens on login.html)
// Every action is checked and saved by the server (api/). The page has two tabs (My Deliveries · History),
// the Notifications bell beside the profile circle, and Settings (opened from the circle).
//
// How a delivery goes for the courier:
//   1. Time in (top of the page). That puts you in the line: earliest time-in goes first.
//   2. When it is your turn an order is given to you by itself (or the staff picks you). It appears under My Deliveries.
//   3. "Mark as picked up" when you receive it at the counter.
//   4. "Start delivery" -> Out for delivery. The phone now shares its real GPS position (the customer and
//      the café see it on a live map). Nothing is invented: no GPS = the map says so.
//   5. At the door: take or choose a proof photo and upload it. "Order complete" stays locked until
//      the photo is saved (the server refuses Delivered without it, too).
//   6. The order moves to History, the staff and admin are told, and you go to the back of the line.
// =====================================

// Only a signed-in courier may be here. Everyone else is sent where they belong.
function guardCourier() {
  const session = getSession();
  if (session && session.role === "courier") return session;
  location.replace(session ? homeFor(session.role) : PAGES.login);
  return null;
}

function initCourier() {
  const me = guardCourier();
  if (!me) return;

  document.body.classList.add("authed");

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  let tab = "mine";
  let hist = { when: "all", days: [], orders: [], total: 0 };   // finished deliveries (loaded from the server: "When" + "load more")
  let profile = null;
  let vehicles = ["Motorcycle", "Bicycle", "E-bike", "Scooter", "Car", "On foot"];
  let duty = { timedIn: false, timeIn: null, queue: null };
  const staged = new Map();                         // order number -> { file, url, error }: a proof photo chosen but not uploaded yet
  const uploading = new Set();                      // order numbers whose proof photo is being uploaded
  let toastTimer;
  let working = false;                              // ignore taps while a request runs (stops double taps)

  // ---------- small helpers ----------

  function toast(message, kind = "success") {
    const box = $("#toast");
    box.textContent = message;
    box.classList.toggle("success", kind === "success");
    box.classList.toggle("warn", kind === "warn");
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), kind === "warn" ? 5000 : 3400);
  }

  async function busyButton(button, work) {
    if (button && button.classList.contains("is-busy")) return;
    if (button) { button.classList.add("is-busy"); button.disabled = true; }
    try { return await work(); }
    finally { if (button && document.contains(button)) { button.classList.remove("is-busy"); button.disabled = false; } }
  }

  const clock = ms => ms ? new Date(ms).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" }) : "";
  const isCash = order => order.paymentMethod === "cash";
  const byOldest = (a, b) => (a.createdAt || 0) - (b.createdAt || 0);

  // The orders this courier is working on: Processing (waiting to start) and Out for delivery. The server sends only THEIR orders.
  function mineList() {
    return getOrders()
      .filter(order => isDelivery(order) && order.courier === me.username && ["Processing", "Out for delivery"].includes(getStatus(order)))
      .sort((a, b) => ((getStatus(b) === "Out for delivery") - (getStatus(a) === "Out for delivery")) || byOldest(a, b));
  }

  // Draws a list of cards WITHOUT throwing away the ones that did not change.
  // (Replacing every card on each refresh would wipe a photo the courier is just choosing.)
  function paint(items) {
    const box = $("#list");
    const have = new Map([...box.children].map(el => [el.dataset.key, el]));
    items.forEach((item, index) => {
      let el = have.get(item.key);
      if (el && el.__html === item.html) { have.delete(item.key); }
      else {
        const holder = document.createElement("div");
        holder.innerHTML = item.html.trim();
        const fresh = holder.firstElementChild;
        fresh.dataset.key = item.key;
        fresh.__html = item.html;
        if (el) { el.replaceWith(fresh); have.delete(item.key); }
        el = fresh;
      }
      if (box.children[index] !== el) box.insertBefore(el, box.children[index] || null);
    });
    have.forEach(el => el.remove());
  }

  // =====================================
  // DUTY (time in / time out)
  // =====================================

  function renderDuty() {
    const state = $("#dutyState");
    state.classList.toggle("on", duty.timedIn);
    const place = duty.queue ? (duty.queue === 1 ? "you are next in line" : `#${duty.queue} in line`) : mineList().length ? "on a delivery" : "";
    $("span", state).textContent = duty.timedIn
      ? `On duty${duty.timeIn ? " · timed in at " + clock(duty.timeIn) : ""}${place ? " · " + place : ""}`
      : "Off duty · time in to receive deliveries";
    const button = $("#dutyBtn");
    button.textContent = duty.timedIn ? "Time out" : "Time in";
    button.classList.toggle("is-out", duty.timedIn);
    button.disabled = false;
  }

  $("#dutyBtn").addEventListener("click", async event => {
    const button = event.currentTarget;
    if (duty.timedIn) {
      const busyCount = mineList().length;
      if (busyCount) { toast(`You still have ${busyCount} ${busyCount === 1 ? "delivery" : "deliveries"} on your list. Finish them before you time out.`, "warn"); return; }
      if (!await confirmDialog({ title: "Time out", message: "Time out for today? The café will not give you new deliveries until you time in again.", confirmText: "Time out" })) return;
    }
    await busyButton(button, async () => {
      try {
        const reply = duty.timedIn ? await courierTimeOut() : await courierTimeIn();
        duty = { timedIn: reply.timedIn, timeIn: reply.timeIn, queue: reply.queue };
        await loadOrders();                      // timing in may have brought a waiting order straight away
        renderAll();
        renderDuty();
        toast(duty.timedIn ? "You are on duty. The café can now give you deliveries." : "You timed out. Good work today!");
      } catch (error) {
        toast(error.message, "warn");
        if (error.status === 401) location.replace(PAGES.login + "?expired=1");
      }
    });
    button.disabled = false;
  });

  // =====================================
  // LIVE LOCATION (real GPS, shared only while an order is Out for delivery)
  // =====================================

  const gps = { watchId: null, status: "idle", last: null, accuracy: null, lastSent: 0, sendFailed: false };

  function outNumbers() { return mineList().filter(order => getStatus(order) === "Out for delivery").map(order => order.number); }

  function gpsMessage() {
    switch (gps.status) {
      case "insecure": return { cls: "is-bad", text: "Live location needs a secure page. Open this site with https:// (or on the computer that runs it, as localhost). The café can still see your order, but not the map." };
      case "unsupported": return { cls: "is-bad", text: "This browser cannot share a location. Try Chrome or Safari on your phone." };
      case "denied": return { cls: "is-bad", text: "Location is blocked. Allow “Location” for this site in your browser settings so the customer and the café can follow your delivery, then tap Try again.", retry: true };
      case "unavailable": return { cls: "is-bad", text: "Your phone cannot find its position (no GPS signal). Move to an open area. We keep trying.", retry: true };
      case "timeout": return { cls: "is-wait", text: "Still looking for your position… Turn on the phone's Location (GPS) and wait a moment." };
      case "ok":
        if (gps.sendFailed) return { cls: "is-wait", text: "Got your position but could not send it (no connection). We keep trying." };
        return { cls: "", text: `Sharing your live location with the café and the customer${gps.accuracy ? ` · accurate to about ${gps.accuracy} m` : ""}.` };
      default: return { cls: "is-wait", text: "Asking for your location… If your browser asks, choose “Allow”." };
    }
  }

  function updateGpsPanels() {
    const info = gpsMessage();
    $$("[data-gps]").forEach(panel => {
      panel.className = "cp-gps " + info.cls;
      panel.innerHTML = `<i aria-hidden="true"></i><div>${escapeHTML(info.text)}${info.retry ? `<br><button type="button" data-gps-retry>Try again</button>` : ""}</div>`;
    });
  }

  async function sendPosition(force = false) {
    if (!gps.last) return;
    const now = Date.now();
    if (!force && now - gps.lastSent < 4500) return;
    gps.lastSent = now;
    let failed = false;
    for (const number of outNumbers()) {
      try { await api("POST", "track/update", { number, lat: gps.last.lat, lng: gps.last.lng, accuracy: gps.accuracy || 0 }); }
      catch (error) {
        if (error.status === 409 || error.status === 403) { loadOrders().then(renderAll).catch(() => {}); }   // that order is no longer on the road
        else failed = true;
      }
    }
    if (failed !== gps.sendFailed) { gps.sendFailed = failed; updateGpsPanels(); }
  }

  function onPosition(position) {
    gps.status = "ok";
    gps.last = { lat: position.coords.latitude, lng: position.coords.longitude };
    gps.accuracy = Math.round(position.coords.accuracy || 0);
    updateGpsPanels();
    sendPosition();
  }

  function onPositionError(error) {
    gps.status = error.code === 1 ? "denied" : error.code === 2 ? "unavailable" : "timeout";
    if (error.code === 1) stopWatch(false);
    updateGpsPanels();
  }

  function startWatch() {
    if (gps.watchId !== null) return;
    if (!("geolocation" in navigator)) { gps.status = "unsupported"; return; }
    if (!window.isSecureContext) { gps.status = "insecure"; return; }
    gps.status = "wait";
    gps.watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, { enableHighAccuracy: true, maximumAge: 3000, timeout: 25000 });
  }

  function stopWatch(reset = true) {
    if (gps.watchId !== null) { try { navigator.geolocation.clearWatch(gps.watchId); } catch { /* ignore */ } gps.watchId = null; }
    if (reset) { gps.status = "idle"; gps.last = null; gps.sendFailed = false; }
  }

  // Called after every redraw: share the position while an order is on the road, stop when none is.
  function syncGps() {
    if (outNumbers().length) { if (gps.watchId === null && !["denied", "insecure", "unsupported"].includes(gps.status)) startWatch(); }
    else stopWatch();
    updateGpsPanels();
  }
  // standing still sends no new GPS event: repeat the last known position so the map does not look frozen
  setInterval(() => { if (gps.last && outNumbers().length && Date.now() - gps.lastSent > 9000) sendPosition(true); }, 4000);

  document.addEventListener("click", event => {
    if (!event.target.closest("[data-gps-retry]")) return;
    stopWatch();
    startWatch();
    updateGpsPanels();
  });

  // =====================================
  // MY DELIVERIES
  // =====================================

  const ACCEPT = "image/jpeg,image/png,image/webp";

  // Two ways to add a photo: the camera (on a phone it opens the camera straight away) or the gallery / a file.
  function photoButtons(number, camera, gallery, disabled = false) {
    return `<div class="cp-row2">
        <label class="cp-file">${camera}<input type="file" accept="${ACCEPT}" capture="environment" data-proof-file="${number}" ${disabled ? "disabled" : ""}></label>
        <label class="cp-file alt">${gallery}<input type="file" accept="${ACCEPT}" data-proof-file="${number}" ${disabled ? "disabled" : ""}></label>
      </div>`;
  }

  function proofBlock(order) {
    const number = escapeHTML(order.number);
    const stage = staged.get(order.number);
    const sending = uploading.has(order.number);
    if (stage && stage.url) {
      return `<div class="cp-proof">
          <h4>Check the photo</h4>
          <img src="${escapeHTML(stage.url)}" alt="Preview of your proof photo">
          ${stage.error ? `<p class="cp-error" role="alert">${escapeHTML(stage.error)}</p>` : `<p>Is the order (or the person receiving it) clearly in the picture?</p>`}
          <button type="button" class="cp-btn go" data-proof-upload="${number}" ${sending ? "disabled" : ""}>${sending ? "Uploading…" : "Upload this photo"}</button>
          ${photoButtons(number, "📷 Retake", "🖼 Choose another", sending)}
        </div>`;
    }
    if (order.proof) {
      return `<div class="cp-proof is-done">
          <h4>✓ Proof photo saved</h4>
          <img src="${escapeHTML(proofUrl(order.number) + "&t=" + order.proof.at)}" alt="Your saved proof of delivery for order ${number}" loading="lazy">
          <p>${escapeHTML(order.proof.ref)} · saved ${escapeHTML(clockTime(order.proof.at))}</p>
          ${photoButtons(number, "📷 Retake", "🖼 Replace")}
        </div>`;
    }
    return `<div class="cp-proof">
        <h4>Proof of delivery (required)</h4>
        <p>Take a clear photo at the handover. You cannot complete the order without it.</p>
        ${stage && stage.error ? `<p class="cp-error" role="alert">${escapeHTML(stage.error)}</p>` : ""}
        ${photoButtons(number, "📷 Take photo", "🖼 Choose from gallery")}
      </div>`;
  }

  function deliveryCard(order) {
    const number = escapeHTML(order.number);
    const status = getStatus(order);
    const out = status === "Out for delivery";
    const items = (order.items || []).map(item => `${escapeHTML(item.quantity)} × ${escapeHTML(item.name)}`).join(" · ");
    const time = whenInfo(order);
    const chips = [
      time.label ? `<span class="cp-chip ${time.kind}">🕒 ${escapeHTML(time.label)}</span>` : "",
      order.phone ? `<a class="cp-chip" href="tel:${escapeHTML(order.phone)}">📞 Call ${escapeHTML(order.phone)}</a>` : "",
      order.address ? `<a class="cp-chip" href="${escapeHTML(mapLinkFor(order))}" target="_blank" rel="noopener">📍 ${order.pin ? "Navigate to pin" : "Open map"}</a>` : ""
    ].join("");
    const payLine = isCash(order)
      ? `<div class="cp-pay cash"><span>Collect cash</span><b>${money(order.total)}</b></div>`
      : `<div class="cp-pay"><span>${escapeHTML(order.payment || "Paid online")}</span><b>${money(order.total)}</b></div>`;

    const pickedUp = !!order.pickedUpAt;
    let action;
    if (!out && !pickedUp) {
      action = `<button type="button" class="cp-btn go" data-pickup="${number}">Mark as picked up</button>
        <p class="cp-when">Tap this when you receive the order at the counter.</p>`;
    } else if (!out) {
      action = `<button type="button" class="cp-btn go" data-start="${number}">Start delivery</button>
        <p class="cp-when">Tap this when you leave the café. Your location is then shared with the customer and the café.</p>`;
    } else {
      action = `<button type="button" class="cp-btn finish" data-deliver="${number}" ${order.proof ? "" : "disabled"}>Order complete</button>
        ${order.proof ? "" : `<p class="cp-locked">🔒 Upload the proof photo first to unlock “Order complete”.</p>`}`;
    }

    return `
      <article class="cp-card ${out ? "is-out" : ""}">
        <header class="cp-card-head">
          <strong>#${number}</strong>
          <span class="cp-pill ${slug(status)}">${out ? "Ongoing delivery" : pickedUp ? "Picked up" : "Waiting for pick-up"}</span>
        </header>
        <p class="cp-customer">${escapeHTML(order.customer || "Customer")}</p>
        <p class="cp-address">${escapeHTML(order.address || "No address given")}</p>
        <div class="cp-chips">${chips}</div>
        <p class="cp-items">${items}</p>
        ${order.notes ? `<p class="cp-note"><b>Note</b> ${escapeHTML(order.notes)}</p>` : ""}
        ${payLine}
        ${out ? `<div data-gps class="cp-gps is-wait"></div>${proofBlock(order)}` : ""}
        ${action}
        <p class="cp-when">Placed ${escapeHTML(clockTime(order.createdAt) || order.date || "")}</p>
      </article>`;
  }

  // ---------- actions ----------

  async function refresh() {
    await loadOrders();
    await loadProfile();
    renderAll();
  }

  async function runAction(button, work, doneMessage) {
    if (working) return;
    working = true;
    await busyButton(button, async () => {
      try {
        await work();
        await refresh();
        if (doneMessage) toast(doneMessage);
      } catch (error) {
        toast(error.message, "warn");
        if (error.status === 401) { location.replace(PAGES.login + "?expired=1"); return; }
        try { await refresh(); } catch { /* the next automatic refresh retries */ }
      }
    });
    working = false;
  }

  function markPickedUp(number, button) {
    runAction(button, () => pickUpOrder(number), `Order #${number} picked up. Tap Start delivery when you leave.`);
  }

  function startDelivery(number, button) {
    runAction(button, () => setOrderStatus(number, "Out for delivery"), `Order #${number} is out for delivery. Drive safe!`);
  }

  async function finishDelivery(number, button) {
    const order = getOrders().find(entry => String(entry.number) === String(number));
    if (!order) return;
    if (!order.proof) { toast("Upload the proof-of-delivery photo first.", "warn"); return; }
    const cash = isCash(order) ? ` Make sure you collected ${money(order.total)} in cash.` : "";
    if (!await confirmDialog({ title: "Order complete?", message: `Order #${number} for ${order.customer || "the customer"} was handed over.${cash}`, confirmText: "Yes, complete" })) return;
    runAction(button, () => setOrderStatus(number, "Delivered"), `Order #${number} complete. Nice work! You are back in line.`);
  }

  // ---------- proof photo ----------

  const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

  async function stageProof(number, file) {
    const old = staged.get(number);
    if (old && old.url) URL.revokeObjectURL(old.url);
    if (!file) { staged.delete(number); renderAll(); return; }

    let error = "";
    if (!PHOTO_TYPES.includes(file.type)) error = "Please choose a JPG, PNG or WebP photo.";
    else if (file.size > 20 * 1024 * 1024) error = "That photo is too big (more than 20 MB). Please take it again.";
    else if ("createImageBitmap" in window) {
      try {
        const bitmap = await createImageBitmap(file);
        if (bitmap.width < 100 || bitmap.height < 100) error = "That photo is too small to be useful. Please take it again.";
        if (bitmap.close) bitmap.close();
      } catch { error = "That file could not be read as a picture. Please choose another photo."; }
    }
    if (error) { staged.set(number, { file: null, url: "", error }); toast(error, "warn"); renderAll(); return; }
    staged.set(number, { file, url: URL.createObjectURL(file), error: "" });
    renderAll();
  }

  async function sendProof(number) {
    const stage = staged.get(number);
    if (!stage || !stage.file || uploading.has(number)) return;
    uploading.add(number);
    stage.error = "";
    renderAll();
    try {
      const small = await shrinkPhoto(stage.file);
      await uploadProof(number, small);
      URL.revokeObjectURL(stage.url);
      staged.delete(number);
      toast("Proof photo saved. You can now tap Order complete.");
    } catch (error) {
      stage.error = error.message || "The upload did not work. Please try again.";
      toast(stage.error, "warn");
      if (error.status === 401) { location.replace(PAGES.login + "?expired=1"); return; }
    } finally {
      uploading.delete(number);
      renderAll();
    }
  }

  document.addEventListener("change", event => {
    const input = event.target.closest && event.target.closest("[data-proof-file]");
    if (input) { const file = input.files && input.files[0]; stageProof(input.dataset.proofFile, file || null); input.value = ""; }
  });

  // ---------- one click handler for the cards ----------

  $("#list").addEventListener("click", event => {
    const el = event.target.closest("[data-pickup],[data-start],[data-deliver],[data-proof-upload],[data-more]");
    if (!el) return;
    if (el.dataset.pickup) markPickedUp(el.dataset.pickup, el);
    else if (el.dataset.start) startDelivery(el.dataset.start, el);
    else if (el.dataset.deliver) finishDelivery(el.dataset.deliver, el);
    else if (el.dataset.proofUpload) sendProof(el.dataset.proofUpload);
    else if (el.hasAttribute("data-more")) loadHistory(false).then(renderAll).catch(error => toast(error.message, "warn"));
  });

  // =====================================
  // HISTORY, NOTIFICATIONS (the shared bell beside the profile circle)
  // =====================================

  async function loadHistory(reset = true) {
    const when = hist.when;
    const data = await api("GET", "courier/history", null, { ...whenRange(when), offset: reset ? 0 : hist.orders.length });
    if (when !== hist.when) return;                       // another date was picked meanwhile
    hist.total = data.total;
    hist.days = data.days || [];
    fillWhenSelect($("#histWhen"), hist.days, { selected: hist.when });
    hist.orders = reset ? data.orders : hist.orders.concat(data.orders);
  }

  function historyCard(order) {
    return `<article class="cp-card">
        <header class="cp-card-head"><strong>#${escapeHTML(order.number)}</strong><span class="cp-pill delivered">Delivered</span></header>
        <p class="cp-customer">${escapeHTML(order.customer || "Customer")}</p>
        <p class="cp-address">${escapeHTML(order.address || "")}</p>
        <p class="cp-items">${(order.items || []).map(item => `${escapeHTML(item.quantity)} × ${escapeHTML(item.name)}`).join(" · ")}</p>
        <div class="cp-pay done"><span>${isCash(order) ? "✓ Cash collected" : "✓ Delivered"}</span><b>${money(order.total)}</b></div>
        <p class="cp-when">Delivered ${escapeHTML(clockTime(order.completedAt))}${order.proof ? ` · proof ${escapeHTML(order.proof.ref)} saved` : ""}</p>
        ${order.proof ? `<a class="cp-chip" href="${escapeHTML(proofUrl(order.number) + "&t=" + order.proof.at)}" target="_blank" rel="noopener">📷 View proof photo</a>` : ""}
      </article>`;
  }

  const bell = mountNotificationBell($("#meBtn"), {
    dark: true,
    empty: "New deliveries and cancellations show up here.",
    onPick: () => selectTab("mine")
  });

  // =====================================
  // PROFILE
  // =====================================

  async function loadProfile() {
    try {
      const data = await api("GET", "courier/profile");
      profile = data.profile;
      if (data.vehicles) vehicles = data.vehicles;
      if (data.duty) duty = { timedIn: data.duty.timedIn, timeIn: data.duty.timeIn, queue: data.duty.queue };
      $("#statTotal").textContent = data.stats.delivered;
      renderDuty();
      $("#meAlert").hidden = profile.complete;
      if (typeof paintMe === "function") paintMe();
    } catch { /* the next refresh retries */ }
  }

  const PLATE_NEEDED = ["Motorcycle", "Scooter", "Car"];

  function field(id, label, value, { type = "text", required = false, max = 80, hint = "", autocomplete = "off", readonly = false, placeholder = "", inputmode = "" } = {}) {
    const mode = inputmode || (type === "tel" ? "tel" : "");
    const control = `<input id="${id}" type="${type}" maxlength="${max}" value="${escapeHTML(value)}" autocomplete="${autocomplete}" ${readonly ? "readonly" : ""} placeholder="${escapeHTML(placeholder)}" ${mode ? `inputmode="${mode}"` : ""}>`;
    return `<div class="cp-field" data-field="${id}"><label for="${id}">${escapeHTML(label)}${required ? " <em>*</em>" : ""}</label>${control}<small class="hint">${escapeHTML(hint)}</small><small class="err" role="alert"></small></div>`;
  }

  function selectField(id, label, options, selected, { required = false, hint = "", empty = "Choose…" } = {}) {
    return `<div class="cp-field" data-field="${id}"><label for="${id}">${escapeHTML(label)}${required ? " <em>*</em>" : ""}</label>
      <select id="${id}"><option value="">${escapeHTML(empty)}</option>${options.map(o => `<option value="${escapeHTML(o)}" ${o === selected ? "selected" : ""}>${escapeHTML(o)}</option>`).join("")}</select><small class="hint">${escapeHTML(hint)}</small><small class="err" role="alert"></small></div>`;
  }

  function renderProfile() {
    const p = profile;
    if (!p) { $("#list").innerHTML = `<div class="cp-empty"><b>Loading your settings…</b></div>`; return; }
    const stamp = p.updatedAt || "";
    $("#list").innerHTML = `
      ${p.complete
        ? `<div class="cp-banner ok"><b>Your profile is complete.</b>Thank you. The café can reach you if needed.</div>`
        : `<div class="cp-banner"><b>Please complete your profile.</b>Still missing: ${escapeHTML(p.missing.join(", "))}.</div>`}
      <form class="cp-form" id="profileForm" novalidate>
        <div class="cp-form-head">
          <h2>My details</h2>
          <button class="cp-btn" type="submit">Save details</button>
        </div>
        <div class="cp-avatar-row">
          <span class="cp-avatar" id="avatarBox">${p.hasPhoto ? `<img src="${escapeHTML(courierPhotoUrl(p.id, stamp))}" alt="Your profile photo">` : escapeHTML((p.fullName || "?").charAt(0).toUpperCase())}</span>
          <div class="cp-field" style="flex:1"><label class="cp-file">📷 ${p.hasPhoto ? "Change photo" : "Add a photo"}<input type="file" id="avatarFile" accept="${ACCEPT}"></label><small class="err" id="avatarErr" role="alert"></small></div>
        </div>

        <h3>About you</h3>
        ${field("pfName", "Full name", p.fullName, { required: true, autocomplete: "name" })}
        <div class="cp-two">
          ${field("pfPhone", "Contact number", p.phone, { type: "tel", required: true, max: 20, autocomplete: "tel", placeholder: "0917 123 4567" })}
          ${field("pfEmail", "Email address", p.email, { type: "email", required: true, max: 100, autocomplete: "email", placeholder: "you@gmail.com" })}
        </div>

        <h3>Work details</h3>
        <div class="cp-two">
          ${field("pfEmp", "Employee ID", p.employeeId, { max: 30 })}
          ${selectField("pfVehicle", "Vehicle", vehicles, p.vehicleType, { required: true })}
        </div>
        ${field("pfModel", "Make and model", p.vehicleModel, { max: 40, placeholder: "e.g. Honda ADV 160", hint: "Helps the customer spot you." })}
        <div class="cp-two">
          ${field("pfPlate", "Plate number", p.plateNo, { max: 12, hint: "Needed for motorcycle, scooter or car" })}
          ${field("pfLicense", "Driver's license no.", p.licenseNo, { max: 30 })}
        </div>
        ${field("pfUser", "Username", p.username, { readonly: true, hint: "🔒 Your login ID. It stays the same so your deliveries and history stay linked to you." })}
      </form>

      <details class="cp-pw">
        <summary>Change password</summary>
        <form class="cp-form" id="passwordForm" novalidate autocomplete="off">
          <div class="cp-field"><label for="pwCurrent">Current password</label><input id="pwCurrent" type="password" autocomplete="current-password"></div>
          <div class="cp-field"><label for="pwNew">New password</label><input id="pwNew" type="password" autocomplete="new-password" placeholder="At least ${(Store.config && Store.config.minPassword) || 8} characters"></div>
          <div class="cp-field"><label for="pwNew2">Type it again</label><input id="pwNew2" type="password" autocomplete="new-password"></div>
          <button class="cp-btn" type="submit">Save new password</button>
        </form>
      </details>`;
  }

  function setFieldError(id, message) {
    const wrap = $(`[data-field="${id}"]`);
    if (!wrap) return;
    wrap.classList.toggle("has-error", !!message);
    $(".err", wrap).textContent = message || "";
  }

  // The same rules as the server (api/routes/ops.php), so nothing is accepted here and refused there.
  function checkProfile() {
    const v = id => ($("#" + id).value || "").trim();
    const errors = {};
    if (v("pfName").length < 2 || !/\p{L}/u.test(v("pfName"))) errors.pfName = "Please type your full name.";
    if (!validPhone(v("pfPhone"))) errors.pfPhone = "Use a valid number, like 0917 123 4567.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("pfEmail"))) errors.pfEmail = "Please type a valid email address.";
    if (!v("pfVehicle")) errors.pfVehicle = "Please choose your vehicle.";
    if (PLATE_NEEDED.includes(v("pfVehicle")) && !v("pfPlate")) errors.pfPlate = "Please enter your vehicle plate number.";
    if (v("pfPlate") && !/^[A-Za-z0-9 -]{3,12}$/.test(v("pfPlate"))) errors.pfPlate = "Plate: 3–12 letters, numbers, space or dash.";
    if (v("pfLicense") && !/^[A-Za-z0-9 -]{5,30}$/.test(v("pfLicense"))) errors.pfLicense = "License: 5–30 letters, numbers, space or dash.";
    if (v("pfEmp") && !/^[A-Za-z0-9 -]{2,30}$/.test(v("pfEmp"))) errors.pfEmp = "Employee ID: 2–30 letters, numbers, space or dash.";
    ["pfName", "pfPhone", "pfEmail", "pfVehicle", "pfPlate", "pfLicense", "pfEmp"].forEach(id => setFieldError(id, errors[id] || ""));
    return errors;
  }

  document.addEventListener("submit", async event => {
    if (event.target.id === "profileForm") {
      event.preventDefault();
      const errors = checkProfile();
      const first = Object.keys(errors)[0];
      if (first) { const el = $("#" + first); if (el) el.focus(); toast("Please fix the highlighted fields.", "warn"); return; }
      const v = id => ($("#" + id).value || "").trim();
      await busyButton($('#profileForm [type="submit"]'), async () => {
        try {
          const reply = await api("POST", "courier/profile", {
            fullName: v("pfName"), phone: v("pfPhone"), email: v("pfEmail"),
            employeeId: v("pfEmp"), vehicleType: v("pfVehicle"), vehicleModel: v("pfModel"), plateNo: v("pfPlate"), licenseNo: v("pfLicense")
          });
          profile = reply.profile;
          me.name = profile.fullName;
          $("#meAlert").hidden = profile.complete;
          $("#hello").textContent = `Hi, ${profile.fullName.split(" ")[0]}.`;
          paintMe();
          renderProfile();
          toast(profile.complete ? "Details saved. Your profile is complete." : "Details saved.");
        } catch (error) { toast(error.message, "warn"); }
      });
    } else if (event.target.id === "passwordForm") {
      event.preventDefault();
      const current = $("#pwCurrent").value, next = $("#pwNew").value;
      const min = (Store.config && Store.config.minPassword) || 8;
      try {
        if (!current) throw new Error("Type your current password.");
        if (next.length < min) throw new Error(`New password needs at least ${min} characters.`);
        if (next !== $("#pwNew2").value) throw new Error("The two new passwords are not the same.");
        if (next === current) throw new Error("Pick a password that is different from the old one.");
        await changeMyPassword(current, next);
        event.target.reset();
        toast("Password changed. Other devices were signed out.");
      } catch (error) { toast(error.message, "warn"); }
    }
  });

  // a field is checked when the courier leaves it
  document.addEventListener("focusout", event => { if (event.target.closest && event.target.closest("#profileForm") && event.target.id) checkProfile(); });
  document.addEventListener("change", event => {
    if (event.target.closest && event.target.closest("#profileForm") && event.target.id === "pfVehicle") checkProfile();
  });

  // profile photo: checked, shrunk, then saved straight away
  document.addEventListener("change", async event => {
    if (event.target.id !== "avatarFile") return;
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    const err = $("#avatarErr");
    err.textContent = "";
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) { err.textContent = "Please choose a JPG, PNG or WebP photo."; return; }
    if (file.size > 20 * 1024 * 1024) { err.textContent = "That photo is too big (more than 20 MB)."; return; }
    $("#avatarBox").innerHTML = `<img src="${URL.createObjectURL(file)}" alt="Your new profile photo">`;
    try {
      const small = await squarePhoto(file, 400);
      const body = new FormData();
      body.append("photo", small, small.name || "me.jpg");
      let response;
      try { response = await fetch(`${API_URL}?r=courier/photo`, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": Store.csrf }, body }); }
      catch { throw new Error("Cannot reach the server. Please check your connection and try again."); }
      const data = await response.json().catch(() => null);
      if (!data || !data.ok) throw new Error((data && data.error) || "The upload did not work. Please try again.");
      await loadProfile();
      renderProfile();
      toast("Photo saved.");
    } catch (error) {
      err.textContent = error.message;
      toast(error.message, "warn");
    }
  });

  // =====================================
  // TABS + DRAWING
  // =====================================

  const EMPTY = {
    mine: ["Nothing on your list", "When it is your turn in line, your delivery shows up here. Make sure you timed in above."],
    history: ["No finished deliveries yet", "Orders you deliver are listed here."]
  };

  function emptyBox([title, text]) { return `<div class="cp-empty"><b>${escapeHTML(title)}</b><p>${escapeHTML(text)}</p></div>`; }

  function renderAll() {
    const mine = mineList();
    $("#hello").textContent = `Hi, ${((profile && profile.fullName) || me.name || "there").split(" ")[0]}.`;
    $("#statActive").textContent = mine.length;
    $("#statToday").textContent = Store.orderMeta.deliveredToday ?? 0;
    $("#tabMine").textContent = mine.length;
    $("#tabMine").hidden = mine.length === 0;
    $("#histTools").hidden = tab !== "history";

    $$("#tabs button").forEach(button => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    });
    // Settings has no tab: while it is open, the duty card, the numbers and the tabs make room for it
    const inSettings = tab === "profile";
    ["#dutyCard", ".cp-stats", "#tabs"].forEach(selector => { $(selector).hidden = inSettings; });
    $("#settingsHead").hidden = !inSettings;
    $("#list").setAttribute("aria-labelledby", inSettings ? "settingsTitle" : `tabBtn-${tab}`);

    if (tab === "mine") {
      paint(mine.length ? mine.map(order => ({ key: "o:" + order.number, html: deliveryCard(order) })) : [{ key: "empty", html: emptyBox(EMPTY.mine) }]);
    } else if (tab === "history") {
      const items = hist.orders.map(order => ({ key: "h:" + order.number, html: historyCard(order) }));
      if (hist.orders.length < hist.total) items.push({ key: "more", html: `<button type="button" class="cp-btn ghost" data-more>Load more</button>` });
      paint(items.length ? items : [{ key: "empty", html: emptyBox(hist.when !== "all" ? ["Nothing on that date", "Choose another date under When."] : EMPTY.history) }]);
    }
    // the profile form is drawn once when the tab opens (so what the courier is typing is never wiped)
    syncGps();
  }

  async function selectTab(name, focus = false) {
    tab = name;
    $("#list").innerHTML = "";
    if (name === "profile") renderProfile();
    renderAll();
    try {
      if (name === "history") { await loadHistory(true); renderAll(); }
      // redraw with the fresh details, unless the courier is already typing or has opened Change password
      if (name === "profile") { await loadProfile(); const form = $("#profileForm"); if (tab === "profile" && !(form && form.contains(document.activeElement)) && !$(".cp-pw[open]")) renderProfile(); }
    } catch (error) { toast(error.message, "warn"); }
    if (focus) { const button = $(`#tabs [data-tab="${name}"]`); if (button) button.focus(); }
  }

  $("#tabs").addEventListener("click", event => {
    const button = event.target.closest("[data-tab]");
    if (button) selectTab(button.dataset.tab);
  });

  // Left / Right / Home / End move between the tabs (standard tab keyboard behaviour)
  $("#tabs").addEventListener("keydown", event => {
    const names = $$("#tabs [data-tab]").map(button => button.dataset.tab);
    const at = names.indexOf(tab);
    const target = event.key === "ArrowRight" ? names[(at + 1) % names.length]
      : event.key === "ArrowLeft" ? names[(at - 1 + names.length) % names.length]
      : event.key === "Home" ? names[0] : event.key === "End" ? names[names.length - 1] : null;
    if (target) { event.preventDefault(); selectTab(target, true); }
  });

  async function showHistory() {
    try { await loadHistory(true); renderAll(); } catch (error) { toast(error.message, "warn"); }
  }
  $("#histWhen").addEventListener("change", event => { hist.when = event.target.value; showHistory(); });

  // the three numbers are buttons: they open what they count
  $(".cp-stats").addEventListener("click", event => {
    const card = event.target.closest("[data-stat]");
    if (!card) return;
    if (card.dataset.stat !== "mine") {
      hist.when = card.dataset.stat === "today" ? "today" : "all";
      fillWhenSelect($("#histWhen"), hist.days, { selected: hist.when });
    }
    selectTab(card.dataset.stat === "mine" ? "mine" : "history");
    $("#tabs").scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });

  // The circle at the top right: Profile (look at my details, full screen) / Settings (change them) / Log out
  // ("Signing you out…" for 2.5 s, then the home page)
  const firstName = () => ((profile && profile.fullName) || me.name || "Courier");
  const photoOf = () => (profile && profile.hasPhoto ? { src: courierPhotoUrl(profile.id, profile.updatedAt || "") } : null);

  function paintMe() {
    const name = firstName();
    const box = $("#meAvatar");
    const photo = photoOf();
    if (photo) {
      box.innerHTML = `<img src="${escapeHTML(photo.src)}" alt="">`;
      const img = box.firstChild;
      img.addEventListener("error", () => { box.textContent = name.charAt(0).toUpperCase(); });
    } else box.textContent = name.charAt(0).toUpperCase();
    $("#meName").textContent = name.split(" ")[0];
  }
  paintMe();

  let tabBeforeSettings = "mine";
  const goSettings = () => { if (tab !== "profile") tabBeforeSettings = tab; selectTab("profile"); window.scrollTo({ top: 0 }); };
  $("#settingsBack").addEventListener("click", () => selectTab(tabBeforeSettings, true));

  async function showProfilePanel() {
    if (!profile) await loadProfile();
    const p = profile;
    if (!p) return;
    const vehicle = [p.vehicleType, p.vehicleModel].filter(Boolean).join(" · ");
    openProfilePanel({
      avatar: photoOf() || {},
      name: p.fullName,
      role: "Courier · @" + p.username,
      rows: [["Contact number", p.phone], ["Email address", p.email], ["Vehicle", vehicle], ["Plate number", p.plateNo],
             ["Driver's license no.", p.licenseNo], ["Employee ID", p.employeeId]],
      onEdit: goSettings
    });
  }

  mountAccountMenu($("#meBtn"), () => ({
    head: [firstName(), me.username ? "@" + me.username : "Courier", photoOf()],
    items: [
      { label: "Profile", icon: "user", onSelect: showProfilePanel },
      { label: "Settings", icon: "gear", onSelect: goSettings },
      { divider: true },
      {
        label: "Log out", icon: "out", danger: true,
        onSelect: () => confirmSignOutAndGoHome(() => {
          stopWatch();
          staged.forEach(stage => stage.url && URL.revokeObjectURL(stage.url));
          return signOut();
        })
      }
    ]
  }));

  // =====================================
  // LIVE UPDATES
  // =====================================

  let seenMine = new Set(mineList().map(order => order.number));

  // shared.js asks the server every few seconds "did anything change?" and calls this only when it did.
  function onServerChange(changed) {
    if (!changed.orders) { if (changed.couriers) loadProfile(); return; }      // someone timed in / out: my place may have moved
    const mine = mineList();
    const fresh = mine.filter(order => !seenMine.has(order.number));
    const gone = [...seenMine].filter(number => !mine.some(order => order.number === number));
    if (fresh.length && navigator.vibrate) navigator.vibrate(150);

    if (fresh.length) toast(`You have a new delivery: order #${fresh[0].number}.`);
    else if (gone.length && !working) {
      const order = getOrders().find(entry => entry.number === gone[0]);
      if (!order || getStatus(order) !== "Delivered") toast(order && getStatus(order) === "Cancelled" ? `Order #${gone[0]} was cancelled.` : `Order #${gone[0]} was taken off your list.`, "warn");
    }
    seenMine = new Set(mine.map(order => order.number));
    bell.refresh();
    if (tab === "history") loadHistory(true).then(renderAll).catch(() => {});
    renderAll();
    loadProfile();
  }

  startPolling({
    onChange: onServerChange,
    onConnection: connectionBanner,
    onSessionLost: () => location.replace(PAGES.login + "?expired=1")
  });

  // ---------- start ----------

  renderAll();
  loadProfile().then(renderAll);
}

initCourier();
