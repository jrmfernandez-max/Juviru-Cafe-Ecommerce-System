// =====================================
// JUVIRU CAFÉ - SHARED CODE
// Loaded FIRST by every page: website, login, dashboard and courier.
//
// BEFORE: everything lived in the browser (localStorage), so every browser had its own
//         private copy of the menu and orders, and passwords sat in the page code.
// NOW:    the data lives on the server (PHP + MySQL, folder /api). This file
//           1. talks to the server              -> api()
//           2. keeps a copy of the data in memory -> Store
//           3. keeps the old function names working (getProducts, getOrders, ...)
//              so the page scripts stay almost the same.
//
// How a page starts:   <script src="shared.js"></script>
//                      <script>boot({ scripts: ["script.js"] });</script>
// boot() asks the server "who is signed in?", downloads the data, and ONLY THEN loads the
// page script, so the page script can read the data straight away.
// =====================================

const API_URL = "api/index.php";

// Things that are still remembered in THIS browser only (nothing secret in here).
const KEYS = {
  cart: "juviruCart",            // OLD shared bag key: it is now removed on sight (see script.js), the bag lives on the server per account
  guestCart: "juviruGuestCart",  // a guest's bag, kept only in this browser TAB (sessionStorage) until they sign in
  delivery: "juviruDelivery",
  intro: "juviruIntroSeen"
};

// The pages of the system (one place to rename them).
const PAGES = {
  home: "index.html",
  login: "login.html",
  admin: "dashboard.html",
  staff: "staff.html",
  courier: "courier.html"
};

// The "?v=..." written after shared.js in each page. Page scripts are loaded with the same number, so after an
// update the browser fetches the new files instead of showing old cached ones. (Change it in the 4 HTML pages when you edit files.)
const ASSET_VERSION = (() => {
  try { return new URL(document.currentScript.src).searchParams.get("v") || ""; } catch { return ""; }
})();

// Lowest delivery fee in pesos (fallback). The server owns the real fees, one per delivery option (api/config.php);
// boot() copies them here so the bag shows the same fee the server will charge.
let DELIVERY_FEE = 50;

const CATEGORY_LABELS = {
  coffee: "Coffee",
  noncoffee: "Non-coffee",
  pastry: "Pastries",
  meal: "Meals"
};

// ---------- order steps ----------
// Delivery: Pending -> Processing (the café confirmed it) -> Out for delivery (the courier) -> Delivered (the courier, after a proof photo).
// Pick up / Dine in: Pending -> Processing -> Ready -> Completed.
// The server enforces the same rules; these lists are only used to draw the screens.
const ORDER_STEPS = ["Pending", "Processing", "Ready", "Completed"];
const DELIVERY_STEPS = ["Pending", "Processing", "Out for delivery", "Delivered"];
const ALL_STATUSES = ["Pending", "Processing", "Ready", "Out for delivery", "Completed", "Delivered", "Cancelled"];

// What the customer sees on the tracker.
const TRACK_LABELS = {
  Pending: "Received",
  Processing: "Processing",
  Ready: "Ready",
  "Out for delivery": "On the way",
  Completed: "Picked up",
  Delivered: "Delivered",
  Cancelled: "Cancelled"
};

// Finished successfully: "Completed" (pick up / dine in) or "Delivered" (delivery).
function isDone(order) {
  const status = getStatus(order);
  return status === "Completed" || status === "Delivered";
}

// The payment status is separate from the order status. The server sends: Unpaid | Pending | Paid | Failed | Refunded.
const PAYMENT_LABELS = { Unpaid: "Unpaid", Pending: "Pending payment", Paid: "Paid", Failed: "Payment failed", Refunded: "Refunded" };

const PLACEHOLDER = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
  '<rect width="400" height="400" fill="#e6dfd2"/>' +
  '<g fill="none" stroke="#79543d" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M135 185h130v50a65 65 0 0 1-130 0z"/>' +
  '<path d="M265 200h20a24 24 0 0 1 0 48h-22"/>' +
  '<path d="M165 150c-8-12 8-18 0-30M200 150c-8-12 8-18 0-30M235 150c-8-12 8-18 0-30"/>' +
  '</g></svg>'
);

// ---------- small helpers ----------

