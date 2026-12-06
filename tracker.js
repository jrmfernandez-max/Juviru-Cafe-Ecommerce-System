// =====================================
// JUVIRU CAFÉ - LIVE DELIVERY MAP (customer + staff)
// Shows the café, the customer's spot, the route between them and the courier's REAL position.
// The position comes from the courier's phone (GPS) through the server (api/routes/ops.php: track/update -> track).
// Nothing here is simulated: if the courier's phone has not sent a position, the map says so instead of inventing one.
//
//   const map = JuviruTracker.mount(element, { number: "LV-000123", address: "..." });
//   map.destroy();      // stops the timers (call when the panel closes)
//
// Needs internet in the viewer's browser: Leaflet (map library) + OpenStreetMap (map pictures) + OSRM (road route, optional).
// If any of them is blocked, the panel still shows the status text and a Google Maps link. (needs shared.js loaded first)
// =====================================
(function () {
  const LEAFLET = {
    css: "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
    cssHash: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=",
    js: "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js",
    jsHash: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="
  };
  const POLL_MS = 5000;
  const STALE_MS = 60000;       // no new position for this long = say so

  let leafletPromise = null;
  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet"; link.href = LEAFLET.css; link.integrity = LEAFLET.cssHash; link.crossOrigin = "anonymous";
      document.head.appendChild(link);
      const script = document.createElement("script");
      script.src = LEAFLET.js; script.integrity = LEAFLET.jsHash; script.crossOrigin = "anonymous";
      script.onload = () => (window.L && window.L.map ? resolve(window.L) : reject(new Error("map")));
      script.onerror = () => { leafletPromise = null; reject(new Error("map")); };
      document.head.appendChild(script);
    });
    return leafletPromise;
  }

  const CSS = `
.jt-box{position:relative;border:1px solid #e6d6ba;border-radius:14px;overflow:hidden;background:#fffdf7}
.jt-status{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 12px;font:600 13px/1.35 'DM Sans','Segoe UI',Arial,sans-serif;color:#4b3832;background:#f6efe2;border-bottom:1px solid #e6d6ba}
.jt-status b{font-weight:800}
.jt-dot{width:9px;height:9px;border-radius:50%;background:#2f7d4f;box-shadow:0 0 0 0 rgba(47,125,79,.5);animation:jtPulse 1.8s infinite;flex:none}
.jt-dot.is-wait{background:#c28a2c;animation:none}
.jt-dot.is-off{background:#a64b2a;animation:none}
.jt-dot.is-done{background:#6f4e37;animation:none}
@keyframes jtPulse{70%{box-shadow:0 0 0 9px rgba(47,125,79,0)}100%{box-shadow:0 0 0 0 rgba(47,125,79,0)}}
.jt-map{position:relative;isolation:isolate;z-index:0;height:320px;background:#ece6da}
.jt-map[hidden]{display:none}
.jt-note{padding:10px 12px;font:500 12.5px/1.45 'DM Sans','Segoe UI',Arial,sans-serif;color:#6b5a4f}
.jt-note a{color:#6f4e37;font-weight:700}
.jt-legend{display:flex;gap:14px;flex-wrap:wrap;padding:8px 12px;border-top:1px solid #e6d6ba;font:600 11.5px/1 'DM Sans','Segoe UI',Arial,sans-serif;color:#6b5a4f}
.jt-legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}
.jt-recenter{position:absolute;right:10px;bottom:10px;z-index:500;border:0;border-radius:999px;padding:7px 12px;background:#4b3832;color:#fff;font:700 12px 'DM Sans','Segoe UI',Arial,sans-serif;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.25)}
.jt-ico{background:none;border:0}
.jt-pin{display:grid;place-items:center;width:34px;height:34px;border-radius:50% 50% 50% 4px;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.35);color:#fff}
.jt-pin span{transform:rotate(45deg);font:800 14px/1 'DM Sans',Arial,sans-serif}
.jt-pin.shop{background:#6f4e37}.jt-pin.home{background:#2563eb}
.jt-rider{width:40px;height:40px;border-radius:50%;background:#16a34a;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.4);display:grid;place-items:center;transition:transform 1.2s linear}
.leaflet-zoom-anim .jt-rider{transition:none}
.jt-rider svg{width:22px;height:22px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
@media (prefers-reduced-motion:reduce){.jt-dot{animation:none}.jt-rider{transition:none}}
@media (max-width:560px){.jt-map{height:280px}}
`;
  function injectCss() {
    if (document.getElementById("jtCss")) return;
    const style = document.createElement("style");
    style.id = "jtCss";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const RIDER_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17h4l3-7h3l2 7M13 10l-1.5-3H9"/></svg>';

  function km(a, b) {
    const R = 6371, rad = d => d * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function ago(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 10) return "just now";
    if (s < 90) return s + " seconds ago";
    const m = Math.round(s / 60);
    return m < 90 ? m + " minutes ago" : Math.round(m / 60) + " hours ago";
  }
  function googleLink(lat, lng) { return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`; }

  // The address -> a spot, when the customer typed the address and did not use "Use my current location". Free OpenStreetMap service.
  async function geocode(address) {
    if (!address) return null;
    const key = "jtGeo:" + address;
    try { const c = sessionStorage.getItem(key); if (c) return JSON.parse(c); } catch { /* private mode */ }
    try {
      const response = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ph&q=" + encodeURIComponent(address), { headers: { "Accept-Language": "en" } });
      const list = await response.json();
      if (!Array.isArray(list) || !list[0]) return null;
      const spot = { lat: Number(list[0].lat), lng: Number(list[0].lon), exact: false };
      try { sessionStorage.setItem(key, JSON.stringify(spot)); } catch { /* ignore */ }
      return spot;
    } catch { return null; }
  }

  // Road route store -> customer (OSRM, free). If it is unreachable the map draws a straight dashed line instead.
  async function roadRoute(a, b) {
    const key = `jtRoute:${a.lat},${a.lng};${b.lat},${b.lng}`;
    try { const c = sessionStorage.getItem(key); if (c) return JSON.parse(c); } catch { /* ignore */ }
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
      const data = await (await fetch(url)).json();
      const coords = data && data.routes && data.routes[0] && data.routes[0].geometry.coordinates;
      if (!coords || coords.length < 2) return null;
      const line = coords.map(([lng, lat]) => [lat, lng]);
      try { sessionStorage.setItem(key, JSON.stringify(line)); } catch { /* ignore */ }
      return line;
    } catch { return null; }
  }

  function mount(box, { number, address = "" } = {}) {
    injectCss();
    box.classList.add("jt-box");
    box.innerHTML =
      '<div class="jt-status" role="status" aria-live="polite"><span class="jt-dot is-wait"></span><span class="jt-text">Loading the live map…</span></div>' +
      '<div class="jt-map" hidden></div>' +
      '<div class="jt-note" hidden></div>' +
      '<div class="jt-legend"><span><i style="background:#6f4e37"></i>Café</span><span><i style="background:#2563eb"></i>Delivery address</span><span><i style="background:#16a34a"></i>Rider (live GPS)</span></div>';
    const dot = box.querySelector(".jt-dot");
    const text = box.querySelector(".jt-text");
    const mapEl = box.querySelector(".jt-map");
    const note = box.querySelector(".jt-note");

    let alive = true, timer = null, map = null, L = null, shopMarker = null, homeMarker = null, riderMarker = null, routeLayer = null;
    let routeKey = "", fitted = false, dest = null, mapFailed = false;

    function setStatus(kind, html) {
      dot.className = "jt-dot" + (kind ? " is-" + kind : "");
      text.innerHTML = html;
    }
    function showNote(html) { note.innerHTML = html; note.hidden = !html; }

    async function ensureMap(store, spot) {
      if (map || mapFailed) return;
      try {
        L = await loadLeaflet();
        if (!alive) return;
        mapEl.hidden = false;
        map = L.map(mapEl, { scrollWheelZoom: false }).setView([store.lat, store.lng], 14);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
        }).addTo(map);
        const icon = (cls, label) => L.divIcon({ className: "jt-ico", html: `<div class="jt-pin ${cls}"><span>${label}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 34] });
        shopMarker = L.marker([store.lat, store.lng], { icon: icon("shop", "C"), title: store.name || "Café" }).addTo(map);
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "jt-recenter"; btn.textContent = "Show everything";
        btn.addEventListener("click", () => fit(true));
        mapEl.appendChild(btn);
        setTimeout(() => map && map.invalidateSize(), 80);
      } catch {
        mapFailed = true;
        mapEl.hidden = true;
      }
    }

    function fit(force) {
      if (!map || (fitted && !force)) return;
      const pts = [];
      [shopMarker, homeMarker, riderMarker].forEach(m => { if (m) pts.push(m.getLatLng()); });
      if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 17 });
      fitted = true;
    }

    async function drawRoute(store) {
      if (!map || !dest) return;
      const key = `${store.lat},${store.lng};${dest.lat},${dest.lng}`;
      if (key === routeKey) return;
      routeKey = key;
      const line = await roadRoute(store, dest);
      if (!alive || !map || key !== routeKey) return;
      if (routeLayer) map.removeLayer(routeLayer);
      routeLayer = line
        ? L.polyline(line, { color: "#6f4e37", weight: 5, opacity: .85 }).addTo(map)
        : L.polyline([[store.lat, store.lng], [dest.lat, dest.lng]], { color: "#6f4e37", weight: 4, opacity: .7, dashArray: "8 10" }).addTo(map);
    }

    async function tick() {
      if (!alive) return;
      let data;
      try {
        data = await api("GET", "track", null, { number });
      } catch (error) {
        if (!alive) return;
        if (error.status === 403 || error.status === 401) { setStatus("off", "You can't see this map."); return; }
        setStatus("off", "Can't reach the server. Trying again…");
        timer = setTimeout(tick, POLL_MS);
        return;
      }
      if (!alive) return;

      if (!data.active) {                                   // delivered, cancelled or not on the road yet: tracking is off
        const done = data.status === "Delivered";
        setStatus(done ? "done" : "wait", done ? "<b>Delivered.</b> Live tracking has stopped." : data.status === "Cancelled" ? "This order was cancelled." : "The map starts when the rider is on the way.");
        if (done || data.status === "Cancelled") return;
        timer = setTimeout(tick, POLL_MS);
        return;
      }

      dest = data.destination || dest || await geocode(data.address || address);
      await ensureMap(data.store, dest);
      if (!alive) return;

      if (map) {
        if (dest) {
          if (!homeMarker) {
            homeMarker = L.marker([dest.lat, dest.lng], { icon: L.divIcon({ className: "jt-ico", html: '<div class="jt-pin home"><span>H</span></div>', iconSize: [34, 34], iconAnchor: [17, 34] }), title: "Delivery address" }).addTo(map);
          }
          drawRoute(data.store);
        }
      }

      const c = data.courier;
      const name = c && c.name ? escapeHTML(c.name) : "Your rider";
      if (c && c.lat != null) {
        const age = data.serverTime - c.updatedAt;
        const here = { lat: c.lat, lng: c.lng };
        if (map) {
          if (!riderMarker) {
            riderMarker = L.marker([c.lat, c.lng], { icon: L.divIcon({ className: "jt-ico", html: `<div class="jt-rider">${RIDER_SVG}</div>`, iconSize: [40, 40], iconAnchor: [20, 20] }), title: "Rider", zIndexOffset: 1000 }).addTo(map);
          } else riderMarker.setLatLng([c.lat, c.lng]);
          fit(false);
        }
        const away = dest ? ` · <b>${km(here, dest) < 1 ? Math.round(km(here, dest) * 1000) + " m" : km(here, dest).toFixed(1) + " km"}</b> from you` : "";
        if (age > STALE_MS) setStatus("off", `<b>${name}</b>'s location was last seen ${ago(age)}. The phone may be offline or have GPS turned off.`);
        else setStatus("", `<b>${name}</b> is on the way${away} · updated ${ago(age)}`);
        showNote(map ? "" : `The map could not load (it needs internet). Rider's last spot: <a href="${googleLink(c.lat, c.lng)}" target="_blank" rel="noopener">open in Google Maps</a>.`);
      } else {
        fit(false);
        setStatus("wait", `<b>${name}</b> is on the way. Waiting for the rider's phone to share its location…`);
        showNote(map ? "" : "The map could not load (it needs internet).");
      }
      if (!dest && map) showNote("We could not place the delivery address on the map, but the rider can still see it.");
      timer = setTimeout(tick, POLL_MS);
    }

    tick();
    return { destroy() { alive = false; clearTimeout(timer); if (map) { try { map.remove(); } catch { /* ignore */ } } box.innerHTML = ""; box.classList.remove("jt-box"); } };
  }

  window.JuviruTracker = { mount };
})();