// $ finds one element, $$ finds all of them (used by every page script)
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// localStorage is only used for the bag and the remembered delivery details now.
function readJSON(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

// sessionStorage can throw (private mode, blocked cookies), so wrap it once here.
function sessionGet(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function sessionSet(key, value) {
  try { sessionStorage.setItem(key, value); } catch { /* ignore */ }
}
function sessionRemove(key) {
  try { sessionStorage.removeItem(key); } catch { /* ignore */ }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function money(value) {
  const n = Number(value || 0);
  return "₱" + n.toLocaleString("en-PH", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2
  });
}

// "Out for delivery" -> "out-for-delivery" (safe to use as a CSS class)
function slug(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function timeAgo(timestamp) {
  if (!timestamp) return "";
  // floor (not round), so 59.6 minutes never shows as "60 min ago"
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " hr ago";
  return Math.floor(hours / 24) + " d ago";
}

// "22 Nov, 3:05 PM" - the exact time (timeAgo alone goes stale on a screen that stays open)
function clockTime(timestamp) {
  if (!timestamp) return "";
  return new Date(timestamp).toLocaleString("en-PH", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

// ---------- the "When" dropdown of every history list ----------
// A value is "all", "today", "yesterday", "week", "month", "custom" (own From / To boxes) or "day:2026-11-25".
const pad2 = n => String(n).padStart(2, "0");
const dayKey = date => { const d = new Date(date); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

// the first and last day of a choice, e.g. { from: "2026-11-19", to: "2026-11-25" }. {} = no limit.
function whenRange(value) {
  const now = new Date();
  const daysAgo = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  if (String(value).startsWith("day:")) return { from: value.slice(4), to: value.slice(4) };
  if (value === "today") return { from: dayKey(now), to: dayKey(now) };
  if (value === "yesterday") return { from: dayKey(daysAgo(1)), to: dayKey(daysAgo(1)) };
  if (value === "week") return { from: dayKey(daysAgo(6)), to: dayKey(now) };
  if (value === "month") return { from: dayKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: dayKey(now) };
  return {};
}

function inWhen(timestamp, value) {
  const { from, to } = whenRange(value);
  if (!from) return true;
  const day = dayKey(timestamp);
  return day >= from && day <= to;
}

// [{ date, count }] newest first, from a list of times
function countDays(timestamps) {
  const counts = new Map();
  timestamps.filter(Boolean).forEach(t => counts.set(dayKey(t), (counts.get(dayKey(t)) || 0) + 1));
  return [...counts].sort((a, b) => b[0].localeCompare(a[0])).map(([date, count]) => ({ date, count }));
}

// Puts the choices into a <select> and keeps what was chosen: the quick ones, then every date that has something.
function fillWhenSelect(select, days = [], { selected = select.value || "all", custom = false } = {}) {
  const label = date => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" }); };
  const option = (value, text) => `<option value="${value}">${escapeHTML(text)}</option>`;
  const list = days.slice();
  if (selected.startsWith("day:") && !list.some(d => d.date === selected.slice(4))) list.unshift({ date: selected.slice(4), count: 0 });
  const html = [["all", "All time"], ["today", "Today"], ["yesterday", "Yesterday"], ["week", "Last 7 days"], ["month", "This month"]].map(([v, t]) => option(v, t)).join("")
    + (list.length ? `<optgroup label="By date">${list.map(d => option("day:" + d.date, `${label(d.date)} (${d.count})`)).join("")}</optgroup>` : "")
    + (custom ? option("custom", "Choose dates…") : "");
  if (select.__html !== html) { select.innerHTML = html; select.__html = html; }      // leave an open list alone when nothing changed
  select.value = selected;
  paintWhenPicker(select, list, custom);
}

// The <select> above is only where the choice is kept. What people see is this: a "When" button that opens a panel with
// big quick choices and the dates that have something.
const WHEN_QUICK = [["all", "All time"], ["today", "Today"], ["yesterday", "Yesterday"], ["week", "Last 7 days"], ["month", "This month"]];
const niceDay = date => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" }); };

function injectWhenCss() {
  if (document.getElementById("jvWhenCss")) return;
  const css = document.createElement("style");
  css.id = "jvWhenCss";
  css.textContent = `
.jv-when{position:relative;display:block;min-width:200px;text-align:left;text-transform:none;letter-spacing:normal;font-family:'DM Sans','Segoe UI',Arial,sans-serif}
.panel:has(.jv-when-menu:not([hidden])){overflow:visible!important;position:relative;z-index:25}
.jv-when-btn{display:flex;align-items:center;gap:10px;box-sizing:border-box;width:100%;min-height:46px;margin:0;padding:5px 14px;border:1.5px solid #e6d6ba;border-radius:14px;background:#fff;color:#4b3832;font-family:inherit;cursor:pointer}
.jv-when.is-set .jv-when-btn{border-color:#6f4e37;background:#fbf3e3}
.jv-when-btn:hover,.jv-when-btn[aria-expanded="true"]{border-color:#6f4e37}
.jv-when-btn:focus-visible,.jv-when-menu button:focus-visible{outline:2px solid #6f4e37;outline-offset:2px}
.jv-when-btn svg{flex:0 0 auto;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.jv-when-text{display:grid;margin-right:auto;line-height:1.25;text-align:left}
.jv-when-text small{font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#96775d}
.jv-when-text b{font-size:14px;font-weight:700;white-space:nowrap}
.jv-when-menu{position:absolute;top:calc(100% + 8px);left:0;z-index:2147481000;box-sizing:border-box;width:min(320px,calc(100vw - 32px));padding:12px;border:1px solid #e6d6ba;border-radius:18px;background:#fffdf7;color:#4b3832;box-shadow:0 20px 50px rgba(40,28,21,.25)}
.jv-when-menu.to-left{left:auto;right:0}
.jv-when-menu[hidden]{display:none}
.jv-when-menu button{box-sizing:border-box;margin:0;color:#4b3832;font-family:inherit;cursor:pointer}
.jv-when-quick{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.jv-when-quick button{min-height:44px;padding:0 8px;border:1.5px solid #e6d6ba;border-radius:12px;background:#fff;font-size:13px;font-weight:700}
.jv-when-quick button:first-child{grid-column:1/-1}
.jv-when-quick button:hover,.jv-when-days button:hover,.jv-when-custom:hover{background:#f5efe2}
.jv-when-title{margin:14px 4px 6px;padding:0;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#96775d}
.jv-when-days{display:grid;gap:2px;max-height:230px;overflow:auto;margin:0;padding:0;list-style:none}
.jv-when-days li{margin:0;padding:0;border:0}
.jv-when-days button{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:42px;padding:0 12px;border:0;border-radius:10px;background:none;font-size:13.5px;font-weight:600;text-align:left}
.jv-when-days i{min-width:24px;padding:2px 8px;border-radius:999px;background:#f5e6ca;color:#4b3832;font-size:11px;font-style:normal;font-weight:700;text-align:center}
.jv-when-custom{width:100%;min-height:42px;margin-top:10px !important;border:1.5px dashed #cdb48c;border-radius:12px;background:none;font-size:13px;font-weight:700}
.jv-when-menu button[aria-pressed="true"]{border-color:#4b3832;background:#4b3832;color:#fff}`;
  document.head.appendChild(css);
}

function paintWhenPicker(select, days, custom) {
  injectWhenCss();
  let box = select.__picker;
  if (!box) box = select.__picker = buildWhenPicker(select);
  box.__days = days;
  box.__custom = custom;
  const value = select.value;
  const label = value.startsWith("day:") ? niceDay(value.slice(4)) : value === "custom" ? "Chosen dates" : (WHEN_QUICK.find(q => q[0] === value) || WHEN_QUICK[0])[1];
  box.querySelector(".jv-when-text b").textContent = label;
  box.classList.toggle("is-set", value !== "all");
  if (!box.querySelector(".jv-when-menu").hidden) box.__draw();
}

function buildWhenPicker(select) {
  const box = document.createElement("div");
  box.className = "jv-when";
  box.innerHTML =
    `<button type="button" class="jv-when-btn" aria-haspopup="true" aria-expanded="false">
       <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>
       <span class="jv-when-text"><small>When</small><b></b></span>
       <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
     </button>
     <div class="jv-when-menu" role="group" aria-label="Pick when" hidden></div>`;
  select.style.display = "none";
  const outside = select.id && document.querySelector(`label[for="${select.id}"]`);
  if (outside) outside.style.display = "none";           // the button carries its own "When"
  select.after(box);

  const button = box.querySelector(".jv-when-btn");
  const menu = box.querySelector(".jv-when-menu");
  const close = () => { menu.hidden = true; button.setAttribute("aria-expanded", "false"); };

  box.__draw = () => {
    const value = select.value;
    const choice = (v, inner, cls = "") => `<button type="button" class="${cls}" data-value="${v}" aria-pressed="${v === value}">${inner}</button>`;
    const html = `<div class="jv-when-quick">${WHEN_QUICK.map(([v, t]) => choice(v, t)).join("")}</div>`
      + (box.__days.length ? `<p class="jv-when-title">By date</p><ul class="jv-when-days">${box.__days.map(d => `<li>${choice("day:" + d.date, `<span>${escapeHTML(niceDay(d.date))}</span><i>${d.count}</i>`)}</li>`).join("")}</ul>` : "")
      + (box.__custom ? choice("custom", "Choose a range of dates…", "jv-when-custom") : "");
    if (menu.__html !== html) { menu.innerHTML = html; menu.__html = html; }
  };

  button.addEventListener("click", () => {
    if (!menu.hidden) return close();
    box.__draw();
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    menu.classList.remove("to-left");
    if (menu.getBoundingClientRect().right > window.innerWidth - 8) menu.classList.add("to-left");
  });
  menu.addEventListener("click", event => {
    const pick = event.target.closest("[data-value]");
    if (!pick) return;
    select.value = pick.dataset.value;
    close();
    paintWhenPicker(select, box.__days, box.__custom);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    button.focus({ preventScroll: true });
  });
  document.addEventListener("pointerdown", event => { if (!box.contains(event.target)) close(); });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || menu.hidden) return;
    event.stopImmediatePropagation();                    // Esc closes only this panel, not the window behind it
    close();
    button.focus();
  }, true);
  return box;
}

function isToday(timestamp) {
  return !!timestamp && new Date(timestamp).toDateString() === new Date().toDateString();
}

function normalizeCategory(value) {
  const v = String(value || "").toLowerCase().replace(/[^a-z]/g, "");
  if (v.startsWith("non")) return "noncoffee";
  if (v.startsWith("past")) return "pastry";
  if (v.startsWith("meal")) return "meal";
  return "coffee";
}

// =====================================
// TALKING TO THE SERVER
// =====================================

// Everything the page knows about the server's data lives here (in memory only).
const Store = {
  user: null,          // { role, name, email | username }  or null when signed out
  csrf: "",            // anti-forgery token, sent with every change
  config: null,        // public settings from the server (delivery fee, store hours, ...)
  configAt: 0,         // when this device received the settings (ms), so the café clock keeps counting
  rev: {},             // change counters: { orders, products, couriers }
  products: [],
  orders: [],
  orderMeta: {},       // e.g. { total } for admin, { deliveredToday } for couriers
  couriers: [],
  ordersFor: ["customer", "courier", "admin", "staff"]   // which roles download the orders list on this page
};

// An error from the server (or from the network). Pages show error.message to the user.
class ApiError extends Error {
  constructor(message, status = 0, code = "", data = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// api("POST", "orders", { ... })  ->  the server's JSON reply, or throws ApiError.
async function api(method, route, body, query = {}, retried = false) {
  const params = new URLSearchParams({ r: route, ...query });
  const options = { method, credentials: "same-origin", headers: {} };

  if (method !== "GET") {
    options.headers["Content-Type"] = "application/json";
    options.headers["X-CSRF-Token"] = Store.csrf;
    options.body = JSON.stringify(body || {});
  }

  // Give up after 15 seconds instead of waiting forever on a stuck connection.
  const controller = "AbortController" in window ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
  if (controller) options.signal = controller.signal;

  let response;
  try {
    response = await fetch(`${API_URL}?${params}`, options);
  } catch {
    throw new ApiError("Cannot reach the server. Please check your connection and try again.", 0, "network");
  } finally {
    if (timer) clearTimeout(timer);
  }

  let data = null;
  try { data = await response.json(); } catch { /* not JSON */ }

  if (!data) {
    throw new ApiError("The server sent an unexpected reply. Is PHP running?", response.status, "bad_reply");
  }

  if (data.csrf) Store.csrf = data.csrf;

  // The anti-forgery token is out of date (session expired or server restarted): get a fresh one, try once more.
  if (data.code === "csrf" && !retried) {
    await refreshSession();
    return api(method, route, body, query, true);
  }

  if (!response.ok || data.ok === false) {
    throw new ApiError(data.error || "Something went wrong.", response.status, data.code || "", data);
  }

  return data;
}

// "Who am I?" Also returns the anti-forgery token and the public settings.
async function refreshSession() {
  const data = await api("GET", "session");
  Store.user = data.user;
  Store.config = data.config;
  Store.configAt = Date.now();        // lets the page keep counting the café clock (store.now)
  Store.rev = data.rev;
  DELIVERY_FEE = Number(data.config.deliveryFee) || 0;
  return data;
}

// ---------- loading the data ----------

function shapeProduct(p) {
  return {
    id: String(p.id),
    name: String(p.name || "Untitled"),
    price: Number(p.price) || 0,
    category: normalizeCategory(p.category),
    desc: p.desc || "",
    image: p.image || PLACEHOLDER,
    tag: p.tag || "",
    available: p.available !== false,
    archived: p.archived === true,
    lowAt: Number(p.lowAt) || 5,
    stock: p.stock === null || p.stock === undefined ? null : Number(p.stock)     // null = not counted
  };
}

// ---------- product pictures ----------
// Every starter item has up to 3 realistic pictures, tried in this order:
//   1. the picture saved in the database (the transparent cut-out from wallpapers.com),
//   2. the original photo the site used before (Unsplash),
//   3. the drawing in images/products/<id>.svg  (works with no internet at all).
// Only when all of those fail do we show the plain cup placeholder. Items the admin adds themselves
// use the link the admin typed, then the placeholder.
const unsplash = id => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=700&q=85`;
const PHOTO_BACKUPS = {
  "juviru-latte":   unsplash("1461023058943-07fcbe16d735"),
  "spanish-latte":    unsplash("1510591509098-f4fdc6d0ff04"),
  "cold-brew":        unsplash("1517701604599-bb29b565090c"),
  "sea-salt-mocha":   unsplash("1572490122747-3968b75cc699"),
  "matcha-cloud":     unsplash("1515823064-d6e0c04616a7"),
  "strawberry-milk":  unsplash("1553787499-6f9133860278"),
  "butter-croissant": unsplash("1555507036-ab1f4038808a"),
  "cinnamon-roll":    unsplash("1509365465985-25d11c17e812")
};

// Which product does this <img> show?  (a card/slide with data-id, an image with data-product-img, or a src match)
function productIdOfImage(img) {
  if (img.dataset.productImg) return img.dataset.productImg;
  const holder = img.closest("[data-id]");
  if (holder && holder.dataset.id) return holder.dataset.id;
  const product = Store.products.find(entry => entry.image === img.dataset.original || entry.image === img.getAttribute("src"));
  return product ? product.id : "";
}

// "error" events don't bubble, so we listen on the way down (capture). One handler for every page.
window.addEventListener("error", event => {
  const img = event.target;
  if (!img || img.tagName !== "IMG" || img.dataset.noFallback !== undefined) return;

  const id = productIdOfImage(img);
  if (!img.dataset.original) img.dataset.original = img.getAttribute("src") || "";

  const chain = [];
  if (id && PHOTO_BACKUPS[id]) chain.push(PHOTO_BACKUPS[id]);
  if (id && /^[a-z0-9-]+$/.test(id)) chain.push(`images/products/${id}.svg`);
  chain.push(PLACEHOLDER);

  const step = Number(img.dataset.step || 0);
  // never go back to an address that already failed
  const next = chain.slice(step).find(url => url !== img.getAttribute("src"));
  if (!next) return;

  img.dataset.step = String(chain.indexOf(next) + 1);
  img.classList.toggle("is-photo", /unsplash/.test(next));
  img.src = next;
  event.stopPropagation();
}, true);

async function loadProducts() {
  // The admin's Inventory page also lists archived items (the website and everyone else never see them).
  const adminInventory = Store.user && Store.user.role === "admin" && /dashboard\.html$/i.test(location.pathname);
  const data = await api("GET", "products", null, adminInventory ? { all: 1 } : undefined);
  Store.products = data.products.map(shapeProduct);
}

async function loadOrders(query = {}) {
  if (!Store.user || !Store.ordersFor.includes(Store.user.role)) {
    Store.orders = [];
    Store.orderMeta = {};
    return;
  }
  const data = await api("GET", "orders", null, query);
  Store.orders = data.orders;
  Store.orderMeta = data.meta || {};
}

async function loadCouriers() {
  if (!Store.user || !["admin", "staff"].includes(Store.user.role)) {
    Store.couriers = [];
    return;
  }
  const data = await api("GET", "couriers");
  Store.couriers = data.couriers;
}

// ---------- products ----------
// Reading is instant (from memory). Changing goes to the server and returns a promise.

function getProducts() {
  return Store.products;
}

async function createProduct(fields) {
  const data = await api("POST", "products", fields);
  await loadProducts();
  return data.product;
}

// Uploads a product picture (admin). Returns the saved path, e.g. "images/products/up-1a2b.jpg".
async function uploadProductImage(file) {
  if (!file) throw new Error("Please choose a picture.");
  if (file.size > 2 * 1024 * 1024) throw new Error("That picture is too big. Please use one up to 2 MB.");
  const body = new FormData();
  body.append("image", file);
  let response;
  try {
    response = await fetch(`${API_URL}?r=products/upload`, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": Store.csrf }, body });
  } catch {
    throw new ApiError("Cannot reach the server. Please check your connection and try again.", 0, "network");
  }
  let data = null;
  try { data = await response.json(); } catch { /* not JSON */ }
  if (!data || !data.ok) throw new ApiError((data && data.error) || "The upload did not work.", response.status, (data && data.code) || "");
  return data.path;
}

async function updateProduct(id, fields) {
  const data = await api("POST", "products/update", { id, ...fields });
  await loadProducts();
  return data.product;
}

async function setProductAvailable(id, available) {
  await api("POST", "products/available", { id, available });
  await loadProducts();
}

// Admin only: puts back any missing starter items and their pictures. Returns { added, fixed }.
async function restoreStarterMenu() {
  const data = await api("POST", "products/restore", {});
  await loadProducts();
  return data;
}

// Items are never deleted: archiving hides one from the menu and keeps its orders and stock history. archived=false restores it.
async function archiveProduct(id, archived = true) {
  await api("POST", "products/archive", { id, archived });
  await loadProducts();
}

// ---------- orders ----------

function getOrders() {
  return Store.orders;
}

function getStatus(order) {
  return (order && order.status) || "Pending";
}

// What the customer chose under "When": ASAP, or "Later · 8:00 PM". Older orders keep their old wording (Priority, Standard...).
// Used by the courier and admin pages for the small time badge.
function whenInfo(order) {
  const text = String((order && order.when) || "").trim();
  if (/^Order for later/i.test(text)) {
    const time = text.split("•")[1];
    return { kind: "later", label: time ? `Later · ${time.trim()}` : "Later" };
  }
  if (/^As soon as possible/i.test(text)) return { kind: "asap", label: "ASAP" };
  if (/^Priority/i.test(text)) return { kind: "priority", label: text };
  return { kind: "other", label: text || "" };
}

// Google Maps link for a delivery: the exact pin when the customer used "Use my current location", else a search for the address.
function mapLinkFor(order) {
  const pin = order && order.pin;
  const query = pin && Number.isFinite(pin.lat) && Number.isFinite(pin.lng)
    ? `${pin.lat},${pin.lng}`
    : encodeURIComponent((order && order.address) || "");
  return "https://www.google.com/maps/search/?api=1&query=" + query;
}

function isDelivery(order) {
  return !!order && order.type === "Delivery";
}

// The steps this order goes through (delivery orders have the extra courier step).
function stepsFor(order) {
  return isDelivery(order) ? DELIVERY_STEPS : ORDER_STEPS;
}

function nextStatusOf(order) {
  const steps = stepsFor(order);
  const index = steps.indexOf(getStatus(order));
  return index >= 0 && index < steps.length - 1 ? steps[index + 1] : null;
}

function trackLabel(order, step) {
  if (step === "Completed") return order && order.type === "Dine in" ? "Served" : "Picked up";
  return TRACK_LABELS[step] || step;
}

// ---------- order details: ONE place that words them for Delivery, Pick up and Dine in ----------
const fullTime = ms => ms ? new Date(ms).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

// "Order for later • 3:30 PM" -> "Scheduled for 3:30 PM"
function scheduleText(order) {
  const text = String((order && order.when) || "").trim();
  if (/^Order for later/i.test(text)) { const time = text.split("•")[1]; return time ? `Scheduled for ${time.trim()}` : "Scheduled for later"; }
  return text || "—";
}

// "Delivery · Standard • 45 mins" / "Pick up · Scheduled for 3:30 PM" / "Dine in" (they are at the café: there is no time)
function orderTypeLine(order) {
  return order.type === "Dine in" ? "Dine in" : `${order.type} · ${scheduleText(order)}`;
}

// when the order reached a step (from its history), or 0
function stepTime(order, status) {
  const hit = (order.history || []).find(item => item.status === status && !item.failed);
  return hit ? hit.at : 0;
}

// [[label, value, { wide, href }]] for the details of one order. forCafe adds who ordered.
function orderFacts(order, { forCafe = false } = {}) {
  const status = getStatus(order);
  const type = order.type;
  const delivery = type === "Delivery";
  const facts = [];
  const add = (label, value, extra = {}) => { if (value) facts.push([label, String(value), extra]); };

  add("Order type", type);
  add("Placed", fullTime(order.createdAt) || order.date);
  if (type !== "Dine in") add(delivery ? "Delivery option" : "Pick-up time", scheduleText(order));
  add("Payment method", order.payment);
  add("Payment status", PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus);
  if (forCafe) {
    add("Customer", order.customer || "Guest");
    add("Email", order.email);
  }
  add("Phone", order.phone, { href: order.phone ? "tel:" + order.phone : "" });
  add("Confirmed", fullTime(stepTime(order, "Processing")));
  if (delivery) {
    add("Courier", order.courierName || (status === "Cancelled" ? "" : "Not assigned yet"));
    add("Courier phone", order.courierPhone, { href: order.courierPhone ? "tel:" + order.courierPhone : "" });
    add("Picked up by courier", fullTime(order.pickedUpAt));
    add("Left the café", fullTime(stepTime(order, "Out for delivery")));
    add("Delivery address", order.address, { wide: true });
  } else {
    add("Ready", fullTime(stepTime(order, "Ready")));
  }
  if (status === "Delivered" || status === "Completed") add(delivery ? "Delivered" : type === "Dine in" ? "Served" : "Picked up", fullTime(order.completedAt));
  if (status === "Cancelled") {
    add("Cancelled", fullTime(order.statusAt));
    add("Reason", String(order.cancelReason || "").replace(/^Customer:\s*/i, ""), { wide: true });
  }
  add("Notes", order.notes, { wide: true });
  return facts;
}

// the items with their prices, then subtotal, delivery fee (deliveries only) and total
function orderMoneyHTML(order) {
  const items = order.items || [];
  const subtotal = Number(order.subtotal) || items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const line = (label, value, cls = "") => `<div class="item-line ${cls}"><span>${label}</span><span>${value}</span></div>`;
  return items.map(item => line(`${escapeHTML(item.quantity)} × ${escapeHTML(item.name)} <small>@ ${money(item.price)}</small>`, money(item.price * item.quantity))).join("")
    + line("Subtotal", money(subtotal))
    + (order.type === "Delivery" ? line("Delivery fee", Number(order.deliveryFee) > 0 ? money(order.deliveryFee) : "Free") : "")
    + line("Total", money(order.total), "total");
}

function orderFactsHTML(order, options) {
  return orderFacts(order, options).map(([label, value, extra]) =>
    `<div class="${extra.wide ? "wide" : ""}"><span>${escapeHTML(label)}</span>${extra.href ? `<a href="${escapeHTML(extra.href)}">${escapeHTML(value)}</a>` : escapeHTML(value)}</div>`).join("");
}

// Put the server's newest copy of ONE order into the in-memory list.
function upsertOrder(order) {
  if (!order) return order;
  const index = Store.orders.findIndex(entry => entry.number === order.number);
  if (index >= 0) Store.orders[index] = order;
  else Store.orders.unshift(order);
  return order;
}

// Every order action returns the updated order, or throws ApiError (pages show error.message).
async function placeOrder(details) {
  const data = await api("POST", "orders", details);
  return upsertOrder(data.order);
}

async function setOrderStatus(number, status, reason = "") {
  const data = await api("POST", "orders/status", { number, status, reason });
  return upsertOrder(data.order);
}

// replacing = the courier the order has now (only when changing it)
async function assignCourier(number, username, replacing = "") {
  const data = await api("POST", "orders/assign", { number, courier: username || "", replacing: replacing || "" });
  return upsertOrder(data.order);
}

async function pickUpOrder(number) {
  const data = await api("POST", "orders/pickup", { number });
  return upsertOrder(data.order);
}

async function refundOrder(number) {
  const data = await api("POST", "orders/refund", { number });
  return upsertOrder(data.order);
}

async function courierTimeIn() { return api("POST", "courier/timein", {}); }
async function courierTimeOut() { return api("POST", "courier/timeout", {}); }

// The courier's photo of the handover. The server compresses it again and keeps it private. Returns the updated order.
async function uploadProof(number, file) {
  if (!file) throw new Error("Please take or choose a photo first.");
  const body = new FormData();
  body.append("number", number);
  body.append("photo", file, file.name || "proof.jpg");
  let response;
  try {
    response = await fetch(`${API_URL}?r=orders/proof`, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": Store.csrf }, body });
  } catch {
    throw new ApiError("Cannot reach the server. Please check your connection and try again.", 0, "network");
  }
  let data = null;
  try { data = await response.json(); } catch { /* not JSON */ }
  if (!data || !data.ok) throw new ApiError((data && data.error) || "The upload did not work. Please try again.", response.status, (data && data.code) || "");
  return upsertOrder(data.order);
}

// Link to a private picture (proof photo / courier photo). The server checks who is asking.
function proofUrl(number) { return `${API_URL}?r=orders/proof&number=${encodeURIComponent(number)}`; }
function courierPhotoUrl(id, stamp = "") { return `${API_URL}?r=courier/photo&id=${encodeURIComponent(id)}${stamp ? "&t=" + stamp : ""}`; }

// Shrinks a camera photo in the browser (longest side 1600 px, JPEG) so the upload is quick on a phone's mobile data.
async function shrinkPhoto(file, maxSide = 1600) {
  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || !("createImageBitmap" in window)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}
// Cuts a square out of a profile picture and sizes it, so any photo (tall, wide, huge) sits well in a round frame.
// A tall photo is cut a little above the middle, where the face usually is.
async function squarePhoto(file, side = 400) {
  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || !("createImageBitmap" in window)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const cut = Math.min(bitmap.width, bitmap.height);
    const size = Math.min(side, cut);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";                         // a see-through PNG gets a white background, not black
    context.fillRect(0, 0, size, size);
    context.drawImage(bitmap, (bitmap.width - cut) / 2, (bitmap.height - cut) * (bitmap.height > bitmap.width ? 0.25 : 0.5), cut, cut, 0, 0, size, size);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

// ---------- the customer's profile picture (couriers keep theirs under courier/photo) ----------
const myPhotoUrl = () => (Store.user && Store.user.photo ? `${API_URL}?r=auth/photo&v=${encodeURIComponent(Store.user.photo)}` : "");

// a round avatar: the picture, or the first letter of the name
function paintAvatar(element, name, src = myPhotoUrl()) {
  if (!element) return;
  element.textContent = String(name || "?").charAt(0).toUpperCase();
  element.dataset.photo = src;
  if (!src) return;
  const img = new Image();
  img.alt = "";
  img.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;max-width:none;object-fit:cover;object-position:50% 25%;border-radius:50%";
  img.onload = () => {
    if (element.dataset.photo !== src) return;
    element.style.position = "relative";
    element.style.overflow = "hidden";
    element.textContent = "";
    element.appendChild(img);
  };
  img.src = src;
}

async function uploadMyPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Please choose a JPG, PNG or WebP photo.");
  if (file.size > 20 * 1024 * 1024) throw new Error("That photo is too big (more than 20 MB).");
  const small = await squarePhoto(file, 400);
  const body = new FormData();
  body.append("photo", small, small.name || "me.jpg");
  let response;
  try { response = await fetch(`${API_URL}?r=auth/photo`, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": Store.csrf }, body }); }
  catch { throw new Error("Cannot reach the server. Please check your connection and try again."); }
  const data = await response.json().catch(() => null);
  if (!data || !data.ok) throw new Error((data && data.error) || "The upload did not work. Please try again.");
  Store.user.photo = data.photo;
}

// The "Add a photo" / "Change photo" button of a Settings page. onSaved() repaints the avatars.
function wirePhotoButton(box, onSaved) {
  if (!box) return;
  if (!document.getElementById("jvPhotoCss")) {
    const css = document.createElement("style");
    css.id = "jvPhotoCss";
    css.textContent = `
.jv-photo{margin:10px 0 16px}
.jv-photo label.jv-photo-btn{position:relative;display:inline-flex;align-items:center;gap:8px;min-height:42px;margin:0;padding:0 18px;overflow:hidden;border:1.5px solid #cdb48c;border-radius:999px;background:#f5e6ca;color:#4b3832;font:700 13px/1.2 'DM Sans','Segoe UI',Arial,sans-serif;text-transform:none;letter-spacing:0;cursor:pointer}
.jv-photo label.jv-photo-btn:hover{background:#efdcb8}
.jv-photo label.jv-photo-btn:focus-within{outline:2px solid #6f4e37;outline-offset:2px}
.jv-photo label.jv-photo-btn input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;opacity:0;cursor:pointer}
.jv-photo small{display:block;margin-top:6px;font-size:12px;color:#7d6753}`;
    document.head.appendChild(css);
  }
  box.classList.add("jv-photo");
  box.innerHTML = `<label class="jv-photo-btn">📷 ${Store.user && Store.user.photo ? "Change photo" : "Add a photo"}<input type="file" accept="image/jpeg,image/png,image/webp"></label><small role="status">JPG, PNG or WebP.</small>`;
  const input = box.querySelector("input");
  const note = box.querySelector("small");
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    note.textContent = "Uploading…";
    try { await uploadMyPhoto(file); onSaved(); }
    catch (error) { note.textContent = error.message; }
  });
}

// ---------- couriers (admin) ----------

function getCouriers() {
  return Store.couriers;
}

async function createCourier(fields) {
  await api("POST", "couriers", fields);
  await loadCouriers();
}

async function removeCourier(id) {
  await api("POST", "couriers/delete", { id });
  await loadCouriers();
}

async function resetCourierPassword(id, password) {
  await api("POST", "couriers/password", { id, password });
}

// The signed-in person changes THEIR OWN password (needs the current one). Other devices are signed out.
async function changeMyPassword(current, password) {
  await api("POST", "auth/password", { current, password });
}

// Wires a "Change password" form: inputs #pwCurrent, #pwNew, #pwNew2 and a .form-error line inside the form.
// The server checks the current password; this only catches the easy mistakes first. onDone runs after the password was changed.
function wirePasswordForm(form, onDone) {
  if (!form) return;
  const error = form.querySelector(".form-error");
  const input = id => form.querySelector("#" + id);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const current = input("pwCurrent").value, next = input("pwNew").value, again = input("pwNew2").value;
    const stop = message => { if (error) error.textContent = message; };
    stop("");
    const min = (Store.config && Store.config.minPassword) || 8;
    if (!current) return stop("Type your current password.");
    if (next.length < min) return stop(`New password needs at least ${min} characters.`);
    if (next !== again) return stop("The two new passwords are not the same.");
    if (next === current) return stop("Pick a password that is different from the old one.");
    const button = form.querySelector("[type=submit]");
    if (button) button.disabled = true;
    try {
      await changeMyPassword(current, next);
      form.reset();
      if (onDone) onDone();
    } catch (problem) {
      stop(problem && problem.message ? problem.message : "The password could not be changed. Please try again.");
    } finally {
      if (button) button.disabled = false;
    }
  });
}

// ---------- accounts and sessions (ONE login for everyone) ----------
// The server decides the role from the account. Passwords are checked on the server and
// stored as bcrypt hashes; the browser only keeps an HttpOnly cookie it cannot read.

function getSession() {
  return Store.user;
}

function getStaffSession() {
  return Store.user && Store.user.role !== "customer" ? Store.user : null;
}

function getCustomer() {
  return Store.user && Store.user.role === "customer"
    ? { name: Store.user.name, email: Store.user.email }
    : null;
}

function homeFor(role) {
  if (role === "admin") return PAGES.admin;
  if (role === "staff") return PAGES.staff;
  if (role === "courier") return PAGES.courier;
  return PAGES.home;
}

async function signIn(identifier, password) {
  const data = await api("POST", "auth/login", { identifier, password });
  Store.user = data.user;
  return data.user;
}

async function signUp(name, email, password) {
  const data = await api("POST", "auth/register", { name, email, password });
  Store.user = data.user;
  return data.user;
}

async function signOut() {
  try { await api("POST", "auth/logout", {}); } catch { /* already signed out */ }
  Store.user = null;
  Store.orders = [];
  Store.couriers = [];
}

// ---------- delivery details (remembered between visits, in this browser) ----------

// Remembered per ACCOUNT (the e-mail is part of the key), so one customer's phone and address are never shown to the next
// person who signs in on the same computer. A guest's choices live only in this browser tab.
function deliveryKey() {
  return Store.user && Store.user.role === "customer" && Store.user.email
    ? KEYS.delivery + ":" + String(Store.user.email).toLowerCase()
    : "";
}

function getDeliveryPrefs() {
  const key = deliveryKey();
  let saved = null;
  try { saved = JSON.parse(key ? localStorage.getItem(key) : sessionGet(KEYS.delivery + ":guest")); } catch { saved = null; }
  return { type: "Delivery", address: "", phone: "", ...(saved && typeof saved === "object" ? saved : {}) };
}

function saveDeliveryPrefs(patch) {
  const key = deliveryKey();
  const text = JSON.stringify({ ...getDeliveryPrefs(), ...patch });
  if (key) { try { localStorage.setItem(key, text); } catch { /* storage full or blocked */ } }
  else sessionSet(KEYS.delivery + ":guest", text);
}

// These match the server's rules (api/validate.php), so a form is never accepted here and refused there.
// Philippine mobile (09XX XXX XXXX, +63 9XX XXX XXXX) or a landline with its area code.
function validPhone(value) {
  const text = String(value || "").trim();
  const digits = text.replace(/\D/g, "");
  return /^[0-9+()\-\s]+$/.test(text) &&
    (/^(?:63|0)?9\d{9}$/.test(digits) || /^0\d{8,10}$/.test(digits));
}

function validAddress(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const words = text.split(/[\s,]+/).filter(Boolean);
  return text.length >= 10 && words.length >= 2 && /[A-Za-zÀ-ɏ]/.test(text);
}

// =====================================
// KEEPING THE PAGE UP TO DATE
// Every ~4 seconds the page asks the server "did anything change?" (a tiny request).
// If orders / products / couriers changed, it downloads them and tells the page.
// This replaces the old "storage" event, which only worked between tabs of ONE browser.
// =====================================

function startPolling({ onChange, onSessionLost, onConnection, onStoreChange, every = 4000 } = {}) {
  let busy = false;
  let online = true;
  let failures = 0;
  let timer = null;

  // Tell the page when the connection drops / comes back (it shows a small banner).
  function setOnline(value) {
    if (value === online) return;
    online = value;
    if (onConnection) onConnection(online);
  }

  async function check() {
    if (SIGNING_OUT) return;                 // "Signing you out…" is showing: stop asking the server (it would answer "signed out" and move the page)
    if (busy || document.hidden) return schedule();
    busy = true;

    try {
      const reply = await api("GET", "rev");
      failures = 0;
      setOnline(true);

      // The server signed us out (staff idle timeout, password changed, account removed).
      if (Store.user && !reply.user) {
        Store.user = null;
        if (onSessionLost) onSessionLost();
        else location.replace(PAGES.login);
        return;
      }

      // A different account signed in from another tab of this browser: reload, so nothing of the old account stays on screen.
      const who = user => user ? `${user.role}:${user.email || user.username || ""}`.toLowerCase() : "";
      if (Store.user && reply.user && who(Store.user) !== who(reply.user)) { location.reload(); return; }

      // The shop opened or closed (store hours) while the page was open.
      if (Store.config && Store.config.store && typeof reply.open === "boolean" && Store.config.store.open !== reply.open) {
        Store.config.store.open = reply.open;
        if (onStoreChange) onStoreChange(reply.open);
      }

      const changed = {
        orders: reply.rev.orders !== Store.rev.orders,
        products: reply.rev.products !== Store.rev.products,
        couriers: reply.rev.couriers !== Store.rev.couriers
      };

      if (changed.products) await loadProducts();
      if (changed.orders) await loadOrders(pollOrderQuery());
      if (changed.couriers) await loadCouriers();

      Store.rev = reply.rev;
      if ((changed.orders || changed.products || changed.couriers) && onChange) onChange(changed);
    } catch (error) {
      // A network hiccup: tell the page, wait a little longer each time (max 30 s), and try again.
      if (error && (error.code === "network" || error.code === "bad_reply")) {
        failures++;
        setOnline(false);
      }
    } finally {
      busy = false;
      schedule();
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(check, Math.min(30000, every * Math.pow(2, Math.min(failures, 3))));
  }

  document.addEventListener("visibilitychange", () => { if (!document.hidden) { clearTimeout(timer); check(); } });
  window.addEventListener("online", () => { clearTimeout(timer); check(); });
  schedule();
  return check;
}

// A small bar at the bottom of the screen: "No connection. Retrying…" / "Back online."
function connectionBanner(online) {
  let bar = document.getElementById("netBanner");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "netBanner";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");
    bar.style.cssText =
      "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483000;padding:10px 18px;" +
      "border-radius:999px;font:600 13px/1.2 'Segoe UI',Arial,sans-serif;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.25);" +
      "max-width:calc(100vw - 32px);text-align:center";
    document.body.appendChild(bar);
  }
  bar.textContent = online ? "Back online." : "No connection. Showing the last saved info, retrying…";
  bar.style.background = online ? "#2f7d4f" : "#a64b2a";
  bar.hidden = false;
  clearTimeout(bar._t);
  if (online) bar._t = setTimeout(() => { bar.hidden = true; }, 2500);
}

// A page can set this to ask for a different slice of orders when polling (the admin pager does).
let pollOrderQuery = () => ({});

// =====================================
// STARTING A PAGE
// =====================================

function showFatal(title, message, link) {
  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;" +
    "background:#F5E6CA;font-family:'Segoe UI',Arial,sans-serif;color:#4B3832;";
  box.innerHTML =
    '<div style="max-width:460px;background:#FFFDF7;border:1px solid #E6D6BA;border-radius:16px;padding:28px;line-height:1.5">' +
    '<h2 style="margin:0 0 8px;font-size:1.3rem">' + escapeHTML(title) + "</h2>" +
    '<p style="margin:0 0 14px">' + escapeHTML(message) + "</p>" +
    (link ? '<a href="' + escapeHTML(link.href) + '" style="display:inline-block;margin-right:10px;padding:10px 16px;border-radius:10px;background:#6F4E37;color:#fff;text-decoration:none;font-weight:600">' + escapeHTML(link.label) + "</a>" : "") +
    '<a href="" onclick="location.reload();return false" style="color:#6F4E37;font-weight:600">Try again</a>' +
    "</div>";
  document.body.appendChild(box);
}

function bootProblem(error) {
  if (location.protocol === "file:") {
    showFatal("Open the site through XAMPP",
      "This page was opened as a file. Start Apache and MySQL in XAMPP, then open http://localhost/ followed by this project's folder name (for example http://localhost/juviru/) in your browser.");
  } else if (error.code === "not_installed") {
    showFatal("One-time setup needed", "The database is not set up yet. Run the setup page once.", { href: "setup.php", label: "Open setup" });
  } else if (error.code === "no_database") {
    showFatal("Cannot reach the database", "Open the XAMPP Control Panel and press Start next to MySQL, then try again.");
  } else if (error.code === "network" || error.code === "bad_reply") {
    showFatal("Cannot reach the server", "Make sure Apache is running in XAMPP and that you opened the site with http://localhost/ (not by double-clicking the file).");
  } else {
    showFatal("Something went wrong", error.message || "Please try again.");
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = src + (ASSET_VERSION ? "?v=" + ASSET_VERSION : "");   // new version number = browsers fetch the new file
    tag.async = false;              // keep the order we asked for
    tag.onload = resolve;
    tag.onerror = () => reject(new Error("Could not load " + src));
    document.body.appendChild(tag);
  });
}

// boot({
//   require: "admin" | "staff" | "courier"   -> only this role may open the page (others go to login.html)
//   data:    false                 -> skip downloading the menu/orders (login page)
//   ordersFor: ["customer"]        -> which roles need the orders list on this page
//   scripts: ["script.js"]         -> page scripts to load once the data is ready
// })
async function boot({ require: needRole, data = true, ordersFor, scripts = [] } = {}) {
  try {
    if (ordersFor) Store.ordersFor = ordersFor;

    await refreshSession();

    if (needRole && (!Store.user || ![].concat(needRole).includes(Store.user.role))) {
      // Signed in as someone else (a staff member opening the admin page, say): go to that person's own page.
      const own = Store.user ? { admin: PAGES.admin, staff: PAGES.staff, courier: PAGES.courier, customer: PAGES.home }[Store.user.role] : "";
      location.replace(own || PAGES.login);
      return;
    }

    if (data) {
      await Promise.all([loadProducts(), loadOrders(), loadCouriers()]);
    }
  } catch (error) {
    bootProblem(error);
    return;
  }

  try {
    for (const src of scripts) await loadScript(src);
  } catch (error) {
    showFatal("A page file is missing", error.message);
  }
}

// =====================================
// CONFIRM DIALOG (same look on every page)
// const yes = await confirmDialog({ title: "Sign out?", message: "Are you sure you want to sign out?", confirmText: "Confirm sign out" });
// Resolves true (confirmed) or false (Cancel, Esc, or a click outside). Focus goes to Cancel first, so Enter never confirms by accident.
// =====================================
function confirmDialog({ title = "Are you sure?", message = "", confirmText = "Confirm", cancelText = "Cancel", danger = false } = {}) {
  return new Promise(resolve => {
    if (!document.getElementById("jvConfirmCss")) {
      const css = document.createElement("style");
      css.id = "jvConfirmCss";
      css.textContent = `
.jv-confirm{position:fixed;inset:0;z-index:2147482000;display:grid;place-items:center;padding:18px;background:rgba(43,30,24,.55);animation:jvFade .15s ease}
.jv-confirm-box{width:min(420px,100%);background:#fffdf7;border:1px solid #e6d6ba;border-radius:18px;padding:26px 24px 20px;box-shadow:0 24px 60px rgba(0,0,0,.35);font-family:'DM Sans','Segoe UI',Arial,sans-serif;color:#4b3832;animation:jvPop .18s ease}
.jv-confirm-box h2{margin:0 0 8px;font:800 1.2rem/1.25 'Plus Jakarta Sans','Segoe UI',Arial,sans-serif}
.jv-confirm-box p{margin:0 0 20px;line-height:1.5;color:#6b5a4f;font-size:.95rem}
.jv-confirm-actions{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
.jv-confirm-actions button{min-height:44px;padding:0 20px;border-radius:12px;border:1.5px solid #6f4e37;font:700 .92rem 'DM Sans','Segoe UI',Arial,sans-serif;cursor:pointer}
.jv-confirm-actions .jv-no{background:#fff;color:#6f4e37}
.jv-confirm-actions .jv-no:hover{background:#f5e6ca}
.jv-confirm-actions .jv-yes{background:#6f4e37;color:#fff}
.jv-confirm-actions .jv-yes:hover{background:#4b3832}
.jv-confirm-actions .jv-yes.is-danger{background:#a24c42;border-color:#a24c42}
.jv-confirm-actions .jv-yes.is-danger:hover{background:#82372f}
@keyframes jvFade{from{opacity:0}}@keyframes jvPop{from{opacity:0;transform:translateY(8px) scale(.98)}}
@media (prefers-reduced-motion:reduce){.jv-confirm,.jv-confirm-box{animation:none}}`;
      document.head.appendChild(css);
    }
    const previous = document.activeElement;
    const wrap = document.createElement("div");
    wrap.className = "jv-confirm";
    wrap.innerHTML =
      `<div class="jv-confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="jvcT" aria-describedby="jvcM">
        <h2 id="jvcT"></h2><p id="jvcM"></p>
        <div class="jv-confirm-actions"><button type="button" class="jv-no"></button><button type="button" class="jv-yes${danger ? " is-danger" : ""}"></button></div>
      </div>`;
    wrap.querySelector("h2").textContent = title;
    wrap.querySelector("p").textContent = message;
    const no = wrap.querySelector(".jv-no"), yes = wrap.querySelector(".jv-yes");
    no.textContent = cancelText; yes.textContent = confirmText;
    const close = result => {
      document.removeEventListener("keydown", onKey, true);
      wrap.remove();
      if (previous && previous.focus) { try { previous.focus(); } catch { /* gone */ } }
      resolve(result);
    };
    const onKey = event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(false); }   // (only the dialog closes, not the panel behind it)
      else if (event.key === "Tab") {                                   // keep the focus inside the dialog
        event.preventDefault();
        (document.activeElement === no ? yes : no).focus();
      }
    };
    no.addEventListener("click", () => close(false));
    yes.addEventListener("click", () => close(true));
    wrap.addEventListener("mousedown", event => { if (event.target === wrap) close(false); });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(wrap);
    no.focus();
  });
}

// "Are you sure you want to sign out?" -> Cancel / Confirm sign out. Returns true when the person signed out.
async function confirmSignOut() {
  const yes = await confirmDialog({ title: "Sign out", message: "Are you sure you want to sign out?", confirmText: "Confirm sign out", cancelText: "Cancel" });
  if (!yes) return false;
  await signOut();
  return true;
}

// =====================================
// ACCOUNT MENU + SIGN-OUT LOADING (same on the website, admin, staff and courier pages)
//
//   mountAccountMenu(circleButton, () => ({ head: ["Name", "email"], items: [
//       { label: "Settings", icon: "gear", onSelect: () => ... },
//       { label: "Log out",  icon: "out",  onSelect: () => ..., danger: true } ] }));
//   await confirmSignOutAndGoHome();   // "Are you sure?" -> "Signing you out…" for 2.5 seconds -> the home page
// =====================================
const SIGN_OUT_MS = 2500;
let SIGNING_OUT = false;

const MENU_ICONS = {
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-1.4 14H5.4L4 5Z"/><path d="M9 9V7a3 3 0 0 1 6 0v2"/></svg>'
};

function injectAccountMenuCss() {
  if (document.getElementById("jvMenuCss")) return;
  const css = document.createElement("style");
  css.id = "jvMenuCss";
  css.textContent = `
.jv-menu{position:fixed;z-index:2147481000;min-width:236px;max-width:min(300px,calc(100vw - 16px));padding:6px;background:#fffdf7;border:1px solid #e6d6ba;border-radius:14px;box-shadow:0 18px 44px rgba(43,30,24,.22);font-family:'DM Sans','Segoe UI',Arial,sans-serif;color:#4b3832;animation:jvMenuIn .14s ease}
.jv-menu-head{display:flex;align-items:center;gap:10px;padding:8px 10px 10px;border-bottom:1px solid #efe4d0;margin-bottom:4px}
.jv-menu-head>div{min-width:0;flex:1}
.jv-menu-av{flex:0 0 auto;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;overflow:hidden;background:#e9dcc6;color:#6f4e37;font:800 15px 'DM Sans','Segoe UI',Arial,sans-serif}
.jv-menu-av img{width:100%;height:100%;object-fit:cover;display:block}
.jv-menu-head strong{display:block;font:700 13px/1.3 'DM Sans','Segoe UI',Arial,sans-serif;color:#3f302a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.jv-menu-head>div>span{display:block;margin-top:2px;font-size:11px;color:#8a7a6e;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.jv-menu-item{display:flex;align-items:center;gap:10px;width:100%;min-height:42px;padding:0 10px;border:0;border-radius:10px;background:none;color:#4b3832;font:600 13.5px 'DM Sans','Segoe UI',Arial,sans-serif;text-align:left;cursor:pointer}
.jv-menu-item svg{width:18px;height:18px;flex:0 0 auto;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.jv-menu-item:hover,.jv-menu-item:focus-visible{background:#f5e6ca;outline:none}
.jv-menu-item:focus-visible{box-shadow:inset 0 0 0 2px #6f4e37}
.jv-menu-item.is-danger{color:#a24c42}
.jv-menu-item.is-danger:hover,.jv-menu-item.is-danger:focus-visible{background:#f8e6e2}
.jv-menu-sep{height:1px;margin:4px 6px;background:#efe4d0}
@keyframes jvMenuIn{from{opacity:0;transform:translateY(-4px)}}
@media (prefers-reduced-motion:reduce){.jv-menu{animation:none}}`;
  document.head.appendChild(css);
}

// Turns a button (the avatar circle) into a menu button. getConfig() is asked each time the menu opens, so names stay current.
function mountAccountMenu(trigger, getConfig) {
  if (!trigger) return null;
  injectAccountMenuCss();
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  let menu = null;

  const rows = () => [...menu.querySelectorAll(".jv-menu-item")];
  const onOutside = event => { if (menu && !menu.contains(event.target) && !trigger.contains(event.target)) close(); };
  const onResize = () => close();
  const onKey = event => {
    if (!menu) return;
    const list = rows();
    const at = list.indexOf(document.activeElement);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.key === "Tab") close();
    else if (event.key === "ArrowDown") { event.preventDefault(); list[(at + 1) % list.length].focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); list[(at <= 0 ? list.length : at) - 1].focus(); }
    else if (event.key === "Home") { event.preventDefault(); list[0].focus(); }
    else if (event.key === "End") { event.preventDefault(); list[list.length - 1].focus(); }
  };

  function close(focusBack = false) {
    if (!menu) return;
    menu.remove();
    menu = null;
    trigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("scroll", onResize, true);
    if (focusBack) { try { trigger.focus(); } catch { /* gone */ } }
  }

  function open(focusFirst = false) {
    if (menu) return;
    const config = getConfig() || {};
    menu = document.createElement("div");
    menu.className = "jv-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Account");
    if (config.head && config.head[0]) {
      const head = document.createElement("div");
      head.className = "jv-menu-head";
      const av = config.head[2];                                   // optional: { src } for a photo, otherwise the first letter of the name
      const circle = document.createElement("span");
      circle.className = "jv-menu-av";
      circle.setAttribute("aria-hidden", "true");
      if (av && av.src) { const img = document.createElement("img"); img.alt = ""; img.src = av.src; img.addEventListener("error", () => { circle.textContent = String(config.head[0]).charAt(0).toUpperCase(); img.remove(); }); circle.appendChild(img); }
      else circle.textContent = String(config.head[0]).charAt(0).toUpperCase();
      head.appendChild(circle);
      const text = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = config.head[0];
      text.appendChild(strong);
      if (config.head[1]) { const sub = document.createElement("span"); sub.textContent = config.head[1]; text.appendChild(sub); }
      head.appendChild(text);
      menu.appendChild(head);
    }
    (config.items || []).forEach(item => {
      if (item.divider) { const line = document.createElement("div"); line.className = "jv-menu-sep"; line.setAttribute("role", "separator"); menu.appendChild(line); return; }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "jv-menu-item" + (item.danger ? " is-danger" : "");
      button.setAttribute("role", "menuitem");
      button.dataset.menu = item.id || String(item.label).toLowerCase().replace(/[^a-z]+/g, "-");
      button.innerHTML = (MENU_ICONS[item.icon] || "") + "<span></span>";
      button.lastChild.textContent = item.label;
      button.addEventListener("click", () => { close(); item.onSelect && item.onSelect(); });
      menu.appendChild(button);
    });
    document.body.appendChild(menu);

    // under the circle, lined up with its right edge; kept inside the screen
    const box = trigger.getBoundingClientRect();
    const width = menu.offsetWidth, height = menu.offsetHeight;
    const left = Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8));
    const below = box.bottom + 8;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, box.top - height - 8) : below;
    menu.style.left = left + "px";
    menu.style.top = top + "px";

    trigger.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    if (focusFirst) { const first = rows()[0]; if (first) first.focus(); }
  }

  // If there is nothing to show (getConfig() gives null, e.g. nobody is signed in) the click is left alone for the page's own handler.
  // When the menu does handle the click it calls preventDefault(), so the page can check event.defaultPrevented.
  trigger.addEventListener("click", event => {
    if (menu) { event.preventDefault(); close(); return; }
    if (!getConfig()) return;
    event.preventDefault();
    open();
  });
  trigger.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" && !menu) { event.preventDefault(); open(true); }
  });
  return { open, close, isOpen: () => !!menu };
}

// The "Signing you out…" screen. It stays until the browser has moved to the home page.
function showSignOutVeil() {
  if (document.getElementById("jvSignOut")) return;
  if (!document.getElementById("jvSignOutCss")) {
    const css = document.createElement("style");
    css.id = "jvSignOutCss";
    css.textContent = `
.jv-so{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:24px;background:#fbf6ec;font-family:'DM Sans','Segoe UI',Arial,sans-serif;color:#4b3832;animation:jvSoIn .25s ease}
.jv-so-card{display:grid;justify-items:center;gap:10px;text-align:center}
.jv-so-mark{position:relative;width:96px;height:96px;display:grid;place-items:center;margin-bottom:8px}
.jv-so-mark img{width:56px;height:auto;animation:jvSoPulse 1.3s ease-in-out infinite}
.jv-so-mark i{position:absolute;inset:0;border-radius:50%;border:3.5px solid #eadcc3;border-top-color:#6f4e37;animation:jvSoSpin .9s linear infinite}
.jv-so h2{margin:0;font:800 1.35rem/1.25 'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#3f302a}
.jv-so p{margin:0;font-size:.95rem;color:#7a685b}
.jv-so-bar{width:min(240px,70vw);height:5px;margin-top:10px;border-radius:99px;background:#eadcc3;overflow:hidden}
.jv-so-bar b{display:block;height:100%;width:0;border-radius:inherit;background:#6f4e37;animation:jvSoBar ${SIGN_OUT_MS}ms linear forwards}
@keyframes jvSoSpin{to{transform:rotate(360deg)}}
@keyframes jvSoPulse{50%{transform:scale(.9);opacity:.8}}
@keyframes jvSoBar{to{width:100%}}
@keyframes jvSoIn{from{opacity:0}}
@media (prefers-reduced-motion:reduce){.jv-so,.jv-so-mark img,.jv-so-mark i{animation:none}}`;
    document.head.appendChild(css);
  }
  const veil = document.createElement("div");
  veil.id = "jvSignOut";
  veil.className = "jv-so";
  veil.setAttribute("role", "status");
  veil.setAttribute("aria-live", "polite");
  veil.innerHTML =
    `<div class="jv-so-card">
      <div class="jv-so-mark"><i aria-hidden="true"></i><img src="logo-mark.png" alt="" draggable="false"></div>
      <h2>Signing you out…</h2>
      <p>Thank you for visiting Café Juviru.</p>
      <div class="jv-so-bar" aria-hidden="true"><b></b></div>
    </div>`;
  [...document.body.children].forEach(el => { try { el.inert = true; } catch { /* very old browser */ } });   // nothing behind it can be reached
  document.body.appendChild(veil);
}

// Shows "Signing you out…" for 2.5 seconds (while the server ends the session), then opens the home page.
// `work` is what must happen before the session ends (the website saves the bag first); by default only signOut().
async function signOutAndGoHome(work) {
  SIGNING_OUT = true;
  showSignOutVeil();
  const started = Date.now();
  try { await (work ? work() : signOut()); } catch { /* signed out anyway or the page will find out */ }
  const left = SIGN_OUT_MS - (Date.now() - started);
  if (left > 0) await new Promise(done => setTimeout(done, left));
  location.replace(PAGES.home);
  return new Promise(() => { /* the browser is leaving this page */ });
}

// "Are you sure you want to sign out?" -> Cancel / Confirm sign out -> loading -> home page. Returns false if they pressed Cancel.
async function confirmSignOutAndGoHome(work) {
  const yes = await confirmDialog({ title: "Sign out", message: "Are you sure you want to sign out?", confirmText: "Confirm sign out", cancelText: "Cancel" });
  if (!yes) return false;
  return signOutAndGoHome(work);
}


// =====================================
// NOTIFICATIONS BELL: the same on every page, just to the RIGHT of the profile button.
// mountNotificationBell(profileButton, { box, dark, empty, onPick(notice), onFresh(newOnes) }) -> { refresh, setVisible }
// New ones stay highlighted (and counted on the red number) until "Mark all as read" is pressed.
// =====================================
function injectBellCss() {
  if (document.getElementById("jvBellCss")) return;
  const css = document.createElement("style");
  css.id = "jvBellCss";
  css.textContent = `
.jv-bell{position:relative;flex:0 0 auto;font-family:'DM Sans','Segoe UI',Arial,sans-serif}
.jv-bell[hidden],.jv-bell [hidden]{display:none!important}
.jv-bell-btn{position:relative;display:grid;place-items:center;width:44px;height:44px;margin:0;padding:0;border-radius:50%;border:1.5px solid #e6d6ba;background:#fff;color:#4b3832;cursor:pointer;transition:background .2s,border-color .2s}
.jv-bell-btn:hover,.jv-bell-btn[aria-expanded="true"]{background:#f5e6ca;border-color:#cdb48c}
.jv-bell-btn:focus-visible{outline:2px solid #6f4e37;outline-offset:2px}
.jv-bell.on-dark .jv-bell-btn{width:46px;height:46px;border-color:rgba(245,230,202,.4);background:transparent;color:#f5e6ca}
.jv-bell.on-dark .jv-bell-btn:hover,.jv-bell.on-dark .jv-bell-btn[aria-expanded="true"]{background:rgba(245,230,202,.14);border-color:rgba(245,230,202,.7)}
.jv-bell.on-dark .jv-bell-btn:focus-visible{outline-color:#f5e6ca}
.jv-bell-btn svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.jv-bell-btn b{position:absolute;top:-4px;right:-4px;box-sizing:border-box;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#c1403a;color:#fff;font:700 11px/20px 'DM Sans','Segoe UI',Arial,sans-serif;text-align:center}
.jv-bell-panel{position:absolute;right:0;top:calc(100% + 10px);z-index:2147481000;display:flex;flex-direction:column;box-sizing:border-box;width:min(380px,calc(100vw - 24px));max-height:min(70vh,520px);overflow:hidden;border:1px solid #e6d6ba;border-radius:20px;background:#fffdf7;color:#4b3832;text-align:left;text-transform:none;letter-spacing:normal;box-shadow:0 22px 55px rgba(40,28,21,.28)}
.jv-bell-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 12px 12px 18px;border-bottom:1px solid #e6d6ba}
.jv-bell-head h2{margin:0;padding:0;font:800 17px/1.2 'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;letter-spacing:0;color:#3f302a}
.jv-bell-x{width:38px;height:38px;margin:0;padding:0;border:0;border-radius:50%;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}
.jv-bell-x:hover{background:#f5e6ca}
.jv-bell-all{min-height:38px;margin:0 0 0 auto;padding:0 6px;border:0;background:none;color:#6f4e37;font:700 12.5px 'DM Sans','Segoe UI',Arial,sans-serif;text-decoration:underline;text-underline-offset:3px;white-space:nowrap;cursor:pointer}
.jv-bell-all:disabled{opacity:.45;text-decoration:none;cursor:default}
.jv-bell-all:focus-visible{outline:2px solid #6f4e37;outline-offset:2px}
.jv-bell-panel ul{list-style:none;margin:0;padding:8px;overflow:auto}
.jv-bell-panel li{margin:0;padding:0;border:0}
.jv-bell-panel li button{display:flex;gap:12px;box-sizing:border-box;width:100%;margin:0;padding:12px 10px;border:0;border-radius:14px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.jv-bell-panel li button:hover{background:#f5efe2}
.jv-bell-panel li.unread button{background:#fff1d6}
.jv-bell-icon{flex:0 0 auto;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#f5e6ca;font-size:17px;font-weight:800}
.jv-bell-text{min-width:0;font-size:13.5px;font-weight:600;line-height:1.45;overflow-wrap:anywhere}
.jv-bell-text small{display:block;margin-top:3px;font-size:11.5px;font-weight:500;color:#7d6753}
.jv-bell-panel li.jv-bell-empty{padding:26px 14px;text-align:center;font-size:13px;color:#7d6753}
.jv-bell-empty b{display:block;margin-bottom:4px;font-size:15px;color:#4b3832}
.dashboard-page .topbar{position:relative;z-index:30}
@media (max-width:520px){.jv-bell-panel{position:fixed;left:12px;right:12px;top:76px;width:auto;max-height:calc(100vh - 96px)}}`;
  document.head.appendChild(css);
}

function mountNotificationBell(anchor, { box = "", dark = false, empty = "Updates show up here.", onPick = null, onFresh = null } = {}) {
  injectBellCss();
  const wrap = document.createElement("div");
  wrap.className = "jv-bell" + (dark ? " on-dark" : "");
  wrap.innerHTML =
    `<button type="button" class="jv-bell-btn" aria-label="Notifications" aria-haspopup="true" aria-expanded="false">
       <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4l2-2Z"/><path d="M10 21h4"/></svg>
       <b hidden>0</b>
     </button>
     <div class="jv-bell-panel" role="dialog" aria-label="Notifications" hidden>
       <div class="jv-bell-head"><h2>Notifications</h2><button type="button" class="jv-bell-all" disabled>Mark all as read</button><button type="button" class="jv-bell-x" aria-label="Close notifications">×</button></div>
       <ul aria-live="polite"></ul>
     </div>`;
  anchor.after(wrap);

  const button = wrap.querySelector(".jv-bell-btn");
  const panel = wrap.querySelector(".jv-bell-panel");
  const badge = button.querySelector("b");
  const rows = wrap.querySelector("ul");
  const readAll = wrap.querySelector(".jv-bell-all");
  const query = box ? { box } : {};
  let list = [], unread = 0, topId = 0, ready = false;

  const icon = message => /cancel|taken off|could not|failed/i.test(message) ? "✕"
    : /is complete|was delivered|payment received/i.test(message) ? "✓"
    : /deliver|picked up|courier|rider/i.test(message) ? "🛵" : "☕";

  function render() {
    badge.hidden = unread === 0;
    badge.textContent = unread > 9 ? "9+" : unread;
    button.setAttribute("aria-label", unread ? `Notifications, ${unread} new` : "Notifications");
    readAll.disabled = unread === 0;
    rows.innerHTML = list.length
      ? list.map((n, i) => `<li class="${n.read ? "" : "unread"}"><button type="button" data-i="${i}">
            <span class="jv-bell-icon" aria-hidden="true">${icon(n.message)}</span>
            <span class="jv-bell-text">${escapeHTML(n.message)}<small>${escapeHTML(timeAgo(n.at))} · ${escapeHTML(clockTime(n.at))}</small></span>
          </button></li>`).join("")
      : `<li class="jv-bell-empty"><b>No notifications yet</b>${escapeHTML(empty)}</li>`;
  }

  async function refresh() {
    try {
      const data = await api("GET", "notifications", null, query);
      const fresh = ready ? data.notifications.filter(n => n.id > topId && !n.read) : [];
      list = data.notifications;
      unread = data.unread;
      topId = Math.max(topId, ...data.notifications.map(n => n.id));
      ready = true;
      render();
      if (fresh.length && onFresh) onFresh(fresh);
    } catch { /* the bell is a convenience: the page works without it */ }
  }

  function toggle(open) {
    const show = typeof open === "boolean" ? open : panel.hidden;
    if (show === !panel.hidden) return;
    panel.hidden = !show;
    button.setAttribute("aria-expanded", String(show));
    if (show) refresh();
  }

  readAll.addEventListener("click", async () => {
    readAll.disabled = true;
    try {
      await api("POST", "notifications/read", query);
      list = list.map(n => ({ ...n, read: true }));
      unread = 0;
    } catch { /* still unread: the button works again */ }
    render();
  });
  button.addEventListener("click", () => toggle());
  wrap.querySelector(".jv-bell-x").addEventListener("click", () => { toggle(false); button.focus(); });
  rows.addEventListener("click", event => {
    const row = event.target.closest("[data-i]");
    if (!row) return;
    const notice = list[Number(row.dataset.i)];
    toggle(false);
    if (onPick && notice) onPick(notice);
  });
  document.addEventListener("pointerdown", event => { if (!wrap.contains(event.target)) toggle(false); });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || panel.hidden) return;
    event.stopImmediatePropagation();           // Esc closes only the list, not a window behind it
    toggle(false);
    button.focus();
  }, true);

  render();
  refresh();
  return { refresh, setVisible(visible) { wrap.hidden = !visible; if (!visible) toggle(false); } };
}

// =====================================
// PROFILE PANEL (the "Profile" item of the account menu): covers the FULL SCREEN and only shows the details.
// Changing them happens under Settings, so the panel ends with an "Edit in Settings" button.
// openProfilePanel({ avatar: { src }, name, role, rows: [["Phone", "0917…"], …], onEdit })
// =====================================
function injectProfilePanelCss() {
  if (document.getElementById("jvProfileCss")) return;
  const css = document.createElement("style");
  css.id = "jvProfileCss";
  css.textContent = `
.jv-pp{position:fixed;inset:0;z-index:2147481500;font-family:'DM Sans','Segoe UI',Arial,sans-serif;color:#4b3832}
.jv-pp-scrim{position:absolute;inset:0;background:rgba(43,30,24,.38);animation:jvPpFade .2s ease}
.jv-pp-panel{position:absolute;top:0;right:0;bottom:0;left:0;display:flex;flex-direction:column;padding:0 max(0px,calc((100% - 720px)/2));overflow-y:auto;background:#fffdf7;animation:jvPpIn .24s cubic-bezier(.2,.8,.2,1)}
.jv-pp-top{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 12px}
.jv-pp-top h2{margin:0;font:800 1.15rem/1.2 'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#3f302a}
.jv-pp-x{width:40px;height:40px;border:0;border-radius:50%;background:none;color:#4b3832;font-size:26px;line-height:1;cursor:pointer}
.jv-pp-x:hover,.jv-pp-x:focus-visible{background:#f5e6ca;outline:none}
.jv-pp-who{display:flex;align-items:center;gap:14px;padding:6px 18px 18px;border-bottom:1px solid #efe4d0}
.jv-pp-av{flex:0 0 auto;display:grid;place-items:center;width:112px;height:112px;aspect-ratio:1;border-radius:50%;overflow:hidden;background:#e9dcc6;color:#6f4e37;font:800 28px 'DM Sans','Segoe UI',Arial,sans-serif}
.jv-pp-av img{width:112px;height:112px;object-fit:cover;object-position:50% 25%;display:block}
.jv-pp-who strong{display:block;font:800 1.1rem/1.25 'Plus Jakarta Sans','Segoe UI',Arial,sans-serif;color:#3f302a;overflow-wrap:anywhere}
.jv-pp-who>div>span{display:block;margin-top:3px;font-size:.85rem;color:#8a7a6e}
.jv-pp-list{flex:1 0 auto;margin:0;padding:6px 18px}
.jv-pp-list div{padding:11px 0;border-bottom:1px solid #f1e9d9}
.jv-pp-list dt{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#96775d}
.jv-pp-list dd{margin:3px 0 0;font-size:.95rem;font-weight:600;color:#3f302a;overflow-wrap:anywhere}
.jv-pp-list dd.is-empty{font-weight:500;color:#a99a8c;font-style:italic}
.jv-pp-foot{padding:14px 18px 18px;border-top:1px solid #efe4d0}
.jv-pp-edit{width:100%;min-height:46px;border:0;border-radius:12px;background:#4b3832;color:#fff;font:700 .95rem 'DM Sans','Segoe UI',Arial,sans-serif;cursor:pointer}
.jv-pp-edit:hover,.jv-pp-edit:focus-visible{background:#6f4e37;outline:none}
@keyframes jvPpIn{from{transform:translateX(100%)}}
@keyframes jvPpFade{from{opacity:0}}
@media (prefers-reduced-motion:reduce){.jv-pp-panel,.jv-pp-scrim{animation:none}}`;
  document.head.appendChild(css);
}

function closeProfilePanel() {
  const root = document.getElementById("jvProfile");
  if (!root) return;
  const back = root._opener;
  root._cleanup && root._cleanup();
  root.remove();
  [...document.body.children].forEach(el => { try { el.inert = false; } catch { /* very old browser */ } });
  if (back && back.focus) { try { back.focus(); } catch { /* gone */ } }
}

function openProfilePanel({ avatar = {}, name = "", role = "", rows = [], onEdit = null, editLabel = "Edit in Settings" } = {}) {
  injectProfilePanelCss();
  closeProfilePanel();
  const root = document.createElement("div");
  root.id = "jvProfile";
  root.className = "jv-pp";
  root._opener = document.activeElement;
  root.innerHTML =
    `<div class="jv-pp-scrim" data-pp-close></div>
     <aside class="jv-pp-panel" role="dialog" aria-modal="true" aria-label="Profile">
       <header class="jv-pp-top"><h2>Profile</h2><button type="button" class="jv-pp-x" data-pp-close aria-label="Close profile">×</button></header>
       <div class="jv-pp-who"><span class="jv-pp-av" aria-hidden="true"></span><div><strong></strong><span></span></div></div>
       <dl class="jv-pp-list"></dl>
       <footer class="jv-pp-foot"><button type="button" class="jv-pp-edit"></button></footer>
     </aside>`;
  const av = root.querySelector(".jv-pp-av");
  if (avatar && avatar.src) {
    const img = document.createElement("img");
    img.alt = "";
    img.src = avatar.src;
    img.addEventListener("error", () => { img.remove(); av.textContent = String(name).charAt(0).toUpperCase(); });
    av.appendChild(img);
  } else av.textContent = String(name).charAt(0).toUpperCase();
  root.querySelector(".jv-pp-who strong").textContent = name;
  root.querySelector(".jv-pp-who span:last-child").textContent = role;
  const list = root.querySelector(".jv-pp-list");
  rows.forEach(([label, value]) => {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = label;
    const text = value == null ? "" : String(value).trim();
    dd.textContent = text || "Not added yet";
    if (!text) dd.className = "is-empty";
    wrap.append(dt, dd);
    list.appendChild(wrap);
  });
  const edit = root.querySelector(".jv-pp-edit");
  edit.textContent = editLabel;
  if (onEdit) edit.addEventListener("click", () => { closeProfilePanel(); onEdit(); });
  else root.querySelector(".jv-pp-foot").remove();

  const onKey = event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeProfilePanel(); return; }
    if (event.key !== "Tab") return;
    const focusable = [...root.querySelectorAll("button")];
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  root.addEventListener("click", event => { if (event.target.closest("[data-pp-close]")) closeProfilePanel(); });
  document.addEventListener("keydown", onKey, true);
  root._cleanup = () => document.removeEventListener("keydown", onKey, true);

  [...document.body.children].forEach(el => { try { el.inert = true; } catch { /* very old browser */ } });   // nothing behind it can be reached
  document.body.appendChild(root);
  root.querySelector(".jv-pp-x").focus();
  return root;
}

// =====================================
// PASSWORD FIELDS: the same "Show" / "Hide" word on every page.
// Edge puts its own eye icon inside every password box, so that one is switched off here and each password field gets the word
// "Show" instead (it turns into "Hide" while the password is visible). The sign-in page already has its own button and is skipped.
// =====================================
function injectPasswordCss() {
  if (document.getElementById("jvPwCss")) return;
  const css = document.createElement("style");
  css.id = "jvPwCss";
  css.textContent = `
input::-ms-reveal,input::-ms-clear{display:none!important}
.jv-pw{position:relative;display:block;width:100%}
.jv-pw>input{width:100%;box-sizing:border-box;padding-right:64px!important}
.jv-pw-toggle{position:absolute;right:6px;top:50%;transform:translateY(-50%);padding:8px;border:0;border-radius:8px;background:none;color:#6f4e37;font:700 11px/1 'DM Sans','Segoe UI',Arial,sans-serif;cursor:pointer}
.jv-pw-toggle:hover{text-decoration:underline}
.jv-pw-toggle:focus-visible{outline:2px solid #6f4e37;outline-offset:1px}`;
  document.head.appendChild(css);
}

function enhancePasswordFields(root = document) {
  injectPasswordCss();
  root.querySelectorAll('input[type="password"]').forEach(input => {
    if (input.dataset.pwDone || input.hasAttribute("data-no-toggle") || input.closest(".password-wrap")) return;
    input.dataset.pwDone = "1";
    const hadFocus = document.activeElement === input;
    const wrap = document.createElement("span");
    wrap.className = "jv-pw";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "jv-pw-toggle";
    toggle.textContent = "Show";
    toggle.setAttribute("aria-pressed", "false");
    toggle.setAttribute("aria-label", "Show password");
    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.textContent = show ? "Hide" : "Show";
      toggle.setAttribute("aria-pressed", String(show));
      toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
      input.focus();
    });
    wrap.appendChild(toggle);
    if (hadFocus) input.focus();
  });
}

(function startPasswordFields() {
  const run = () => {
    enhancePasswordFields(document);
    let queued = false;
    new MutationObserver(() => {                                  // pages and dialogs that draw their forms later (the courier page, Add courier…)
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; enhancePasswordFields(document); });
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
})();
