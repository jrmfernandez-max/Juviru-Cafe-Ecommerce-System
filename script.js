// =====================================
// JUVIRU CAFÉ - WEBSITE FUNCTIONALITY
// (needs shared.js loaded first: the server connection, products, orders, accounts, helpers)
// Signing in/up lives on login.html (ONE login for customers, staff and couriers).
// =====================================

// Visitors whose device asks for reduced motion get a calmer site (no flying bag icon, no auto-playing intro).
// Set this to false only if you really want every animation for everyone.
const RESPECT_REDUCED_MOTION = true;
const reduceMotion = RESPECT_REDUCED_MOTION && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (reduceMotion) document.documentElement.classList.add("respect-motion");

// ---------- state ----------

let products = getProducts();
const cart = new Map();            // the bag (see "cart" below for where it is saved)

let activeFilter = "all";
let searchTerm = "";
let currentView = "bag";
let currentOrderNumber = null;
let newRowId = null;
let quickId = null;
let quickQty = 1;
let toastTimer;

// ---------- elements ----------

const cartDrawer = $("#cartDrawer");
const overlay = $("#overlay");
const cartItems = $("#cartItems");
const cartCount = $("#cartCount");
const cartButton = $("#cartButton");
const subtotal = $("#subtotal");
const bagCount = $("#bagCount");
const toast = $("#toast");
const grid = $("#productGrid");
const filterList = $("#filterList");
const accountButton = $("#accountButton");
const accountModal = $("#accountModal");
const productModal = $("#productModal");

// (broken product pictures are handled once for every page in shared.js: photo -> backup photo -> drawing -> placeholder)

// ---------- scroll reveal ----------

// Replays in BOTH directions: slides in from below when you scroll down,
// from above when you scroll back up. Leaves again when out of view.
const revealObserver = "IntersectionObserver" in window
  ? new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const el = entry.target;

        if (entry.isIntersecting) {
          el.classList.add("in");
          el.classList.remove("above");
        } else {
          el.classList.remove("in");
          el.classList.toggle("above", entry.boundingClientRect.top < 0);
        }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -6% 0px" })
  : null;

function reveal(element) {
  if (revealObserver) revealObserver.observe(element);
  else element.classList.add("in");
}

$$("[data-reveal]").forEach(reveal);

// ---------- toast ----------

// kind: "success" (green check), "warn" (amber !) or nothing (plain)
function showToast(message, kind = "") {
  toast.textContent = message;
  toast.classList.toggle("success", kind === "success");
  toast.classList.toggle("warn", kind === "warn");
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

// ---------- panels (drawer + modals) ----------
// Keyboard users get the same experience as mouse users: focus moves into the panel when it opens,
// Tab stays inside it, Esc closes it, and focus goes back to the button that opened it.

let lastFocus = null;                 // the element to return to when the panel closes
const panelEls = () => [cartDrawer, ...$$(".modal")];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function lockScroll() {
  document.body.classList.toggle(
    "no-scroll",
    !!$(".cart-drawer.open, .modal.open")
  );
}

const orderMaps = new Map();   // order number -> { host, handle }: the live delivery maps (see syncOrderMaps)

// Closed panels are hidden from screen readers and can't be tabbed to (inert).
function syncPanels() {
  panelEls().forEach(panel => {
    const open = panel.classList.contains("open");
    panel.setAttribute("aria-hidden", String(!open));
    panel.inert = !open;
  });
  // the page behind an open panel can't be tabbed to either
  const anyOpen = panelEls().some(panel => panel.classList.contains("open"));
  ["siteHeader", "main"].forEach(id => { const el = document.getElementById(id); if (el) el.inert = anyOpen; });
  const footer = $(".footer");
  if (footer) footer.inert = anyOpen;
  syncOrderMaps();                                  // a live map only runs while its panel is open and showing
}

function focusPanel(panel) {
  // wait a frame so the panel is visible, then put focus on its first control (or the panel itself)
  // (a browser ignores focus() while the panel is still hidden in its fade-in, so we try again a moment later)
  const move = () => {
    if (!panel.classList.contains("open") || panel.contains(document.activeElement)) return;
    const target = $(FOCUSABLE, panel.querySelector(".drawer-view.active") || panel) || panel;
    if (target) { if (!target.hasAttribute("tabindex") && target === panel) panel.tabIndex = -1; target.focus({ preventScroll: true }); }
  };
  requestAnimationFrame(move);
  setTimeout(move, 120);
}

function closePanels() {
  if (typeof stopPayChecking === "function") stopPayChecking();
  cartDrawer.classList.remove("open");
  $$(".modal").forEach(modal => modal.classList.remove("open"));
  overlay.classList.remove("open");
  lockScroll();
  syncPanels();
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  lastFocus = null;
}

function rememberFocus() {
  if (!panelEls().some(panel => panel.classList.contains("open"))) lastFocus = document.activeElement;
}

function openModal(id) {
  rememberFocus();
  cartDrawer.classList.remove("open");
  $$(".modal").forEach(modal => modal.classList.toggle("open", modal.id === id));
  overlay.classList.add("open");
  lockScroll();
  syncPanels();
  focusPanel(document.getElementById(id));
}

function openCart(view = "bag") {
  rememberFocus();
  $$(".modal").forEach(modal => modal.classList.remove("open"));
  cartDrawer.classList.add("open");
  overlay.classList.add("open");
  setView(view);
  lockScroll();
  syncPanels();
  focusPanel(cartDrawer);
}

// Tab / Shift+Tab loop inside the open panel
document.addEventListener("keydown", event => {
  if (event.key !== "Tab") return;
  const panel = panelEls().find(entry => entry.classList.contains("open"));
  if (!panel) return;

  const items = $$(FOCUSABLE, panel).filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) { event.preventDefault(); return; }

  const first = items[0], last = items[items.length - 1];
  if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
});

syncPanels();

document.addEventListener("click", event => {
  const go = event.target.closest("[data-go-filter]");
  if (go) {
    activeFilter = go.dataset.goFilter;
    searchTerm = "";
    $("#menuSearch").value = "";
    renderFilters();
    swapMenu();
  }

  const goto = event.target.closest("[data-goto]");
  const close = event.target.closest("[data-close]");

  if (close) closePanels();

  if (goto) {
    const target = $(goto.dataset.goto);
    if (target) setTimeout(() => target.scrollIntoView({ behavior: "smooth" }), 80);
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closePanels();
});

// ---------- drawer steps ----------

const VIEW_ORDER = ["bag", "checkout", "done"];

const EYEBROWS = {
  bag: "YOUR LITTLE COLLECTION",
  checkout: "ALMOST THERE",
  done: "ORDER CONFIRMED"
};

function setView(name) {
  currentView = name;
  const index = VIEW_ORDER.indexOf(name);

  $$(".drawer-view").forEach(view =>
    view.classList.toggle("active", view.dataset.view === name)
  );
  $$("[data-title]").forEach(title => {
    title.hidden = title.dataset.title !== name;
  });
  $$("#steps li").forEach((step, i) => {
    const finished = i < index || (name === "done" && i === index);
    step.classList.toggle("done", finished);
    step.classList.toggle("current", !finished && i === index);
  });

  $("#backToBag").hidden = name !== "checkout";
  $("#drawerEyebrow").textContent = EYEBROWS[name];
}

$("#backToBag").addEventListener("click", () => setView("bag"));

// ---------- menu ----------

function visibleProducts() {
  const term = searchTerm.trim().toLowerCase();

  return products.filter(product => {
    const inCategory = activeFilter === "all" || product.category === activeFilter;
    const matches = !term || (product.name + " " + product.desc).toLowerCase().includes(term);
    return inCategory && matches;
  });
}

function renderFilters() {
  const present = new Set(products.map(product => product.category));
  const categories = Object.keys(CATEGORY_LABELS).filter(key => present.has(key));

  if (activeFilter !== "all" && !categories.includes(activeFilter)) {
    activeFilter = "all";
  }

  filterList.innerHTML =
    `<button class="filter ${activeFilter === "all" ? "active" : ""}" data-filter="all" aria-pressed="${activeFilter === "all"}">All items</button>` +
    categories.map(key => `
      <button class="filter ${activeFilter === key ? "active" : ""}" data-filter="${key}" aria-pressed="${activeFilter === key}">
        ${CATEGORY_LABELS[key]}
      </button>
    `).join("");
}

function productCard(product, index) {
  const soldOut = !product.available;

  return `
    <article class="product-card ${soldOut ? "sold-out" : ""}"
      data-id="${escapeHTML(product.id)}" style="--i:${index}">
      <button type="button" class="card-hit" data-open="${escapeHTML(product.id)}" aria-label="View ${escapeHTML(product.name)}, ${money(product.price)}${soldOut ? ", sold out" : ""}"></button>

      <div class="product-image">
        <img src="${escapeHTML(product.image)}" alt="" loading="lazy" decoding="async">
        ${soldOut
          ? '<span class="tag tag-out">SOLD OUT</span>'
          : product.tag ? `<span class="tag">${escapeHTML(product.tag.toUpperCase())}</span>` : ""}
        <button type="button" class="add-button" aria-label="Add ${escapeHTML(product.name)} to bag"
          ${soldOut ? "disabled" : ""}>+</button>
      </div>

      <div class="product-details">
        <div>
          <h3>${escapeHTML(product.name)}</h3>
          <p>${escapeHTML(product.desc)}</p>
        </div>
        <strong>${money(product.price)}</strong>
      </div>
    </article>
  `;
}

function renderMenu() {
  const list = visibleProducts();
  $("#menuCount").textContent = list.length;

  if (!products.length) {
    // The menu table is empty (fresh database) - say so, instead of showing a blank page.
    grid.innerHTML = `
      <div class="menu-empty">
        <strong>Our menu is being set up.</strong><br>
        Please check back in a little while.
        ${getSession() && getSession().role === "admin"
          ? '<br><a class="ghost-btn" href="dashboard.html#products">Open the dashboard to add items</a>' : ""}
      </div>`;
    return;
  }

  if (!list.length) {
    grid.innerHTML = `
      <div class="menu-empty">
        Nothing matches that just yet.<br>
        <button class="ghost-btn reset-filters">Show the full menu</button>
      </div>`;
    return;
  }

  grid.innerHTML = list.map(productCard).join("");
  $$(".product-card", grid).forEach(reveal);
}

function swapMenu() {
  if (reduceMotion) {
    renderMenu();
    return;
  }

  grid.classList.add("swapping");
  setTimeout(() => {
    renderMenu();
    grid.classList.remove("swapping");
  }, 180);
}

// ---------- best sellers (pulled live from the product list) ----------

const FEATURED_IDS = ["juviru-latte", "matcha-cloud", "butter-croissant"];
const featuredGrid = $("#featuredGrid");

function renderFeatured() {
  if (!featuredGrid) return;

  const bestSellers = $("#bestsellers");
  if (bestSellers) bestSellers.hidden = !products.some(product => product.available);

  const available = products.filter(product => product.available);
  const picks = FEATURED_IDS
    .map(id => available.find(product => product.id === id))
    .filter(Boolean);

  // if the admin removed one, fill the gap so there are always three
  for (const product of available) {
    if (picks.length >= 3) break;
    if (!picks.includes(product)) picks.push(product);
  }

  featuredGrid.innerHTML = picks.map((product, i) => `
    <article class="promo" data-id="${escapeHTML(product.id)}" data-reveal style="--i:${i}">
      <button type="button" class="card-hit" data-open="${escapeHTML(product.id)}" aria-label="View ${escapeHTML(product.name)}, ${money(product.price)}"></button>
      <div class="promo-img">
        <img src="${escapeHTML(product.image)}" alt="" loading="lazy" decoding="async">
        <span class="tag">BEST SELLER</span>
      </div>
      <div class="promo-body">
        <h3>${escapeHTML(product.name)}</h3>
        <p>${escapeHTML(product.desc)}</p>
        <div class="promo-foot">
          <strong>${money(product.price)}</strong>
          <button type="button" class="btn btn-solid btn-sm" data-add="${escapeHTML(product.id)}">Add to bag +</button>
        </div>
      </div>
    </article>
  `).join("");

  $$(".promo", featuredGrid).forEach(reveal);
}

if (featuredGrid) {
  featuredGrid.addEventListener("click", event => {
    const card = event.target.closest(".promo");
    if (!card) return;

    const add = event.target.closest("[data-add]");
    if (add) {
      addToCart(add.dataset.add, 1, $("img", card));
      return;
    }
    openProduct(card.dataset.id);
  });

}

filterList.addEventListener("click", event => {
  const button = event.target.closest(".filter");
  if (!button || button.dataset.filter === activeFilter) return;

  activeFilter = button.dataset.filter;
  $$(".filter", filterList).forEach(filter => {
    filter.classList.toggle("active", filter === button);
    filter.setAttribute("aria-pressed", String(filter === button));
  });
  swapMenu();
});

let searchTimer;
$("#menuSearch").addEventListener("input", event => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchTerm = event.target.value;
    swapMenu();
  }, 200);
});

grid.addEventListener("click", event => {
  if (event.target.closest(".reset-filters")) {
    activeFilter = "all";
    searchTerm = "";
    $("#menuSearch").value = "";
    renderFilters();
    swapMenu();
    return;
  }

  const card = event.target.closest(".product-card");
  if (!card) return;

  const addButton = event.target.closest(".add-button");

  if (addButton) {
    if (addButton.disabled) return;
    addToCart(card.dataset.id, 1, $("img", card));
    addButton.classList.add("added");
    addButton.textContent = "✓";
    setTimeout(() => {
      addButton.classList.remove("added");
      addButton.textContent = "+";
    }, 900);
    return;
  }

  openProduct(card.dataset.id);
});


// ---------- product quick view ----------

function openProduct(id) {
  const product = products.find(item => item.id === id);
  if (!product) return;

  quickId = id;
  quickQty = 1;

  productModal.innerHTML = `
    <button class="close-btn modal-close" data-close aria-label="Close">×</button>
    <div class="pm-grid">
      <div class="pm-image">
        <img src="${escapeHTML(product.image)}" alt="${escapeHTML(product.name)}" decoding="async">
      </div>
      <div class="pm-info">
        <span class="eyebrow">${escapeHTML(CATEGORY_LABELS[product.category].toUpperCase())}</span>
        <h2>${escapeHTML(product.name)}</h2>
        <p class="pm-price">${money(product.price)}</p>
        <p class="pm-desc">${escapeHTML(product.desc) || "Made fresh for you, every time."}</p>

        ${product.available ? `
          <div class="qty" aria-label="Quantity">
            <button type="button" data-q="minus" aria-label="Less">−</button>
            <span id="quickQty" aria-live="polite">1</span>
            <button type="button" data-q="plus" aria-label="More">+</button>
          </div>
          <button class="checkout-btn" id="quickAdd">Add to bag · ${money(product.price)}</button>
        ` : `<p class="pm-desc"><strong>Sold out for now.</strong> Please check back soon.</p>`}
      </div>
    </div>
  `;

  openModal("productModal");
}

productModal.addEventListener("click", event => {
  const product = products.find(item => item.id === quickId);
  if (!product) return;

  const qtyButton = event.target.closest("[data-q]");

  if (qtyButton) {
    quickQty = Math.min(20, Math.max(1, quickQty + (qtyButton.dataset.q === "plus" ? 1 : -1)));
    $("#quickQty").textContent = quickQty;
    $("#quickAdd").textContent = `Add to bag · ${money(product.price * quickQty)}`;
    return;
  }

  if (event.target.closest("#quickAdd")) {
    const picture = $(".pm-image img", productModal);
    addToCart(quickId, quickQty, picture);
    closePanels();
  }
});

// ---------- cart ----------

// WHERE THE BAG LIVES
//  - a signed-in customer: on the server, under THEIR account (table "carts"). Another account on the same computer
//    never sees it, and the screen is emptied when they sign out (the saved bag is there again at their next sign-in).
//  - a guest: only in this browser TAB (sessionStorage) until they sign in; then it is merged into their saved bag.
// The old single shared bag in localStorage ("juviruCart") and the old shared delivery details were one bag / one address for
// EVERY account of the browser. They are deleted here, never copied into an account.
try { localStorage.removeItem(KEYS.cart); localStorage.removeItem(KEYS.delivery); } catch { /* blocked storage: nothing to remove */ }

const bagSnapshot = () => Object.fromEntries([...cart].map(([id, item]) => [id, item.quantity]));
let bagLoaded = false;          // customer: the saved bag was downloaded (until then nothing is saved, so an empty screen can never wipe it)
let bagSaved = "";              // the last bag the server confirmed (as text), so a bag that did not change is not sent again
let bagTimer = 0;
let bagQueue = Promise.resolve();

function readGuestBag() {
  try { return JSON.parse(sessionGet(KEYS.guestCart) || "{}") || {}; } catch { return {}; }
}

// { "product-id": quantity } -> the bag on screen, with the name, price and picture of the CURRENT menu
function hydrateBag(items) {
  for (const [id, quantity] of Object.entries(items || {})) {
    const product = products.find(entry => entry.id === id);
    const amount = Math.min(20, Math.max(0, Math.floor(Number(quantity) || 0)));
    if (!product || !amount) continue;
    cart.set(id, { id, name: product.name, price: product.price, image: product.image, quantity: amount });
  }
}

function saveCart() {
  const text = JSON.stringify(bagSnapshot());
  if (!getCustomer()) { sessionSet(KEYS.guestCart, text); return; }
  if (!bagLoaded || text === bagSaved) return;
  clearTimeout(bagTimer);
  bagTimer = setTimeout(flushBag, 250);          // one save for a quick run of +/- clicks, not one per click
}

// Sends the bag to the server now (one at a time and in order, so an older save can never overwrite a newer one).
function flushBag() {
  clearTimeout(bagTimer);
  bagTimer = 0;
  bagQueue = bagQueue.then(async () => {
    if (!getCustomer() || !bagLoaded) return;
    const text = JSON.stringify(bagSnapshot());
    if (text === bagSaved) return;
    try {
      await api("POST", "cart", { items: JSON.parse(text) });
      bagSaved = text;
    } catch { /* offline or signed out: the next change tries again */ }
  });
  return bagQueue;
}

// Signed in: download the account's saved bag and merge in whatever this tab already had (a guest's bag from before signing in).
async function loadBag() {
  if (!getCustomer()) return;
  for (let attempt = 0; attempt < 3 && !bagLoaded; attempt++) {
    try {
      const saved = (await api("GET", "cart")).items || {};
      const merged = { ...saved };
      for (const [id, item] of cart) merged[id] = Math.min(20, (merged[id] || 0) + item.quantity);
      cart.clear();
      hydrateBag(merged);
      sessionRemove(KEYS.guestCart);
      bagSaved = JSON.stringify(saved);
      bagLoaded = true;
      renderCart();
    } catch (error) {
      if (error && error.status === 401) return;
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
  }
}
hydrateBag(readGuestBag());                       // a guest's bag, or the bag a guest filled in before signing in
const bagReady = loadBag();
window.addEventListener("online", () => { if (getCustomer() && !bagLoaded) loadBag(); });

// leaving the page with an unsaved change: send it anyway (keepalive lets the request finish after the page is gone)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || !bagTimer || !getCustomer() || !bagLoaded) return;
  clearTimeout(bagTimer);
  bagTimer = 0;
  try {
    fetch(`${API_URL}?r=cart`, { method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "Content-Type": "application/json", "X-CSRF-Token": Store.csrf }, body: JSON.stringify({ items: bagSnapshot() }) }).catch(() => {});
    bagSaved = JSON.stringify(bagSnapshot());
  } catch { /* the next visit loads the last saved bag */ }
});

// The bag on screen is emptied (the account keeps its saved copy on the server).
function forgetBag() {
  clearTimeout(bagTimer);
  bagTimer = 0;
  cart.clear();
  bagLoaded = false;
  bagSaved = "";
  sessionRemove(KEYS.guestCart);
  renderCart();
}

// "Are you sure you want to sign out?" -> Cancel / Confirm sign out. The bag is saved first, then the screen is cleared.
async function signOutWithConfirm() {
  const yes = await confirmDialog({
    title: "Sign out",
    message: "Are you sure you want to sign out?",
    confirmText: "Confirm sign out",
    cancelText: "Cancel"
  });
  if (!yes) return false;
  await flushBag();
  await signOut();
  forgetBag();
  return true;
}

function bumpCart() {
  cartCount.classList.remove("bump");
  void cartCount.offsetWidth;
  cartCount.classList.add("bump");
}

function flyToBag(source) {
  if (reduceMotion || !source) return;

  const from = source.getBoundingClientRect();
  const to = cartButton.getBoundingClientRect();
  if (!from.width) return;

  const clone = document.createElement("img");
  clone.src = source.src;
  clone.className = "fly";
  Object.assign(clone.style, {
    left: from.left + "px",
    top: from.top + "px",
    width: from.width + "px",
    height: from.height + "px"
  });
  document.body.appendChild(clone);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);

  clone.animate([
    { transform: "translate(0,0) scale(1)", opacity: 1, borderRadius: "4px" },
    { transform: `translate(${dx * 0.6}px, ${dy * 0.4 - 60}px) scale(.45)`, opacity: .9, borderRadius: "50%", offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.08)`, opacity: .2, borderRadius: "50%" }
  ], { duration: 750, easing: "cubic-bezier(.5,0,.3,1)" }).onfinish = () => {
    clone.remove();
    bumpCart();
  };
}

function addToCart(id, quantity = 1, sourceImage = null) {
  const product = products.find(item => item.id === id);
  if (!product) return;

  if (!product.available) {
    showToast("Sorry, that one is sold out right now.", "warn");
    return;
  }

  const existing = cart.get(id);
  if (!existing) newRowId = id;

  if (existing && existing.quantity >= 20) showToast("20 is the most you can order of one item.", "warn");

  cart.set(id, {
    id,
    name: product.name,
    price: product.price,
    image: product.image,
    quantity: Math.min(20, (existing ? existing.quantity : 0) + quantity)
  });

  renderCart();
  bumpCart();
  flyToBag(sourceImage);
  showToast(`${product.name} added to your bag`, "success");
}

function changeQuantity(id, amount) {
  const item = cart.get(id);
  if (!item) return;

  if (amount > 0 && item.quantity >= 20) showToast("20 is the most you can order of one item.", "warn");
  item.quantity = Math.min(20, item.quantity + amount);
  if (item.quantity <= 0) cart.delete(id);

  renderCart();
}

function removeItem(id) {
  const row = $(`.cart-row[data-id="${CSS.escape(id)}"]`, cartItems);

  if (row && !reduceMotion) {
    row.classList.add("leaving");
    setTimeout(() => {
      cart.delete(id);
      renderCart();
    }, 260);
  } else {
    cart.delete(id);
    renderCart();
  }
}

function cartTotals() {
  const items = [...cart.values()];
  return {
    items,
    quantity: items.reduce((sum, item) => sum + item.quantity, 0),
    price: items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  };
}

let bagNotices = [];            // what changed in the bag since the customer last looked

function renderCart() {
  // keep the bag in sync with the latest menu (price changes, sold out, deleted) - and SAY SO
  // (before, items just vanished and prices changed silently)
  for (const [id, item] of cart) {
    const product = products.find(entry => entry.id === id);
    if (!product || !product.available) {
      cart.delete(id);
      bagNotices.push(`${item.name} is no longer available, so it was taken out of your bag.`);
      continue;
    }
    if (Number(item.price) !== Number(product.price)) {
      bagNotices.push(`${product.name} is now ${money(product.price)} (was ${money(item.price)}).`);
    }
    item.name = product.name;
    item.price = product.price;
    item.image = product.image;
  }
  bagNotices = [...new Set(bagNotices)].slice(-4);
  if (bagNotices.length) showToast(bagNotices[bagNotices.length - 1], "warn");

  const { items, quantity, price } = cartTotals();

  cartCount.textContent = quantity;
  bagCount.textContent = `(${quantity})`;
  subtotal.textContent = money(price);
  $("#checkoutButton").disabled = items.length === 0;

  const notice = bagNotices.length
    ? `<div class="bag-notice" role="status">${bagNotices.map(text => `<p>${escapeHTML(text)}</p>`).join("")}
         <button type="button" class="link-btn" data-dismiss-notice>Got it</button></div>`
    : "";

  if (!items.length) {
    cartItems.innerHTML = notice + `
      <div class="empty-cart">
        Your bag is currently empty.<br>
        Find something lovely from our menu.
        <button class="ghost-btn" data-close data-goto="#menu">Browse the menu</button>
      </div>`;
    if (currentView === "checkout") setView("bag");
  } else {
    cartItems.innerHTML = notice + items.map(item => `
      <div class="cart-row ${item.id === newRowId ? "is-new" : ""}" data-id="${escapeHTML(item.id)}">
        <img src="${escapeHTML(item.image)}" alt="" decoding="async">

        <div>
          <h4>${escapeHTML(item.name)}</h4>
          <p>${money(item.price)} each</p>

          <div class="quantity-controls">
            <button type="button" data-action="minus" data-id="${escapeHTML(item.id)}" aria-label="One less ${escapeHTML(item.name)}">−</button>
            <span aria-live="polite">${item.quantity}</span>
            <button type="button" data-action="plus" data-id="${escapeHTML(item.id)}" aria-label="One more ${escapeHTML(item.name)}">+</button>
            <button type="button" class="remove-btn" data-action="remove" data-id="${escapeHTML(item.id)}" aria-label="Remove ${escapeHTML(item.name)} from the bag">Remove</button>
          </div>
        </div>

        <strong>${money(item.price * item.quantity)}</strong>
      </div>
    `).join("");
  }

  newRowId = null;
  saveCart();
  if (currentView === "checkout") renderCheckoutSummary();
}

cartItems.addEventListener("click", event => {
  if (event.target.closest("[data-dismiss-notice]")) {
    bagNotices = [];
    renderCart();
    return;
  }

  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const { action, id } = button.dataset;
  const item = cart.get(id);

  if (action === "remove" || (action === "minus" && item && item.quantity === 1)) {
    removeItem(id);
  } else {
    changeQuantity(id, action === "plus" ? 1 : -1);
  }
});

cartButton.addEventListener("click", () => openCart("bag"));

// ---------- order flow: bag → (sign in) → details → done ----------

// "Delivery", "Pick up" or "Dine in" (whatever is ticked in the checkout form)
function checkoutType() {
  const picked = $("#checkoutForm input[name=type]:checked");
  return picked ? picked.value : "Delivery";
}

function checkoutTotals() {
  const { items, price } = cartTotals();
  const fee = checkoutType() === "Delivery" ? deliveryFeeFor(whenValue()) : 0;     // the fee of the speed ticked (set by the server, api/config.php)
  return { items, subtotal: price, fee, total: price + fee };
}

$("#checkoutButton").addEventListener("click", () => {
  if (cart.size === 0) {
    showToast("Your bag is empty.", "warn");
    return;
  }

  // One login for everyone: guests go to login.html and come straight back here.
  // The bag is saved in the browser, so nothing is lost on the way.
  if (!getCustomer()) {
    location.href = PAGES.login + "?next=checkout";
    return;
  }

  goCheckout();
});

function goCheckout() {
  const customer = getCustomer();
  const prefs = getDeliveryPrefs();

  $("#checkoutAs").textContent = `Ordering as ${customer.name} · ${customer.email}`;

  // restore what the visitor picked in the order panel / last time
  $$("#checkoutForm input[name=type]").forEach(input => {
    input.checked = input.value === prefs.type;
  });
  if (!$("#checkoutForm input[name=type]:checked")) $("#checkoutForm input[name=type]").checked = true;

  $("#coPhone").value = prefs.phone || "";
  const saved = savedAddressParts(prefs);
  $("#coStreet").value = saved.street;
  $("#coCity").value = saved.city;
  $("#coProvince").value = saved.province;
  $("#checkoutError").textContent = "";

  syncCheckoutType();           // also shows the "we're closed" note and greys out what is unavailable
  openCart("checkout");
  if (pinMap) setTimeout(() => pinMap.invalidateSize(), 400);       // the map was hidden while the bag was showing
}

// What was saved last time. Older versions saved one text ("Blk 5, Poblacion, Silang, Cavite"): split it into the 3 boxes.
function savedAddressParts(prefs) {
  const parts = { street: prefs.street || "", city: prefs.city || "", province: prefs.province || "" };
  if (parts.street || parts.city || parts.province || !prefs.address) return parts;
  const bits = String(prefs.address).split(",").map(bit => bit.trim()).filter(Boolean);
  if (/^philippines$/i.test(bits[bits.length - 1] || "")) bits.pop();
  if (bits.length >= 3) return { province: bits.pop(), city: bits.pop(), street: bits.join(", ") };
  return { street: bits.join(", "), city: "", province: "" };
}

// ---------- "When do you want it?" ----------
// Delivery: Priority / Standard / Saver (each with its own fee) or Order for later.
// Pick up:  As soon as possible or Order for later.      Dine in: nothing to choose.
// While the café is CLOSED, "as soon as possible", the three delivery speeds and Dine in are unavailable (greyed out)
// and only "Order for later" is left. The server enforces the same rules (api/routes/orders.php); this page only mirrors them.

const DEFAULT_WHEN = "As soon as possible";

// Is the café open right now? (If the settings are not loaded yet, nothing is blocked.)
function storeIsOpen() {
  const store = Store.config && Store.config.store;
  return !store || store.open !== false;
}

// The choice the customer ticked (the text the server also accepts).
function whenValue() {
  const picked = $("#whenCards input[name=when]:checked");
  return picked ? picked.value : "";
}

// The small line under "As soon as possible" (Pick up). It comes from the café's own estimate (api/config.php: eta_minutes).
function etaText(type) {
  const eta = Store.config && Store.config.etaMinutes;
  const minutes = eta ? Number(eta[type]) : 0;
  if (!minutes) return "";
  return type === "Delivery" ? `Arrives in about ${minutes} min` : `Ready in about ${minutes} min`;
}

// The delivery fee of what is ticked: the speed's own fee, or the "Order for later" fee. (The server works it out again itself.)
function deliveryFeeFor(when) {
  const config = Store.config;
  if (!config) return DELIVERY_FEE;
  if (when === config.laterOption) return Number(config.laterFee) || 0;
  const speed = (config.deliveryOptions || []).find(option => option.value === when);
  return speed ? Number(speed.fee) || 0 : DELIVERY_FEE;
}

// Everything that can be ticked under "When" for this order type, in the order it is shown.
function whenChoices(type, open) {
  const config = Store.config;
  const closedText = "Unavailable while we're closed";
  const noSlots = !open && laterSlots().length === 0;               // closed and no time left today: nothing can be ordered
  const later = {
    value: config.laterOption || "Order for later",
    note: noSlots ? "No time slots left today" : "Pick a time today",
    fee: null,                              // no price on this option: it is only a time. The delivery fee is in the order summary.
    off: noSlots
  };

  if (type === "Delivery") {
    const speeds = (config.deliveryOptions || []).map(option => ({
      value: option.value,
      note: open ? option.note : closedText,
      fee: Number(option.fee) || 0,
      off: !open
    }));
    return open ? [...speeds, later] : [later, ...speeds];          // closed: the one choice that works goes on top, where it can't be missed
  }

  return [{
    value: config.asapOption || DEFAULT_WHEN,
    note: open ? etaText("Pick up") : closedText,
    fee: null,
    off: !open
  }, later];
}

// Builds the choices from what the server says, so page and server can't disagree.
// Rebuilt when the order type changes or the café opens / closes; otherwise left alone.
function renderWhenChoices() {
  const box = $("#whenCards");
  const config = Store.config;
  if (!box || !config || !Array.isArray(config.whenOptions)) return;

  const type = checkoutType();
  if (type === "Dine in") return;                 // the question is hidden for Dine in

  const open = storeIsOpen();
  const list = whenChoices(type, open);
  const signature = JSON.stringify([type, open, list]);
  if (box.dataset.signature === signature) return;                    // nothing changed

  // What is ticked first: the default speed (Standard) / as soon as possible while open, "later" while closed.
  const available = list.filter(choice => !choice.off);
  const wanted = open
    ? (type === "Delivery" ? config.defaultDelivery : (config.asapOption || DEFAULT_WHEN))
    : (config.laterOption || "Order for later");
  const pick = available.find(choice => choice.value === wanted) || available[0] || list.find(choice => choice.value === wanted) || list[0];
  const preferred = pick.value;        // (if nothing at all is available, "later" stays ticked but greyed out, so the fee shown is still right)

  const keep = whenValue();
  box.classList.toggle("choices-list", type === "Delivery");
  box.innerHTML = list.map(choice => `
    <label class="choice${choice.off ? " is-off" : ""}">
      <input type="radio" name="when" value="${escapeHTML(choice.value)}"${choice.value === preferred ? " checked" : ""}${choice.off ? " disabled" : ""}>
      <span><strong class="ch-title">${escapeHTML(choice.value)}</strong><small>${escapeHTML(choice.note)}</small>${choice.fee === null ? "" : `<em class="ch-fee">${money(choice.fee)}</em>`}</span>
    </label>`).join("");
  box.dataset.signature = signature;

  // keep what the customer already picked if it is still available (set after building, so "Reset" still goes back to the default)
  const again = $$("#whenCards input[name=when]").find(input => input.value === keep && !input.disabled);
  if (again) again.checked = true;

  syncLaterField();
}

// Dine in needs the café to be open: while closed it is greyed out, and if it was ticked we move to Pick up.
function syncTypeChoices() {
  const dine = $("#typeChoices input[value='Dine in']");
  if (!dine) return;
  const open = storeIsOpen();
  dine.disabled = !open;
  const label = dine.closest(".choice");
  label.classList.toggle("is-off", !open);
  const small = label.querySelector("small");
  if (small) small.textContent = open ? "At the café" : "Closed now";
  if (!open && dine.checked) {
    const pickup = $("#typeChoices input[value='Pick up']");
    if (pickup) pickup.checked = true;            // (not saved: when the café opens again their usual choice is still Dine in)
  }
}

// The calm note above "Place order" while the café is closed.
function renderClosedNote() {
  const note = $("#closedNote");
  if (!note) return;
  const store = Store.config && Store.config.store;
  if (storeIsOpen() || !store) { note.hidden = true; note.textContent = ""; return; }
  note.hidden = false;
  note.textContent = laterSlots().length
    ? "We're closed right now. You can still order Delivery or Pick up for later today."
    : `We're closed for today. Orders open again at ${clock12(store.from)}.`;
}

// ---------- "Order for later": pick a time slot today ----------

const LATER_STEP = 30;   // minutes between slots
const LATER_LEAD = 60;   // the first slot is at least this far from now (the server only needs 30, see later_min_minutes)

function hhmmToMinutes(hhmm) {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minutesToHHMM(total) {
  return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
}

// "What time is it at the café?" The server tells us once (store.now); we keep counting from there,
// so a customer whose phone clock or time zone is off still sees the right slots.
function cafeNowMinutes() {
  const store = Store.config && Store.config.store;
  if (store && store.now && Store.configAt) {
    return hhmmToMinutes(store.now) + Math.floor((Date.now() - Store.configAt) / 60000);
  }
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

// Every slot still available today, like ["15:30", "16:00", ...]. The last one is 30 minutes before closing.
function laterSlots() {
  const store = Store.config && Store.config.store;
  if (!store) return [];
  const open = hhmmToMinutes(store.from);
  const close = hhmmToMinutes(store.to);
  const first = Math.max(open, Math.ceil((cafeNowMinutes() + LATER_LEAD) / LATER_STEP) * LATER_STEP);
  const slots = [];
  for (let t = first; t <= close - LATER_STEP; t += LATER_STEP) slots.push(minutesToHHMM(t));
  return slots;
}

function isLaterPicked() {
  const option = Store.config && Store.config.laterOption;
  return whenValue() === (option || "Order for later");
}

// Dine in has no time to choose (the customer is already coming), so "later" never applies there.
function laterWanted() { return checkoutType() !== "Dine in" && isLaterPicked(); }

// Show the time-slot picker only when "Order for later" is chosen.
function syncLaterField() {
  const field = $("#laterField");
  const select = $("#coSchedule");
  if (!field || !select) return;

  const later = isLaterPicked();
  field.hidden = !later;
  if (!later) return;

  const slots = laterSlots();
  const keep = select.value;

  select.innerHTML = slots.length
    ? slots.map(slot => `<option value="${slot}">${escapeHTML(clock12(slot))}</option>`).join("")
    : `<option value="" disabled selected>No time slots left today</option>`;

  if (slots.includes(keep)) select.value = keep;
}

// Delivery needs a phone + address and a fee. Pick up has a ready time. Dine in has neither.
function syncCheckoutType() {
  syncTypeChoices();                               // Dine in is greyed out while we're closed
  const type = checkoutType();
  const delivery = type === "Delivery";

  $("#deliveryFields").hidden = !delivery;
  $("#whenField").hidden = type === "Dine in";
  $("#whenLabel").textContent = delivery ? "When do you want it?" : "When will you pick it up?";
  renderWhenChoices();                             // Delivery: speeds with fees. Pick up: as soon as possible
  syncLaterField();
  renderClosedNote();

  $("#payCashLabel").innerHTML = delivery
    ? "Cash on delivery<small>Pay your rider</small>"
    : "Pay at the counter<small>Cash or card</small>";

  renderCheckoutSummary();
}

function renderCheckoutSummary() {
  const { items, fee, total } = checkoutTotals();

  $("#checkoutSummary").innerHTML =
    items.map(item => `
      <div class="sum-row">
        <span>${item.quantity} × ${escapeHTML(item.name)}</span>
        <span>${money(item.price * item.quantity)}</span>
      </div>
    `).join("") +
    (checkoutType() === "Delivery"
      ? `<div class="sum-row"><span>Delivery fee</span><span>${fee ? money(fee) : "Free"}</span></div>`
      : "") +
    `<div class="sum-row total"><span>Total</span><strong>${money(total)}</strong></div>`;

  // Closed and no time slot left today: there is nothing to order for, so the button says so (and can't be pressed).
  const button = $("#placeOrderBtn");
  if (button.classList.contains("loading")) return;              // leave it alone while an order is being sent
  const stuck = !storeIsOpen() && checkoutType() !== "Dine in" && laterSlots().length === 0;
  button.disabled = stuck;
  button.textContent = stuck ? "Closed for today" : `Place order · ${money(total)}`;
}

$("#typeChoices").addEventListener("change", () => {
  saveDeliveryPrefs({ type: checkoutType() });
  syncCheckoutType();
});

$("#whenCards").addEventListener("change", () => {
  syncLaterField();
  renderCheckoutSummary();        // the delivery fee depends on the speed picked
});

$("#switchAccount").addEventListener("click", async () => {
  if (!(await signOutWithConfirm())) return;
  updateAccountUI();
  location.href = PAGES.login;
});

// A thin progress bar inside a button while the server works. It creeps towards 90% (it never claims to be
// finished before the answer arrives) and the caller's finally block removes it. Returns the "stop" function.
function buttonProgress(button, label) {
  button.classList.add("is-busy");
  button.innerHTML = `<span>${escapeHTML(label)}</span><i class="btn-progress" aria-hidden="true"></i>`;
  const bar = button.querySelector(".btn-progress");
  const started = Date.now();
  const tick = () => {
    const seconds = (Date.now() - started) / 1000;
    bar.style.width = Math.min(90, 90 * (1 - Math.exp(-seconds / 1.6))) + "%";
  };
  tick();
  const timer = setInterval(tick, 150);
  return () => {
    clearInterval(timer);
    button.classList.remove("is-busy");
    bar.style.width = "100%";
  };
}

let checkoutKey = null;   // duplicate-order guard: see placeOrder() call below
$("#checkoutForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = event.target;
  const customer = getCustomer();
  const { items } = checkoutTotals();
  if (!customer || !items.length) return;

  const data = new FormData(form);
  const type = String(data.get("type"));
  const phone = String(data.get("phone") || "").trim();
  const street = String(data.get("street") || "").replace(/\s+/g, " ").trim();
  const city = String(data.get("city") || "").replace(/\s+/g, " ").trim();
  const province = String(data.get("province") || "").replace(/\s+/g, " ").trim();
  const error = $("#checkoutError");
  const delivery = type === "Delivery";

  error.textContent = "";

  // The three boxes are joined into the one address the server stores: "Ipil I, Silang, Cavite, Philippines".
  const address = delivery ? [street, city, province, "Philippines"].filter(Boolean).join(", ") : "";

  if (delivery) {
    if (!validPhone(phone)) {
      error.textContent = "Please enter a mobile number like 0917 123 4567 (or a landline with area code) that your rider can call.";
      $("#coPhone").focus();
      return;
    }
    if (street.length < 3 || !/[A-Za-zÀ-ɏ0-9]/.test(street)) {
      error.textContent = "Please enter your house number, street and barangay.";
      $("#coStreet").focus();
      return;
    }
    if (!city) {
      error.textContent = "Please enter your city or municipality.";
      $("#coCity").focus();
      return;
    }
    if (!province) {
      error.textContent = "Please enter your province.";
      $("#coProvince").focus();
      return;
    }
    if (!validAddress(address)) {
      error.textContent = "Please enter your full address (house no., street, barangay, city).";
      $("#coStreet").focus();
      return;
    }
  }

  const later = laterWanted();
  if (later && !String(data.get("schedule") || "")) {
    const store = Store.config && Store.config.store;
    error.textContent = storeIsOpen()
      ? "No time slots are left today. Please choose another option."
      : `No time slots are left today. Orders open again at ${clock12(store && store.from)}.`;
    const picked = $("#whenCards input[name=when]:checked");
    if (picked) picked.focus();
    return;
  }

  saveDeliveryPrefs(delivery ? { type, phone, street, city, province } : { type });

  const button = $("#placeOrderBtn");

  // one key per checkout attempt: a retry or double tap re-sends the SAME key, so the server makes only one order
  if (!checkoutKey) checkoutKey = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);

  button.disabled = true;
  button.classList.add("loading");
  const stopProgress = buttonProgress(button, "Placing your order…");

  try {
    // We send ONLY what the customer chose (item ids and quantities). The server looks up the real
    // prices itself, so nobody can change a price from the browser's console.
    const order = await placeOrder({
      type,
      when: type === "Dine in" ? ((Store.config && Store.config.asapOption) || DEFAULT_WHEN) : whenValue(),
      schedule: later ? String(data.get("schedule") || "") : "",
      payment: String(data.get("payment")),
      phone,
      address,
      lat: delivery && pin ? pin.lat : null,          // the map pin (only when the customer used "Use my current location")
      lng: delivery && pin ? pin.lng : null,
      notes: String(data.get("notes") || "").trim(),
      clientKey: checkoutKey,
      items: items.map(({ id, quantity }) => ({ id, quantity }))
    });

    statusMemory[order.number] = order.status;
    checkoutKey = null;           // order made: the next checkout gets a fresh key

    cart.clear();
    renderCart();
    form.reset();
    resetPin();
    syncCheckoutType();

    showDone(order);
  } catch (problem) {
    error.textContent = problem.message;

    // Some item was sold out or removed while the customer was choosing: refresh the menu and the bag.
    if (problem.code === "unavailable" || problem.code === "closed") {
      try {
        await loadProducts();
        products = getProducts();
        refreshMenuViews();
      } catch { /* the next automatic refresh will fix it */ }
    }
    if (problem.status === 401) {
      Store.user = null;
      updateAccountUI();
      error.textContent = "You were signed out. Please sign in again to place your order.";
    }
  } finally {
    stopProgress();
    button.disabled = false;
    button.classList.remove("loading");
    syncCheckoutType();           // puts the "Place order · ₱..." text back
  }
});

// ---------- Cashless = pay first ----------
// Steps: 1) Cashless or Card   2) (Cashless) GCash or Maya
//        3) PHONE: the app opens straight away.  COMPUTER: a QR code is shown (scan it with the phone).
//        4) This page asks the server "paid yet?" every few seconds, so there is NO "I've paid" button.
// Only when the server says it is paid: thank you + receipt. The server makes the payment (api/pay_lib.php).
// The practice card form only checks the card in this browser: card details are never sent anywhere.
let payOrder = null;
let payKind = "";          // "cashless" | "card"
let payApp = "";           // "gcash" | "maya"
let payStart = null;       // what the server sent for the current try (QR text, QR picture or the app link)
let payRun = 0;            // goes up whenever the customer changes their mind, so a late answer from an old try is ignored
let payTimer = null;
let lastCardDigits = "";   // last 4 digits, kept only in memory (for the receipt)

const PAY_NAMES = { gcash: "GCash", maya: "Maya" };
const PAY_CHECK_MS = 3000;

// A phone (or tablet) has the app, so it goes straight there. A computer shows a QR code instead.
function isPhone() {
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPod|Windows Phone|Mobile/i.test(ua)) return true;
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function cardEnabled() {
  const payments = Store.config && Store.config.payments;
  return !payments || payments.card !== false;
}

function stopPayChecking() {
  if (payTimer) clearInterval(payTimer);
  payTimer = null;
}

function luhnOk(digits) {
  if (!/^\d{16}$/.test(digits)) return false;
  let sum = 0;
  [...digits].reverse().forEach((d, i) => { let n = Number(d); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; });
  return sum % 10 === 0;
}

// "Use sample card": fills in a card that always passes the checks (the practice form never sends it anywhere).
// The expiry is worked out from today's date (December, 4 years ahead), so it is never "in the past".
$("#cardSample").addEventListener("click", () => {
  $("#cardNumber").value = "4242 4242 4242 4242";
  $("#cardName").value = "JUAN DELA CRUZ";
  $("#cardExpiry").value = "12/" + String((new Date().getFullYear() + 4) % 100).padStart(2, "0");
  $("#cardCvv").value = "123";
  $("#payError").textContent = "";
  $("#payConfirmBtn").focus();
});

function clearCardFields() {
  ["cardNumber", "cardName", "cardExpiry", "cardCvv"].forEach(id => { $("#" + id).value = ""; });
}

// The address the phone opens for the practice wallet (same address the phone is already using), or PayMongo's own link.
function payOpenUrl() {
  if (!payStart) return "";
  if (payStart.openUrl) return payStart.openUrl;
  return payStart.token ? new URL("pay.html?t=" + payStart.token, location.href).href : "";
}

function renderPayWait() {
  const app = PAY_NAMES[payApp] || "";
  const qr = $("#payQr"), open = $("#payOpen"), hint = $("#payQrHint"), test = $("#payAlt"), tip = $("#payTip");
  qr.textContent = "";
  qr.hidden = open.hidden = test.hidden = tip.hidden = true;
  $("#payPopupNote").hidden = true;

  if (!payStart) {
    $("#payWaitText").textContent = "Getting your payment ready…";
    hint.textContent = "";
    return;
  }
  $("#payWaitText").textContent = payTabOpen() ? "Finish paying in the other tab. This page updates by itself…" : "Waiting for your payment…";

  if (isPhone()) {
    open.href = payOpenUrl();
    open.textContent = `Open ${app}`;
    open.hidden = false;
    hint.textContent = `We open ${app} for you. Approve the payment there. This page updates by itself when it is paid.`;
    return;
  }

  qr.hidden = false;
  if (payStart.qrImage) {
    const img = document.createElement("img");
    img.src = payStart.qrImage;
    img.alt = "QR Ph code";
    img.width = img.height = 200;
    qr.appendChild(img);
    hint.textContent = `Open ${app}, any e-wallet or your bank app, tap Scan QR and pay ${money(payOrder.total)}. This page updates by itself when it is paid.`;
  } else {
    try { qr.innerHTML = window.qrSVG(payStart.qr, 200); } catch { qr.textContent = "Could not draw the QR code."; }
    hint.textContent = `Open ${app}, tap Scan QR and scan this code to pay ${money(payOrder.total)}. This page updates by itself when it is paid.`;
  }
  if (payStart.mode === "demo") {
    $("#payTestLink").href = payOpenUrl();                    // "Can't scan? Pay on this device": the same payment, opened in a new tab
    $("#payAltSub").textContent = `Continue with ${app} on this device`;
    test.hidden = false;
    if (payStart.reachable === false) {
      tip.textContent = "Tip: your phone can't open “localhost”. Open this site on the PC with its network address (for example http://192.168.1.5/juviru/) or set public_base_url in api/config.php.";
      tip.hidden = false;
    }
  }
}

function renderPay() {
  const cashless = payKind === "cashless";
  const card = payKind === "card";
  const phone = isPhone();

  $("[data-pay-kind=card]").hidden = !cardEnabled();
  $("#payChoose").hidden = !!payKind;
  $("#payApps").hidden = !cashless;
  $("#payApps").dataset.app = payApp;                // the brand colours (GCash blue, Maya green / black) follow the app picked
  $("#payCard").hidden = !card;
  $("#payWait").hidden = !(cashless && payApp);
  $$("[data-pay-app]").forEach(button => {
    button.classList.toggle("selected", button.dataset.payApp === payApp);
    button.querySelector("small").textContent = phone ? "Opens the app" : "Scan the QR";
  });
  $("#payConfirmBtn").hidden = !card;               // only the practice card form has a button: GCash / Maya confirm by themselves
  $("#payConfirmBtn").textContent = `Pay ${money(payOrder.total)}`;
  $("#payBack").hidden = !(card || (cashless && (payApp || cardEnabled())));
  $("#payError").textContent = "";
  if (cashless && payApp) renderPayWait();
}

function showPayStage(order) {
  payOrder = order;
  payRun++;
  stopPayChecking();
  payStart = null;
  payKind = cardEnabled() ? "" : "cashless";
  payApp = "";
  clearCardFields();
  $("#payAmount").textContent = money(order.total);
  $("#payOrderNo").textContent = "#" + order.number;
  $("#payOrderMeta").textContent = `${order.type} · ${money(order.total)}`;
  const win = Store.config && Store.config.payWindowMinutes;
  if (win) $("#payWindow").textContent = win;
  $("#payConfirmBtn").disabled = false;
  $("#payConfirmBtn").classList.remove("loading");
  $("#payStage").hidden = false;
  $("#paidStage").hidden = true;
  renderPay();
}

// The customer tapped GCash or Maya: ask the server for the payment, then open the app (phone) or show the QR (computer).
async function beginPayment(app) {
  if (!payOrder || (payApp === app && payStart)) return;
  const run = ++payRun;
  stopPayChecking();
  payApp = app;
  payStart = null;
  renderPay();
  try {
    const result = await api("POST", "pay/start", { number: payOrder.number, app, device: isPhone() ? "phone" : "desktop" });
    if (run !== payRun || !payOrder) return;
    payStart = result;
    renderPay();
    payTimer = setInterval(() => checkPayment(run), PAY_CHECK_MS);
    if (isPhone() && payOpenUrl()) {
      // the practice wallet sends the phone back here by itself when this is set (a different phone that only scanned the QR is not sent anywhere)
      if (result.token) { try { localStorage.setItem("juviruPayFlow", result.token); } catch { /* private mode: the button on the wallet page still works */ } }
      window.location.assign(payOpenUrl());
    }
  } catch (problem) {
    if (run !== payRun) return;
    payApp = "";
    renderPay();
    $("#payError").textContent = problem.message;
  }
}

// "Paid yet?" The server asks the payment provider (or the practice wallet) and answers.
async function checkPayment(run) {
  if (!payOrder || run !== payRun) { stopPayChecking(); return; }
  let reply;
  try {
    reply = await api("GET", "pay/status", null, { number: payOrder.number });
  } catch {
    return;                                            // a network hiccup: just ask again in a few seconds
  }
  if (!payOrder || run !== payRun) return;

  if (reply.state === "paid") {
    // The SERVER said it is paid (a message from the other tab only makes us ask; it is never believed by itself).
    stopPayChecking();
    payOrder = null;
    payRun++;
    closePayTab();
    await finishPayment(reply.order, { progress: true });
  } else if (reply.state === "cancelled") {
    stopPayChecking();
    closePayTab();
    payApp = "";
    payStart = null;
    renderPay();
    $("#payError").textContent = "This order was cancelled because it was not paid in time. Please place a new order.";
  } else if (reply.state === "failed") {
    stopPayChecking();
    closePayTab();
    payApp = "";
    payStart = null;
    renderPay();
    $("#payError").textContent = "That payment did not go through (it was cancelled or timed out). Please choose your app and try again.";
  }
}

// ---- the "Can't scan the QR code?" tab ----
// The payment page opens in a NEW tab; this tab keeps waiting. When the server confirms the payment this tab closes
// the other one (a tab we opened ourselves can be closed by us). The payment page also tries to close itself.
let payWindow = null;

function payTabOpen() { return !!(payWindow && !payWindow.closed); }

function closePayTab() {
  const tab = payWindow;
  payWindow = null;
  if (!tab) return;
  try { if (!tab.closed) tab.close(); } catch { /* the payment page shows "you can close this tab" if the browser refuses */ }
}

$("#payTestLink").addEventListener("click", event => {
  event.preventDefault();                                   // never leave this page: it is the one that waits for the payment
  const url = payOpenUrl();
  if (!payOrder || !url) return;
  const note = $("#payPopupNote");
  let tab = null;
  try { tab = window.open(url, "juviruPay"); } catch { tab = null; }
  if (!tab) {                                                // pop-up blocker: say so, and offer a plain link (a link click is always allowed)
    $("#payPopupLink").href = url;
    note.hidden = false;
    return;
  }
  payWindow = tab;
  note.hidden = true;
  $("#payWaitText").textContent = "Finish paying in the other tab. This page updates by itself…";
  checkPayment(payRun);
});

// The payment tab tells this tab "I think it is paid": we only use that to ask the server right away.
function payTabSaidDone() {
  if (payOrder && payStart) checkPayment(payRun);
}
window.addEventListener("storage", event => { if (event.key === "juviruPayDone") payTabSaidDone(); });
try {
  const payChannel = new BroadcastChannel("juviru-pay");
  payChannel.onmessage = payTabSaidDone;
} catch { /* old browser: the 3-second check still finds the payment */ }

// ---- after the server says "paid": the short confirming screen, then THANK YOU ----
const PAY_LOADING_MS = 2500;
let finishing = false;

// Time-based (not animation-frame based) so it still finishes when this tab was in the background.
function runPayLoading() {
  const box = $("#payLoading"), bar = $("#payProgressBar"), track = $("#payProgress"), label = $("#payProgressPct");
  const paint = percent => { bar.style.width = percent + "%"; track.setAttribute("aria-valuenow", String(percent)); label.textContent = percent + "%"; };
  paint(0);
  box.hidden = false;
  document.body.classList.add("no-scroll");
  const started = Date.now();
  return new Promise(resolve => {
    const timer = setInterval(() => {
      const percent = Math.min(100, Math.round(((Date.now() - started) / PAY_LOADING_MS) * 100));
      paint(percent);
      if (percent >= 100) { clearInterval(timer); resolve(); }
    }, 50);
  });
}

let thanksOrder = null;
let thanksFocus = null;

function showThankYou(order) {
  thanksOrder = order;
  thanksFocus = document.activeElement;
  closePanels();
  window.scrollTo(0, 0);                                     // the landing page, from the top
  $("#thankYouMeta").textContent = `Order #${order.number} · ${money(order.total)}`;
  $("#thankYou").hidden = false;
  document.body.classList.add("no-scroll");
  setPageInert(true);
  $("#thankYouTrack").focus({ preventScroll: true });
}

function setPageInert(on) {
  ["siteHeader", "main"].forEach(id => { const el = document.getElementById(id); if (el) el.inert = on; });
  const footer = $(".footer");
  if (footer) footer.inert = on;
}

function hideThankYou() {
  $("#thankYou").hidden = true;
  setPageInert(false);
  document.body.classList.remove("no-scroll");
  lockScroll();
  if (thanksFocus && document.contains(thanksFocus)) thanksFocus.focus({ preventScroll: true });
  thanksFocus = null;
}

$("#thankYouClose").addEventListener("click", hideThankYou);
$("#thankYouTrack").addEventListener("click", () => {
  const order = thanksOrder;
  hideThankYou();
  if (!order) return;
  openCart("done");                                          // the receipt and the live tracker
  showDone(getOrders().find(o => o.number === order.number) || order);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#thankYou").hidden) hideThankYou();
});

// Every paid cashless order ends here (QR, "Can't scan?", the practice card form, or coming back from the phone app).
async function finishPayment(order, { progress = true } = {}) {
  if (finishing) return;
  finishing = true;
  const number = order.number;
  try {
    const waiting = progress ? runPayLoading() : Promise.resolve();
    try { await loadOrders(); } catch { /* the order we already have is paid; the next refresh fixes the list */ }
    const fresh = getOrders().find(o => o.number === number) || order;
    showDone(fresh);                                         // fills in the receipt and tracker behind the scenes
    await waiting;
    $("#payLoading").hidden = true;
    showThankYou(fresh);
    try { sessionStorage.setItem("juviruThanked:" + number, "1"); } catch { /* private mode: it may show once more after a reload */ }
  } catch {
    $("#payLoading").hidden = true;
    document.body.classList.remove("no-scroll");
    openCart("done");
    showDone(order);
  } finally {
    finishing = false;
  }
}

// Coming back from the GCash / Maya app: check right away instead of waiting for the next tick.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && payOrder && payTimer) checkPayment(payRun);
});

document.addEventListener("click", event => {
  const kind = event.target.closest("[data-pay-kind]");
  const app = event.target.closest("[data-pay-app]");
  if (kind && payOrder) { payRun++; stopPayChecking(); payStart = null; payKind = kind.dataset.payKind; payApp = ""; renderPay(); }
  if (app && payOrder) beginPayment(app.dataset.payApp);
});

$("#payBack").addEventListener("click", () => {
  payRun++;
  stopPayChecking();
  payStart = null;
  if (payKind === "cashless" && payApp) {
    payApp = "";                                         // back to "choose your app"
  } else {
    payKind = "";
    payApp = "";
    clearCardFields();
  }
  renderPay();
});

$("#cardNumber").addEventListener("input", event => {
  const digits = event.target.value.replace(/\D/g, "").slice(0, 16);
  event.target.value = digits.replace(/(.{4})/g, "$1 ").trim();
});
$("#cardExpiry").addEventListener("input", event => {
  const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
  event.target.value = digits.length > 2 ? digits.slice(0, 2) + "/" + digits.slice(2) : digits;
});
$("#cardName").addEventListener("input", event => { event.target.value = event.target.value.toUpperCase(); });

// Only the practice card form uses this button.
$("#payConfirmBtn").addEventListener("click", async () => {
  if (!payOrder || payKind !== "card") return;
  const error = $("#payError");
  error.textContent = "";

  const digits = $("#cardNumber").value.replace(/\D/g, "");
  const expiry = $("#cardExpiry").value.match(/^(\d\d)\/(\d\d)$/);
  const now = new Date();
  const badExpiry = !expiry || Number(expiry[1]) < 1 || Number(expiry[1]) > 12 ||
    2000 + Number(expiry[2]) < now.getFullYear() ||
    (2000 + Number(expiry[2]) === now.getFullYear() && Number(expiry[1]) < now.getMonth() + 1);
  if (digits.length !== 16) { error.textContent = "A card number has 16 digits."; $("#cardNumber").focus(); return; }
  if (!luhnOk(digits)) { error.textContent = "That card number doesn't look right. Please check it."; $("#cardNumber").focus(); return; }
  if ($("#cardName").value.trim().length < 2) { error.textContent = "Please type the name on the card."; $("#cardName").focus(); return; }
  if (badExpiry) { error.textContent = "Please enter a valid expiry date (MM/YY) that is not in the past."; $("#cardExpiry").focus(); return; }
  if (!/^\d{3,4}$/.test($("#cardCvv").value)) { error.textContent = "Please enter the 3 or 4 digit CVV."; $("#cardCvv").focus(); return; }

  const button = $("#payConfirmBtn");
  button.disabled = true;
  button.classList.add("loading");
  const stopProgress = buttonProgress(button, "Confirming your payment…");   // no artificial wait: it ends the moment the server answers
  try {
    const result = await api("POST", "orders/pay", { number: payOrder.number, method: "card" });   // ONLY these two are sent
    lastCardDigits = digits.slice(-4);
    clearCardFields();
    payOrder = null;
    payRun++;
    stopProgress();
    await finishPayment(result.order, { progress: false });
  } catch (problem) {
    stopProgress();
    error.textContent = problem.message;
    button.disabled = false;
    button.classList.remove("loading");
    button.textContent = payOrder ? `Pay ${money(payOrder.total)}` : "Pay";
  }
});

// ---------- the receipt (shown after paying; the customer can screenshot it or save it as an image) ----------

function receiptData(order) {
  const paidAt = order.paidAt ? new Date(order.paidAt) : new Date();
  const label = order.payment || "Cashless";
  const code = /gcash/i.test(label) ? "GC" : /maya/i.test(label) ? "MY" : /qr ?ph/i.test(label) ? "QR" : "CD";
  const rows = [
    ["Order", "#" + order.number],
    ["Paid on", paidAt.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" })],
    ["Paid with", label + (/^card/i.test(label) && lastCardDigits ? " •••• " + lastCardDigits : "")],
    ["Reference", `PAY-${String(order.number).replace(/\D/g, "")}-${code}`],
    ["Order type", orderTypeLine(order)]
  ];
  if (isDelivery(order)) rows.push(["Deliver to", order.address || ""]);
  const items = (order.items || []).map(item => [`${item.quantity} × ${item.name}`, money(item.price * item.quantity)]);
  const totals = [["Subtotal", money(order.subtotal)]];
  if (isDelivery(order)) totals.push(["Delivery fee", money(order.deliveryFee || 0)]);
  totals.push(["Total paid", money(order.total), true]);
  return { rows, items, totals };
}

function renderReceipt(order) {
  const box = $("#receipt");
  const save = $("#saveReceiptBtn");
  const show = order.paymentMethod === "cashless" && order.paid === true;
  box.hidden = !show;
  save.hidden = !show;
  if (!show) { box.innerHTML = ""; return; }

  const data = receiptData(order);
  box.innerHTML = `
    <div class="receipt-head"><b>JUVIRU CAFÉ</b><span>Payment receipt</span><em class="receipt-paid">PAID</em></div>
    <dl class="receipt-rows">${data.rows.map(([k, v]) => `<div><dt>${escapeHTML(k)}</dt><dd>${escapeHTML(v)}</dd></div>`).join("")}</dl>
    <ul class="receipt-items">${data.items.map(([k, v]) => `<li><span>${escapeHTML(k)}</span><span>${escapeHTML(v)}</span></li>`).join("")}</ul>
    <ul class="receipt-totals">${data.totals.map(([k, v, big]) => `<li class="${big ? "big" : ""}"><span>${escapeHTML(k)}</span><span>${escapeHTML(v)}</span></li>`).join("")}</ul>
    <p class="receipt-foot">Thank you for ordering at Juviru Café. Please keep this receipt.</p>`;
  save.dataset.order = order.number;
}

// Draws the same receipt on a canvas and downloads it as a PNG (works offline; nothing is uploaded)
function saveReceipt(order) {
  const data = receiptData(order);
  const W = 720, M = 48, INNER = W - M * 2;
  const font = (size, weight = 400) => `${weight} ${size}px "Plus Jakarta Sans", Arial, sans-serif`;
  const measure = document.createElement("canvas").getContext("2d");
  const wrap = (text, size, weight, max) => {
    measure.font = font(size, weight);
    const out = []; let line = "";
    String(text).split(" ").forEach(word => {
      const test = line ? line + " " + word : word;
      if (measure.measureText(test).width > max && line) { out.push(line); line = word; } else line = test;
    });
    if (line) out.push(line);
    return out.length ? out : [""];
  };

  const ops = [];
  let y = M;
  const add = (t, x, size, weight, color, align = "left") => ops.push({ t, x, y, size, weight, color, align });
  const dash = () => { y += 8; ops.push({ dash: y }); y += 26; };

  y += 30; add("JUVIRU CAFÉ", W / 2, 38, 800, "#4a2f1f", "center");
  y += 36; add("Payment receipt", W / 2, 22, 500, "#7a6a5c", "center");
  y += 46; add("PAID", W / 2, 30, 800, "#2f7d4f", "center");
  y += 14; dash();

  data.rows.forEach(([k, v]) => {
    const lines = wrap(v, 22, 600, INNER - 190);
    add(k, M, 21, 500, "#7a6a5c");
    lines.forEach((line, i) => { add(line, W - M, 22, 600, "#2b1d14", "right"); if (i < lines.length - 1) y += 30; });
    y += 38;
  });
  dash();
  data.items.forEach(([k, v]) => {
    const lines = wrap(k, 22, 500, INNER - 150);
    lines.forEach((line, i) => { add(line, M, 22, 500, "#2b1d14"); if (i === 0) add(v, W - M, 22, 600, "#2b1d14", "right"); if (i < lines.length - 1) y += 30; });
    y += 38;
  });
  dash();
  data.totals.forEach(([k, v, big]) => {
    add(k, M, big ? 28 : 22, big ? 800 : 500, "#2b1d14");
    add(v, W - M, big ? 28 : 22, big ? 800 : 600, "#2b1d14", "right");
    y += big ? 46 : 38;
  });
  y += 10;
  wrap("Thank you for ordering at Juviru Café. Please keep this receipt.", 20, 500, INNER).forEach(line => { add(line, W / 2, 20, 500, "#7a6a5c", "center"); y += 28; });
  y += M - 10;

  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = y;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, y);
  ops.forEach(op => {
    if (op.dash !== undefined) {
      ctx.strokeStyle = "#d8c9b4"; ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(M, op.dash); ctx.lineTo(W - M, op.dash); ctx.stroke(); ctx.setLineDash([]);
      return;
    }
    ctx.font = font(op.size, op.weight); ctx.fillStyle = op.color; ctx.textAlign = op.align;
    ctx.fillText(op.t, op.x, op.y);
  });
  canvas.toBlob(blob => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `juviru-receipt-${order.number}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  }, "image/png");
}

$("#saveReceiptBtn").addEventListener("click", () => {
  const order = getOrders().find(o => o.number === $("#saveReceiptBtn").dataset.order);
  if (order) saveReceipt(order);
});

function showDone(order) {
  currentOrderNumber = order.number;
  const mustPay = order.paymentMethod === "cashless" && order.paid === false && getStatus(order) !== "Cancelled";

  setView("done");

  // Cashless and not paid yet: the payment steps come first and there is NO thank-you yet
  if (mustPay) {
    showPayStage(order);
    $("#drawerEyebrow").textContent = "PAYMENT";
    $("h2[data-title=done]").textContent = "Pay for your order";
    return;
  }

  payOrder = null;
  payRun++;
  stopPayChecking();
  $("#payStage").hidden = true;
  $("#paidStage").hidden = false;
  $("h2[data-title=done]").textContent = "Order placed";

  $("#doneName").textContent = order.customer.split(" ")[0];
  $("#doneNumber").textContent = "#" + order.number;
  $("#doneMeta").textContent = `${orderTypeLine(order)} · ${money(order.total)}`;
  $(".done-lede").textContent = order.paymentMethod === "cashless"
    ? "Payment received. We're getting started on your order."
    : "Your order is in. We're getting started on it.";

  const where = $("#doneAddress");
  where.hidden = !isDelivery(order);
  where.textContent = isDelivery(order) ? "Deliver to: " + order.address : "";

  const box = $("#doneTracker");
  box.dataset.status = getStatus(order);
  renderTracker(box, order);
  renderReceipt(order);
}

$("#viewOrdersBtn").addEventListener("click", () => openAccount());

// ---------- "Use my current location": fills in the address and drops a pin on a map ----------
// The browser gives the coordinates (it asks the customer first). OpenStreetMap's free "Nominatim" service turns them
// into a street / city / province, and Leaflet draws the map. Both need internet. If anything fails, the customer
// simply types the address (that always works), and the page says so.

const LEAFLET = {
  css: "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
  cssHash: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=",
  js: "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js",
  jsHash: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="
};
const PIN_ICON_HTML = '<svg viewBox="0 0 34 44" width="34" height="44" aria-hidden="true"><path d="M17 43S2 28 2 16a15 15 0 0 1 30 0C32 28 17 43 17 43z" fill="#79543d" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16" r="6" fill="#fff"/></svg>';
const DEFAULT_LOC_TEXT = "We only use your location to fill in your address and help the rider find you.";

let pin = null;               // { lat, lng } once the customer used the button (sent with the order)
let pinMap = null;
let pinMarker = null;
let streetEdited = false;     // true when the customer typed in "Street, barangay" themselves (a moved pin must not overwrite that)
let geoRun = 0;               // newest address lookup wins when the pin is moved quickly
let leafletPromise = null;

const round6 = number => Math.round(number * 1e6) / 1e6;

function loadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = LEAFLET.css;
    link.integrity = LEAFLET.cssHash;          // the browser refuses the file if it isn't exactly the official one
    link.crossOrigin = "anonymous";
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src = LEAFLET.js;
    script.integrity = LEAFLET.jsHash;
    script.crossOrigin = "anonymous";
    script.onload = () => (window.L && window.L.map ? resolve(window.L) : reject(new Error("map")));
    script.onerror = () => { leafletPromise = null; reject(new Error("map")); };
    document.head.appendChild(script);
  });
  return leafletPromise;
}

function setLocStatus(text, kind = "") {
  const el = $("#locStatus");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("is-error", kind === "error");
  el.classList.toggle("is-ok", kind === "ok");
}

function getPosition() {
  return new Promise((resolve, reject) => {
    // Browsers only share location on https pages and on localhost (not on http://192.168...).
    if (!navigator.geolocation || !window.isSecureContext) { reject({ code: "unsupported" }); return; }
    navigator.geolocation.getCurrentPosition(
      position => resolve(position.coords),
      error => reject(error),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}

function locationErrorText(error) {
  if (error && error.code === "unsupported") return "Your browser only shares location on a secure (https) page. Please type your address below.";
  if (error && error.code === 1) return "Location is blocked for this site. Allow it in your browser settings, or type your address below.";
  if (error && error.code === 3) return "Finding you took too long. Try again, or type your address below.";
  return "We couldn't find your location. Please type your address below.";
}

// Nominatim answer -> the three boxes.
// OpenStreetMap lists every area around a point, from the smallest to the biggest: purok / subdivision (neighbourhood, suburb, quarter),
// then the barangay (usually "village"). We keep them all, small to big, so the rider sees e.g.
// "Ninoy Aquino Circle, Purok 157, San Jose, Tolentino West" and the barangay is always the last one.
function addressParts(data) {
  const a = (data && data.address) || {};
  const road = [a.house_number, a.road].filter(Boolean).join(" ");
  const areas = [a.neighbourhood, a.suburb, a.quarter, a.village, a.hamlet, a.residential, a.city_district];
  const bits = [road, ...areas].filter((bit, i, all) => bit && all.indexOf(bit) === i);

  // the street box holds 80 letters: if the address is longer, drop the smallest areas first (keep the road and the barangay)
  while (bits.join(", ").length > 80 && bits.length > 2) bits.splice(1, 1);

  return {
    street: bits.join(", "),
    city: a.city || a.town || a.municipality || "",
    province: a.province || a.county || a.state_district || a.state || ""
  };
}

async function reverseGeocode(lat, lng) {
  const url = "https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=en" +
    `&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("address lookup " + response.status);
    const parts = addressParts(await response.json());
    if (!parts.street && !parts.city && !parts.province) throw new Error("no address here");
    return parts;
  } finally {
    clearTimeout(timer);
  }
}

function fillAddress(parts, { keepStreet = false } = {}) {
  if (parts.street && !(keepStreet && $("#coStreet").value.trim())) $("#coStreet").value = parts.street;
  if (parts.city) $("#coCity").value = parts.city;
  if (parts.province) $("#coProvince").value = parts.province;
}

// Draw (or move) the pin. If the map library can't load, the pin is still saved and sent; only the picture is missing.
async function showPin(lat, lng) {
  pin = { lat, lng };
  const box = $("#coMap");
  try {
    const L = await loadLeaflet();
    box.hidden = false;
    if (!pinMap) {
      pinMap = L.map(box, { scrollWheelZoom: false }).setView([lat, lng], 17);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
      }).addTo(pinMap);
      const icon = L.divIcon({ className: "pin-icon", html: PIN_ICON_HTML, iconSize: [34, 44], iconAnchor: [17, 42] });
      pinMarker = L.marker([lat, lng], { icon, draggable: true, title: "Drag the pin to your door" }).addTo(pinMap);
      pinMarker.on("dragend", onPinMoved);
      pinMap.on("click", event => { pinMarker.setLatLng(event.latlng); onPinMoved(); });
    } else {
      pinMap.setView([lat, lng], 17);
      pinMarker.setLatLng([lat, lng]);
    }
    setTimeout(() => pinMap.invalidateSize(), 60);
    $("#locHint").hidden = false;
  } catch {
    box.hidden = true;
    $("#locHint").hidden = true;
  }
}

// The customer dragged the pin (or tapped the map): read the address of the new spot.
async function onPinMoved() {
  const spot = pinMarker.getLatLng();
  pin = { lat: round6(spot.lat), lng: round6(spot.lng) };
  const run = ++geoRun;
  setLocStatus("Updating your address…");
  try {
    const parts = await reverseGeocode(pin.lat, pin.lng);
    if (run !== geoRun) return;
    fillAddress(parts, { keepStreet: streetEdited });
    setLocStatus("Address updated from your pin. Please check it.", "ok");
  } catch {
    if (run === geoRun) setLocStatus("Pin moved. We couldn't read the address, so please check it below.", "error");
  }
}

function resetPin() {
  pin = null;
  streetEdited = false;
  geoRun++;
  if (pinMap) { pinMap.remove(); pinMap = null; pinMarker = null; }
  if ($("#coMap")) $("#coMap").hidden = true;
  if ($("#locHint")) $("#locHint").hidden = true;
  setLocStatus(DEFAULT_LOC_TEXT);
  if ($("#useLocationText")) $("#useLocationText").textContent = "Use my current location";
}

$("#coStreet").addEventListener("input", () => { streetEdited = true; });

$("#useLocation").addEventListener("click", async () => {
  const button = $("#useLocation");
  button.disabled = true;
  $("#useLocationText").textContent = "Finding you…";
  setLocStatus("");

  try {
    const coords = await getPosition();
    const lat = round6(coords.latitude);
    const lng = round6(coords.longitude);
    const run = ++geoRun;
    setLocStatus("Reading your address…");

    let read = true;
    try {
      const parts = await reverseGeocode(lat, lng);
      if (run === geoRun) { streetEdited = false; fillAddress(parts); }
    } catch {
      read = false;
    }
    await showPin(lat, lng);
    setLocStatus(
      read
        ? "Address filled in from your location. Please check it, and add your house number if it's missing."
        : "We found your pin but couldn't read the address. Please type it below.",
      read ? "ok" : "error"
    );
  } catch (error) {
    setLocStatus(locationErrorText(error), "error");
  } finally {
    button.disabled = false;
    $("#useLocationText").textContent = pin ? "Update my location" : "Use my current location";
  }
});

// ---------- order tracker ----------
// Delivery orders show one more step ("On the way") than pick up / dine in orders.

function trackerHTML(order, fromZero = false) {
  const status = getStatus(order);

  if (status === "Cancelled") {
    const why = String(order.cancelReason || "").replace(/^Customer:\s*/i, "").replace(/^Cancelled by the customer$/i, "").trim();
    return `<p class="tracker-cancelled">This order was cancelled.${why ? ` <b>Reason:</b> ${escapeHTML(why)}.` : ""} Please reach out to the café if this is a mistake.</p>`;
  }

  const steps = stepsFor(order);
  const finished = status === "Completed" || status === "Delivered";
  const index = finished ? steps.length - 1 : Math.max(0, steps.indexOf(status));
  const progress = index / (steps.length - 1);

  return `
    <ol class="tracker" data-progress="${progress}" style="--progress:${fromZero ? 0 : progress}; --n:${steps.length}">
      ${steps.map((step, i) => `
        <li class="${i < index || finished ? "done" : i === index ? "current" : ""}">
          <span class="dot"></span><em>${escapeHTML(trackLabel(order, step))}</em>
        </li>
      `).join("")}
    </ol>`;
}

// The order's history: what happened and when (comes from the server's order_events).
function historyHTML(order) {
  const list = order.history || [];
  if (!list.length) return "";
  const words = { Pending: "Order placed", Processing: "Confirmed · processing", Ready: "Ready", "Out for delivery": "Out for delivery", Delivered: "Delivered", Completed: "Completed", Cancelled: "Cancelled" };
  return `
    <details class="order-history">
      <summary>Order history</summary>
      <ul>
        ${list.map(item => `<li>
          <span>${escapeHTML(item.failed ? "Delivery attempt failed. Your order is back at the café." : item.status === "Completed" ? trackLabel(order, "Completed") : (words[item.status] || item.status))}</span>
          <time>${escapeHTML(new Date(item.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</time>
        </li>`).join("")}
      </ul>
    </details>`;
}

// ---- what the customer is told at each step, and the live map while the order is on the road ----
function whenText(ms) {
  return new Date(ms).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

function statusBannerHTML(order) {
  const status = getStatus(order);
  const delivery = isDelivery(order);
  const unpaid = order.paymentMethod === "cashless" && order.paid === false;

  if (status === "Pending") {
    return unpaid ? "" : `<p class="order-banner is-pending"><b>Order received.</b> Waiting for the café to confirm it. You can still cancel until then.</p>`;
  }
  if (status === "Processing") {
    return `<p class="order-banner is-processing"><b>Alright! We got your order!</b> Your order is now processing.<small>It can no longer be cancelled.</small></p>`;
  }
  if (status === "Ready") {
    return `<p class="order-banner is-ready"><b>${delivery ? "Packed and waiting for a rider." : order.type === "Dine in" ? "Your order is ready. We will serve it to you." : "Ready for pick up!"}</b></p>`;
  }
  if (status === "Out for delivery") {
    return `<p class="order-banner is-out"><b>Your order is on the way!</b>${order.courierName ? ` Rider: ${escapeHTML(order.courierName)}.` : ""}</p>`;
  }
  if (status === "Delivered" || (status === "Completed" && delivery)) {
    const at = order.completedAt || order.statusAt;
    return `<p class="order-banner is-delivered"><strong>ORDER DELIVERED</strong>${at ? `<span>${escapeHTML(whenText(at))}</span>` : ""}${order.courierName ? `<small>Delivered by ${escapeHTML(order.courierName)}</small>` : ""}</p>`;
  }
  if (status === "Completed") {
    const at = order.completedAt || order.statusAt;
    return `<p class="order-banner is-delivered"><strong>${order.type === "Dine in" ? "ORDER SERVED" : "ORDER PICKED UP"}</strong>${at ? `<span>${escapeHTML(whenText(at))}</span>` : ""}</p>`;
  }
  return "";
}

// The live map is only for a delivery that is on the road. Everything else shows no map (and tracking has stopped).
function liveMapHTML(order) {
  if (!isDelivery(order) || getStatus(order) !== "Out for delivery" || order.tracking === false) return "";
  return `<div class="order-map-slot" data-map-slot="${escapeHTML(order.number)}" data-address="${escapeHTML(order.address || "")}"></div>`;
}

// The map is built once per order and then moved into the new slot every time the list is redrawn
// (the list is rebuilt by the live updates), so the map does not flicker, reload or lose its zoom.
// Maps whose slot is gone, hidden, or inside a closed panel are stopped, so nothing keeps polling in the background.
function syncOrderMaps() {
  if (typeof JuviruTracker === "undefined" || !JuviruTracker || !JuviruTracker.mount) return;

  const slots = $$("[data-map-slot]").filter(slot => slot.closest(".modal.open, .cart-drawer.open") && slot.offsetParent !== null);
  const wanted = new Set(slots.map(slot => slot.dataset.mapSlot));

  orderMaps.forEach((entry, number) => {
    if (wanted.has(number)) return;
    try { entry.handle.destroy(); } catch { /* already gone */ }
    entry.host.remove();
    orderMaps.delete(number);
  });

  slots.forEach(slot => {
    const number = slot.dataset.mapSlot;
    let entry = orderMaps.get(number);
    if (!entry) {
      const host = document.createElement("div");
      host.className = "order-map";
      entry = { host, handle: JuviruTracker.mount(host, { number, address: slot.dataset.address || "" }) };
      orderMaps.set(number, entry);
    }
    if (entry.host.parentNode !== slot) {
      slot.appendChild(entry.host);
      window.dispatchEvent(new Event("resize"));          // Leaflet re-measures itself on resize
    }
  });
}

function renderTracker(container, order) {
  container.innerHTML = statusBannerHTML(order) + trackerHTML(order, true) + liveMapHTML(order);
  const tracker = $(".tracker", container);

  if (tracker) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      tracker.style.setProperty("--progress", tracker.dataset.progress);
    }));
  }
  syncOrderMaps();
}

// ---------- account: header button + "my orders" ----------
// Signing in / creating an account happens on login.html (one login for everyone).
// The header button just reflects who is signed in on this tab.

const PORTAL_LABELS = { admin: "Dashboard", courier: "Deliveries" };

var customerBell = null;       // the shared notifications bell, right of the "Hi, …" button (signed-in customers only)

function updateAccountUI() {
  const session = getSession();

  accountButton.classList.toggle("signed-in", !!session);

  const customer = !!session && session.role === "customer";
  accountButton.classList.toggle("has-avatar", customer);

  if (customer) {
    // a circle with the first letter, the name, and a small arrow: it opens the menu (My orders / Settings / Log out)
    accountButton.innerHTML = `<span class="acct-dot" aria-hidden="true">${escapeHTML(session.name.charAt(0).toUpperCase())}</span>` +
      `<span class="acct-name">Hi, ${escapeHTML(session.name.split(" ")[0])}</span>` +
      `<svg class="acct-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
    paintAvatar(accountButton.querySelector(".acct-dot"), session.name);
    accountButton.setAttribute("aria-label", "Account menu for " + session.name);
    accountButton.setAttribute("aria-haspopup", "menu");
    if (!accountButton.hasAttribute("aria-expanded")) accountButton.setAttribute("aria-expanded", "false");
  } else {
    accountButton.textContent = session ? PORTAL_LABELS[session.role] : "Sign in";
    accountButton.removeAttribute("aria-label");
    accountButton.removeAttribute("aria-haspopup");
    accountButton.removeAttribute("aria-expanded");
  }

  if (customer && !customerBell) {
    customerBell = mountNotificationBell(accountButton, { empty: "Updates about your orders show up here.", onPick: () => openAccount("account") });
  }
  if (customerBell) customerBell.setVisible(customer);
}

// The account window has two views: "account" (my orders) and "settings" (my profile + change password).
function showAccountView(name) {
  $$("#accountModal .account-view").forEach(view => view.classList.toggle("active", view.dataset.aview === name));
}

function fillSettings(customer) {
  paintAvatar($("#setAvatar"), customer.name);
  wirePhotoButton($("#photoBox"), () => { updateAccountUI(); fillSettings(getCustomer()); showToast("Photo saved.", "success"); });
  $("#setName").textContent = customer.name;
  $("#setEmail").textContent = "Customer account";
  $("#setFullName").value = customer.name;
  $("#setEmailText").value = customer.email;
  $("#setError").textContent = "";
}

// The "my orders" window is for customers. Everyone else goes to login.html first. view = "account" (orders) or "settings".
function openAccount(view = "account") {
  const customer = getCustomer();

  if (!customer) {
    location.href = PAGES.login + "?next=orders";
    return;
  }

  cancelDraft = null;                     // always start with the cancel form closed
  myOrdersWhen = "all";
  $("#accountName").textContent = customer.name;
  $("#accountEmail").textContent = customer.email;
  fillSettings(customer);
  $("#setPassword").open = false;         // Change password starts closed and empty every time
  $("#passwordForm").reset();
  $("#pwError").textContent = "";
  showAccountView(view);
  renderMyOrders();
  openModal("accountModal");
  // show what the server says right now (the live updates only run every few seconds)
  loadOrders().then(() => { if (accountModal.classList.contains("open") && getCustomer()) renderMyOrders(); }).catch(() => { /* the next live update will fix it */ });
}

// The circle in the header (a signed-in customer): My orders / Settings / Log out.
// "Log out": Cancel / Confirm -> "Signing you out…" for 2.5 s (the bag is saved first) -> the home page.
function logOutCustomer() {
  return confirmSignOutAndGoHome(async () => {
    await flushBag();
    await signOut();
    forgetBag();
  });
}

// "Profile": only looks at the details, full screen. Changing them is under Settings.
function showCustomerProfile() {
  const customer = getCustomer();
  if (!customer) return;
  openProfilePanel({
    avatar: { src: myPhotoUrl() },
    name: customer.name,
    role: "Customer",
    rows: [["Full name", customer.name], ["Email", customer.email], ["Orders placed", String(myOrders().length)]],
    onEdit: () => openAccount("settings")
  });
}

// Settings -> "Save details" (the full name; the email is what you sign in with)
$("#detailsForm").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("#setFullName").value.trim().replace(/\s+/g, " ");
  const error = $("#setError");
  error.textContent = "";
  if (name.length < 2 || !/\p{L}/u.test(name)) { error.textContent = "Please type your full name."; return; }
  const button = event.target.querySelector("[type=submit]");
  button.disabled = true;
  try {
    const reply = await api("POST", "auth/profile", { name });
    Store.user.name = reply.user.name;
    updateAccountUI();
    fillSettings(getCustomer());
    $("#accountName").textContent = reply.user.name;
    showToast("Details saved.", "success");
  } catch (problem) {
    error.textContent = problem && problem.message ? problem.message : "Your details could not be saved. Please try again.";
  } finally { button.disabled = false; }
});

mountAccountMenu(accountButton, () => {
  const customer = getCustomer();
  if (!customer) return null;                          // guests and staff: the click goes to the handler below
  return {
    head: [customer.name, customer.email, { src: myPhotoUrl() }],
    items: [
      { label: "Profile", icon: "user", onSelect: showCustomerProfile },
      { label: "My orders", icon: "bag", onSelect: () => openAccount("account") },
      { label: "Settings", icon: "gear", onSelect: () => openAccount("settings") },
      { divider: true },
      { label: "Log out", icon: "out", danger: true, onSelect: logOutCustomer }
    ]
  };
});

$("#accountModal").addEventListener("click", event => {
  const go = event.target.closest("[data-aview-go]");
  if (go) { showAccountView(go.dataset.aviewGo); renderMyOrders(); }
});

wirePasswordForm($("#passwordForm"), () => showToast("Password changed. Other devices were signed out.", "success"));

accountButton.addEventListener("click", event => {
  if (event.defaultPrevented) return;                  // the menu already handled it
  const session = getSession();

  if (!session) location.href = PAGES.login;                                   // guest
  else if (session.role === "customer") openAccount();                         // my orders
  else location.href = homeFor(session.role);                                  // staff / courier portal
});

// The server only ever sends this customer's own orders (newest first), so no filtering is needed here.
function myOrders() {
  return getCustomer() ? getOrders() : [];
}

let cancelDraft = null;      // { number, reason, more, error, busy } while the customer's "why are you cancelling?" form is open

// ---------- reviews (updates from the café are in the bell beside the profile) ----------
let reviewDraft = null;      // { number, rating, delivery, comment, error, busy } while the "rate this order" form is open

const STAR_OPTIONS = [5, 4, 3, 2, 1].map(n => `<option value="${n}">${"★".repeat(n)}${"☆".repeat(5 - n)} (${n})</option>`).join("");

function reviewHTML(order) {
  if (getStatus(order) !== "Completed") return "";
  if (order.review) {
    const r = order.review;
    return `<p class="order-review">You rated this order <b>${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</b>${r.deliveryRating ? ` · delivery ${r.deliveryRating}/5` : ""}${r.comment ? `<br><em>${escapeHTML(r.comment)}</em>` : ""}</p>`;
  }
  if (!reviewDraft || reviewDraft.number !== order.number) {
    return `<button type="button" class="ghost-btn" data-review-open="${escapeHTML(order.number)}">Rate this order</button>`;
  }
  const d = reviewDraft;
  const sel = (id, value) => STAR_OPTIONS.replace(`value="${value}"`, `value="${value}" selected`);
  return `<form class="review-form" data-review-form novalidate>
      <label for="reviewRating">How were your drinks and food?</label>
      <select id="reviewRating">${sel("r", d.rating)}</select>
      ${isDelivery(order) ? `<label for="reviewDelivery">How was the delivery?</label><select id="reviewDelivery">${sel("d", d.delivery)}</select>` : ""}
      <label for="reviewComment">Comment (optional)</label>
      <input id="reviewComment" maxlength="300" value="${escapeHTML(d.comment)}" placeholder="Tell us what you liked or what to fix">
      <p class="form-error" role="alert">${escapeHTML(d.error || "")}</p>
      <div class="order-actions">
        <button type="submit" class="checkout-btn" ${d.busy ? "disabled" : ""}>Send review</button>
        <button type="button" class="ghost-btn" data-review-close>Not now</button>
      </div>
    </form>`;
}

let myOrdersWhen = "all";      // the "When" dropdown above My orders
const openOrderDetails = new Set();   // finished orders whose "See details" is open (kept when the list redraws)
$("#myOrders").addEventListener("toggle", event => {
  const more = event.target;
  if (!more.dataset || !more.dataset.orderMore) return;
  if (more.open) openOrderDetails.add(more.dataset.orderMore); else openOrderDetails.delete(more.dataset.orderMore);
}, true);
$("#myOrdersWhen").addEventListener("change", event => { myOrdersWhen = event.target.value; renderMyOrders(); });

function renderMyOrders() {
  const everything = myOrders();
  const orders = everything.filter(order => inWhen(order.createdAt, myOrdersWhen));
  const box = $("#myOrders");

  $("#myOrdersWhenBox").hidden = !everything.length;
  fillWhenSelect($("#myOrdersWhen"), countDays(everything.map(order => order.createdAt)), { selected: myOrdersWhen });

  if (!orders.length) {
    box.innerHTML = `<p class="empty-orders">${everything.length ? "No orders on that date. Choose another one under When." : "No orders yet. Your first one will show up here."}</p>`;
    return;
  }

  box.innerHTML = orders.map((order, i) => {
    const status = getStatus(order);
    const cancelling = status === "Pending" && cancelDraft && cancelDraft.number === order.number;   // the "why?" form is open
    const summary = (order.items || [])
      .map(item => `${item.quantity}× ${escapeHTML(item.name)}`)
      .join(", ");

    // an order that is still going shows everything; a finished one is folded so the list stays short
    const details = `${statusBannerHTML(order)}
        ${trackerHTML(order)}
        ${liveMapHTML(order)}
        <div class="order-facts">${orderFactsHTML(order)}</div>
        <div class="order-money">${orderMoneyHTML(order)}</div>
        ${historyHTML(order)}`;
    const finished = ["Delivered", "Completed", "Cancelled"].includes(status);
    const placed = order.createdAt ? new Date(order.createdAt).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : (order.date || "");

    return `
      <article class="order-card" style="--i:${i}">
        <header>
          <strong>#${escapeHTML(order.number)}</strong>
          <span class="pill ${slug(status)}">${escapeHTML(status === "Cancelled" ? "Cancelled" : trackLabel(order, status))}</span>
        </header>
        <p><b>${escapeHTML(orderTypeLine(order))}</b><br>${escapeHTML(placed)}<br>${summary}</p>
        ${order.paymentMethod === "cashless" && order.paid === false && status !== "Cancelled" ? '<p class="order-unpaid">Waiting for payment</p>' : ""}
        ${finished
          ? `<details class="order-more" data-order-more="${escapeHTML(order.number)}" ${openOrderDetails.has(order.number) ? "open" : ""}><summary>See details</summary>${details}</details>`
          : details}
        <p class="order-total">${money(order.total)}</p>
        ${cancelling ? cancelFormHTML(order.number) : ""}
        ${reviewHTML(order)}
        <div class="order-actions">
          ${status === "Pending" && !cancelling
            ? `<button type="button" class="ghost-btn order-cancel" data-cancel-order="${escapeHTML(order.number)}">Cancel order</button>` : ""}
          ${order.paymentMethod === "cashless" && order.paid === false && status !== "Cancelled"
            ? `<button type="button" class="checkout-btn order-pay" data-pay-order="${escapeHTML(order.number)}">Pay now</button>` : ""}
          <button type="button" class="ghost-btn" data-reorder="${escapeHTML(order.number)}">Order again</button>
        </div>
      </article>
    `;
  }).join("");
  syncOrderMaps();
}

// ---------- cancelling an order: the customer must say WHY ----------
// "Cancel order" (only while the café has not started: the server refuses it otherwise) opens a small form.
// The draft lives here (not in the page) so the live updates that redraw this list never wipe what was typed.

const CUSTOMER_CANCEL_REASONS = [
  "I ordered by mistake",
  "I want to change my order",
  "It's taking too long",
  "I no longer need it",
  "Wrong address or details",
  "Other"
];

function cancelFormHTML() {
  const d = cancelDraft;
  const other = d.reason === "Other";
  return `
    <form class="cancel-form" data-cancel-form novalidate>
      <label for="cancelWhy">Why do you want to cancel? <b>(required)</b></label>
      <select id="cancelWhy">
        <option value="">Choose a reason…</option>
        ${CUSTOMER_CANCEL_REASONS.map(r => `<option${d.reason === r ? " selected" : ""}>${escapeHTML(r)}</option>`).join("")}
      </select>
      <label for="cancelMore">${other ? "Tell us the reason <b>(required)</b>" : "More details (optional)"}</label>
      <input id="cancelMore" maxlength="100" value="${escapeHTML(d.more)}" placeholder="${other ? "Type your reason here" : "Anything else the café should know?"}">
      <p class="form-error" role="alert">${escapeHTML(d.error || "")}</p>
      <div class="order-actions">
        <button type="submit" class="ghost-btn order-cancel armed"${d.busy ? " disabled" : ""}>${d.busy ? "Cancelling…" : "Cancel this order"}</button>
        <button type="button" class="ghost-btn" data-cancel-keep${d.busy ? " disabled" : ""}>Keep my order</button>
      </div>
    </form>`;
}

$("#myOrders").addEventListener("change", event => {
  if (event.target.id !== "cancelWhy" || !cancelDraft) return;
  cancelDraft.reason = event.target.value;
  cancelDraft.error = "";
  renderMyOrders();
  const next = $(cancelDraft.reason === "Other" ? "#cancelMore" : "#cancelWhy");
  if (next) next.focus();
});

$("#myOrders").addEventListener("input", event => {
  if (event.target.id === "cancelMore" && cancelDraft) cancelDraft.more = event.target.value;
  if (event.target.id === "reviewComment" && reviewDraft) reviewDraft.comment = event.target.value;
});

// the star choices are remembered in the draft, so a live refresh never wipes them
$("#myOrders").addEventListener("change", event => {
  if (!reviewDraft) return;
  if (event.target.id === "reviewRating") reviewDraft.rating = Number(event.target.value);
  if (event.target.id === "reviewDelivery") reviewDraft.delivery = Number(event.target.value);
});

$("#myOrders").addEventListener("submit", async event => {
  const form = event.target.closest("[data-review-form]");
  if (!form || !reviewDraft || reviewDraft.busy) return;
  event.preventDefault();
  const d = reviewDraft;
  d.busy = true; d.error = "";
  renderMyOrders();
  try {
    const data = await api("POST", "reviews", { number: d.number, rating: d.rating, deliveryRating: $("#reviewDelivery") ? d.delivery : null, comment: d.comment.trim() });
    upsertOrder(data.order);
    reviewDraft = null;
    showToast("Thank you for your review!", "success");
  } catch (error) {
    d.busy = false;
    d.error = error.message;
  }
  renderMyOrders();
});

$("#myOrders").addEventListener("submit", async event => {
  const form = event.target.closest("[data-cancel-form]");
  if (!form || !cancelDraft || cancelDraft.busy) return;
  event.preventDefault();

  const d = cancelDraft;
  const more = d.more.trim();
  let problem = "";
  if (!d.reason) problem = "Please choose why you want to cancel.";
  else if (d.reason === "Other" && more.length < 3) problem = "Please type your reason (at least 3 letters).";

  if (problem) {
    d.error = problem;
    renderMyOrders();
    const field = $(!d.reason ? "#cancelWhy" : "#cancelMore");
    if (field) field.focus();
    return;
  }

  const number = d.number;
  const reason = (d.reason === "Other" ? more : (more ? `${d.reason}: ${more}` : d.reason)).slice(0, 140);

  d.busy = true; d.error = "";
  renderMyOrders();

  try {
    await setOrderStatus(number, "Cancelled", reason);
    statusMemory[number] = "Cancelled";
    cancelDraft = null;
    showToast(`Order #${number} was cancelled.`, "success");
  } catch (error) {
    d.busy = false;
    d.error = error.message;            // e.g. "Only an order that is still Pending can be cancelled."
    showToast(error.message, "warn");
    try { await loadOrders(); } catch { /* the next refresh will retry */ }
  }
  renderMyOrders();
});

$("#myOrders").addEventListener("click", async event => {
  const reviewOpen = event.target.closest("[data-review-open]");
  if (reviewOpen) { reviewDraft = { number: reviewOpen.dataset.reviewOpen, rating: 5, delivery: 5, comment: "", error: "", busy: false }; renderMyOrders(); return; }
  if (event.target.closest("[data-review-close]")) { reviewDraft = null; renderMyOrders(); return; }

  const cancel = event.target.closest("[data-cancel-order]");
  const keep = event.target.closest("[data-cancel-keep]");
  const again = event.target.closest("[data-reorder]");
  const payNow = event.target.closest("[data-pay-order]");

  if (payNow) {
    const unpaid = getOrders().find(o => o.number === payNow.dataset.payOrder);
    if (unpaid) { openCart("done"); showDone(unpaid); }
    return;
  }

  if (cancel) {
    cancelDraft = { number: cancel.dataset.cancelOrder, reason: "", more: "", error: "", busy: false };
    renderMyOrders();
    const field = $("#cancelWhy");
    if (field) field.focus();
    return;
  }

  if (keep) {
    cancelDraft = null;
    renderMyOrders();
    return;
  }

  if (again) {
    const order = getOrders().find(entry => String(entry.number) === again.dataset.reorder);
    if (!order) return;

    let added = 0, skipped = 0;
    (order.items || []).forEach(item => {
      const product = products.find(entry => entry.id === item.id && entry.available);
      if (!product) { skipped++; return; }
      const existing = cart.get(product.id);
      cart.set(product.id, { id: product.id, name: product.name, price: product.price, image: product.image,
        quantity: Math.min(20, (existing ? existing.quantity : 0) + item.quantity) });
      added++;
    });

    renderCart();
    bumpCart();
    if (!added) { showToast("Those items are not on the menu right now.", "warn"); return; }
    showToast(skipped ? `Added ${added} item(s). ${skipped} are no longer available.` : "Added to your bag.", skipped ? "warn" : "success");
    openCart("bag");
  }
});

// "Back to top ↑" in the footer. The header is fixed, so a plain #siteHeader link has nothing to scroll to - scroll the page itself.
$$('a[href="#siteHeader"]').forEach(link => link.addEventListener("click", event => {
  event.preventDefault();
  window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}));

// anything on the page marked data-open-orders ("Track my order" buttons)
document.addEventListener("click", event => {
  if (event.target.closest("[data-open-orders]")) openAccount();
});

// ---------- live order updates (admin / courier change → customer sees it) ----------

let statusMemory = {};

function rememberStatuses() {
  myOrders().forEach(order => {
    statusMemory[order.number] = getStatus(order);
  });
}

function statusMessage(order, status) {
  const n = order.number;

  if (status === "Processing") return "Alright! We got your order! Your order is now processing.";
  if (status === "Ready") {
    return isDelivery(order)
      ? `Order #${n} is packed and waiting for a rider.`
      : order.type === "Dine in" ? `Order #${n} is ready. We will serve it to you.` : `Order #${n} is ready. Come get it!`;
  }
  if (status === "Out for delivery") return `Order #${n} is on the way! You can follow the rider on the map.`;
  if ((status === "Delivered" || status === "Completed") && isDelivery(order)) return `ORDER DELIVERED. Order #${n} has arrived. Enjoy!`;
  if (status === "Cancelled") return `Order #${n} was cancelled.`;
  return "";
}

function onOrdersChanged() {
  myOrders().forEach(order => {
    const status = getStatus(order);
    const before = statusMemory[order.number];

    if (before && before !== status) {
      const message = statusMessage(order, status);
      if (message) showToast(message, status === "Cancelled" ? "warn" : "success");
    }
    statusMemory[order.number] = status;
  });

  if (currentOrderNumber && currentView === "done") {
    const order = getOrders().find(entry => entry.number === currentOrderNumber);
    const box = $("#doneTracker");

    if (order && box.dataset.status !== getStatus(order)) {
      box.dataset.status = getStatus(order);
      renderTracker(box, order);
    }
  }

  if (accountModal.classList.contains("open") && getCustomer()) renderMyOrders();
}

// Redraw everything that shows the menu (used when the admin changes it).
function refreshMenuViews() {
  renderFilters();
  renderMenu();
  renderFeatured();
  renderHero();
  renderShowcase();
  renderCart();
  updateBestSellerNav();
}

// (the Best Sellers link disappears with its section when nothing is available)
function updateBestSellerNav() {
  const link = $('#navigation a[href="#bestsellers"]');
  const section = $("#bestsellers");
  if (link && section) link.hidden = section.hidden;
}

// Every few seconds shared.js asks the server "did anything change?" and calls us only when it did.
startPolling({
  onConnection: connectionBanner,
  onStoreChange(open) {
    renderShopInfo();
    showToast(open ? "We're open! You can order now." : "We've just closed. Orders open again tomorrow.", open ? "success" : "warn");
  },
  onChange(changed) {
    if (changed.products) {
      products = getProducts();
      refreshMenuViews();
    }
    if (changed.orders) { onOrdersChanged(); if (customerBell) customerBell.refresh(); }
  },
  onSessionLost() {
    statusMemory = {};
    forgetBag();
    updateAccountUI();
    closePanels();
    showToast("You were signed out. Please sign in again.", "warn");
  }
});

// ---------- header, nav, scroll effects ----------

const header = $("#siteHeader");
const scrollBar = $("#scrollBar") || { style: {} };
const menuToggle = $("#menuToggle");
const navigation = $("#navigation");
const navLinks = $$("a", navigation);
let ticking = false;

function onScroll() {
  const y = window.scrollY;

  header.classList.toggle("scrolled", y > 20);

  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  scrollBar.style.transform = `scaleX(${maxScroll > 0 ? Math.min(1, y / maxScroll) : 0})`;

  if (y < 40) navLinks.forEach(link => link.classList.remove("active"));

  ticking = false;
}

window.addEventListener("scroll", () => {
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(onScroll);
  }
}, { passive: true });

if ("IntersectionObserver" in window) {
  const spy = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        navLinks.forEach(link =>
          link.classList.toggle("active", link.getAttribute("href") === "#" + entry.target.id)
        );
      }
    });
  }, { rootMargin: "-45% 0px -50% 0px" });

  ["story", "bestsellers", "menu", "visit"].forEach(id => {
    const section = document.getElementById(id);
    if (section) spy.observe(section);
  });
}

menuToggle.addEventListener("click", () => {
  const open = navigation.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", open);
  menuToggle.textContent = open ? "×" : "☰";
});

navLinks.forEach(link =>
  link.addEventListener("click", () => {
    navigation.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.textContent = "☰";
  })
);

// ---------- banner buttons: "Order delivery" / "Pick up instead" ----------
// They remember the order type (checkout opens with it already chosen) and take the
// visitor to the menu. The delivery address itself is asked for at checkout.

function startOrder(type) {
  if (type) saveDeliveryPrefs({ type });

  const prefs = getDeliveryPrefs();

  showToast(
    prefs.type === "Delivery" ? "Delivery selected. Pick your favourites, we'll ask for your address at checkout." :
    prefs.type === "Pick up" ? "Pick up at Juviru Café, Silang." :
    "Dine in at Juviru Café.",
    "success"
  );

  $("#menu").scrollIntoView({ behavior: "smooth" });
}

// banner buttons: <a data-start-order="Delivery">
document.addEventListener("click", event => {
  const button = event.target.closest("[data-start-order]");
  if (!button) return;
  event.preventDefault();
  startOrder(button.dataset.startOrder);
});

// ---------- hero slides ----------
// The words that go with each featured drink. Name, price, ingredients and picture
// always come from the live product list, so admin edits show up here too.
const HERO_DRINKS = [
  { id: "cold-brew", title: "Cold Brew", tagline: "Slow, smooth, chilled.",
    text: "Cold brew, brown sugar and cream over ice. Smooth, sweet and easy to sip all afternoon." },
  { id: "juviru-latte", title: "Juviru", tagline: "Simple, smooth, ours.",
    text: "Espresso, fresh milk and our house blend. The one we keep coming back to." },
  { id: "matcha-cloud", title: "Matcha", tagline: "Light, creamy, cloud-soft.",
    text: "Japanese matcha and cold fresh milk, for the non-coffee days." },
  { id: "strawberry-milk", title: "Strawberry", tagline: "Sweet, pink, ice cold.",
    text: "Strawberry and fresh milk, served cold. A sweet pick when you want something light." }
];

const HERO_ICONS = [   // tiny line icons for the three ingredient chips
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3 4.2 5 6.9 5 10a5 5 0 0 1-10 0c0-3.1 2-5.8 5-10z"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c0-9 5-14 14-14 0 9-5 14-14 14zM5 19c3-5 6-8 10-10"/></svg>',
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h11v4a5.5 5.5 0 0 1-11 0V9zM16 10h1.500a2.5 2.5 0 0 1 0 5H15.500M8 3.500c-.8 1 .8 1.6 0 2.800M12 3.500c-.8 1 .8 1.6 0 2.8"/></svg>'
];

let hero = { index: 0 };
let heroShow = () => {};     // replaced by heroControls() once the controls exist

function renderHero() {
  const stage = $("#hvStage");
  const dots = $("#hvDots");
  if (!stage || !dots) return;

  // The four written-up drinks first. If the admin removed some, fill up with whatever else is on the menu
  // (the first four available items), so the hero is never empty while the café has something to sell.
  const drinks = HERO_DRINKS
    .map(copy => ({ copy, product: products.find(item => item.id === copy.id && item.available) }))
    .filter(entry => entry.product);

  const used = new Set(drinks.map(entry => entry.product.id));
  for (const product of products) {
    if (drinks.length >= 4) break;
    if (!product.available || used.has(product.id)) continue;
    used.add(product.id);
    drinks.push({
      copy: {
        id: product.id,
        title: product.name.length > 16 ? product.name.split(" ").slice(0, 2).join(" ") : product.name,
        tagline: "Made fresh for you.",
        text: product.desc || "Made fresh for you, every time."
      },
      product
    });
  }

  const total = drinks.length;
  stage.innerHTML = drinks.map(({ copy, product }, i) => {
    // chips = the ingredients written in the product description ("Cold brew · Brown sugar · Cream")
    const chips = (product.desc || "").split("·").map(part => part.trim()).filter(Boolean).slice(0, 3);
    return `
      <article class="hv-slide" role="tabpanel" aria-roledescription="slide" aria-label="${i + 1} of ${total}" style="--chars:${copy.title.length}">
        <h2 class="hv-title">${escapeHTML(copy.title)}</h2>
        <div class="hv-product">
          <span class="hv-glow" aria-hidden="true"></span>
          <img src="${escapeHTML(product.image)}" alt="${escapeHTML(product.name)}">
          <svg class="hv-spark" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2c1.2 10 6 15 18 18-12 3-16.8 8-18 18-1.2-10-6-15-18-18C14 17 18.8 12 20 2z"/></svg>
          <div class="hv-badge" aria-hidden="true">
            <svg viewBox="0 0 120 120"><defs><path id="hvCircle${i}" d="M60 60m-46 0a46 46 0 1 1 92 0a46 46 0 1 1-92 0"/></defs>
              <text><textPath href="#hvCircle${i}" textLength="286" lengthAdjust="spacing">JUVIRU CAFÉ · SILANG, CAVITE ·</textPath></text></svg>
            <b><img src="logo-mark.png" alt="" draggable="false"></b>
          </div>
        </div>
        <p class="hv-tag">${escapeHTML(copy.tagline)}</p>
        <div class="hv-left">
          <p class="hv-text">${escapeHTML(copy.text)}</p>
          <div class="hv-cta">
            ${product.available
              ? `<button type="button" class="hv-buy" data-hero-add="${escapeHTML(product.id)}">Order now</button>`
              : `<button type="button" class="hv-buy" disabled>Sold out</button>`}
            <a href="#menu" class="hv-menu" data-go-filter="all">Full menu</a>
          </div>
        </div>
        <div class="hv-right">
          <ul class="hv-chips">
            ${chips.map((chip, n) => `<li>${HERO_ICONS[n % HERO_ICONS.length]}<span>${escapeHTML(chip)}</span></li>`).join("")}
          </ul>
          <p class="hv-price"><small>${escapeHTML(product.name)}</small><b>${money(product.price)}</b></p>
        </div>
      </article>`;
  }).join("");

  dots.innerHTML = drinks.map(({ copy }, i) =>
    `<button type="button" role="tab" data-i="${i}" aria-label="Show ${escapeHTML(copy.title)}"><i></i></button>`
  ).join("");

  $("#hero").hidden = total === 0;
  if (hero.index >= total) hero.index = 0;
  heroShow(hero.index);
}

// pictures outside the menu (story + "Fuel your day") follow the product list too
function renderShowcase() {
  $$("[data-product-img]").forEach(img => {
    const product = products.find(item => item.id === img.dataset.productImg);
    if (product && img.getAttribute("src") !== product.image) img.src = product.image;
  });
  const count = $("#sxItems");
  if (count) {
    count.dataset.count = products.length;
    if (!count.closest(".sx-item").classList.contains("counted")) count.textContent = products.length;
  }
}

// ---------- shop info from the server (hours, delivery fee, open / closed) ----------
// Before, "7 days", "13 hours", "8 AM to 9 PM" were typed into the page, so changing the hours in
// api/config.php left the website saying the old thing.

function clock12(hhmm) {
  const [h, m] = String(hhmm || "08:00").split(":").map(Number);
  const hour = h % 12 || 12;
  return `${hour}${m ? ":" + String(m).padStart(2, "0") : ""} ${h >= 12 ? "PM" : "AM"}`;
}

function renderShopInfo() {
  const store = Store.config && Store.config.store;
  if (!store) return;

  const label = `${clock12(store.from)} – ${clock12(store.to)}`;
  $$("[data-hours-short]").forEach(el => { el.textContent = label; });

  // how many hours a day we are open (a close time at or before the open time means "past midnight")
  const minutes = hhmm => { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + (m || 0); };
  let open = minutes(store.to) - minutes(store.from);
  if (open <= 0) open += 24 * 60;
  const hours = Math.round(open / 60);

  const hoursEl = $("#sxHours");
  if (hoursEl) {
    hoursEl.dataset.count = hours;
    if (hoursEl.closest(".sx-item").classList.contains("counted")) hoursEl.textContent = hours;
  }
  const arc = $("#sxHoursArc");
  if (arc) arc.style.setProperty("--arc", String(Math.round(hours / 24 * 100)));

  const fee = DELIVERY_FEE;                      // the lowest delivery fee (each speed has its own, at checkout)

  const bar = $("#announcement");
  const text = $("#announcementText");
  if (bar && text) {
    bar.classList.toggle("closed", !store.open);
    text.textContent = store.open
      ? `We're open · ${label} · Delivery from ${money(fee)}`
      : `We're closed right now · Orders open at ${clock12(store.from)}`;
  }

  // the delivery options (names + fees) are the ones the server accepts; also greys out Dine in / "as soon as possible" while closed
  syncCheckoutType();
}

// ---------- coming back from login.html ----------

(function afterLogin() {
  const params = new URLSearchParams(location.search);
  const wantsCheckout = params.has("checkout");
  const wantsOrders = params.has("orders");
  if (!wantsCheckout && !wantsOrders) return;

  try { history.replaceState(null, "", location.pathname + location.hash); } catch { /* file:// can refuse */ }

  const customer = getCustomer();
  if (!customer) return;

  const run = async () => {
    await bagReady;                                  // the account's saved bag has to be downloaded first
    if (wantsCheckout && cart.size > 0) {
      goCheckout();
      showToast(`Welcome, ${customer.name.split(" ")[0]}! Just a few details left.`, "success");
    } else if (wantsOrders) {
      openAccount();
    }
  };

  if (window.__loaderDone) setTimeout(run, 300);
  else window.addEventListener("loader-done", () => setTimeout(run, 300), { once: true });
})();

// ---------- start ----------

renderFilters();
renderMenu();
renderFeatured();
renderHero();
renderShowcase();
renderShopInfo();
renderCart();
updateBestSellerNav();
updateAccountUI();
rememberStatuses();
onScroll();

console.log("Juviru Café website is ready!");


// ---------- opening loader ----------

const loader = $("#loader");
let loaderClosed = false;

// The opening intro plays once per visit. Coming back from the login page skips it.
const skipIntro = reduceMotion || sessionGet(KEYS.intro) === "1" || /[?&](checkout|orders)=/.test(location.search);

function closeLoader() {
  if (loaderClosed) return;
  loaderClosed = true;

  if (loader) loader.classList.add("done");
  document.body.classList.remove("loading");
  window.__loaderDone = true;
  window.dispatchEvent(new Event("loader-done"));
  document.documentElement.classList.add("cover-play");
  setTimeout(() => loader && loader.remove(), 900);
}

const minimumWait = new Promise(resolve => setTimeout(resolve, skipIntro ? 120 : reduceMotion ? 200 : 1600));
const pageReady = document.readyState === "complete"
  ? Promise.resolve()
  : new Promise(resolve => window.addEventListener("load", resolve, { once: true }));

Promise.all([minimumWait, pageReady]).then(closeLoader);
setTimeout(closeLoader, 6000); // safety: never get stuck


// ---------- hero: one drink at a time (controls) ----------
// renderHero() (above, near the start-up code) builds the slides. This part only moves between them:
// arrows, dots, swipe, arrow keys, and a gentle autoplay that stops when the visitor
// hovers/focuses the hero, when the tab is hidden, or when the hero is off screen.
(function heroControls() {
  const root = $("#hero");
  if (!root) return;

  const AUTOPLAY = 6500;                       // ms each drink stays
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  let timer = null;
  let paused = false;
  let onScreen = true;
  let started = false;                         // waits for the opening intro

  const slides = () => $$(".hv-slide", root);

  function show(index, user = false) {
    const list = slides();
    if (!list.length) return;
    hero.index = (index + list.length) % list.length;
    list.forEach((slide, i) => {
      const active = i === hero.index;
      slide.classList.toggle("is-active", active);
      slide.setAttribute("aria-hidden", String(!active));
      slide.inert = !active;                    // hidden slides can't be tabbed to
    });
    $$("#hvDots button", root).forEach((dot, i) => {
      const active = i === hero.index;
      dot.classList.toggle("active", active);
      dot.setAttribute("aria-selected", String(active));
      dot.tabIndex = active ? 0 : -1;
    });
    if (user) schedule();
  }
  heroShow = show;                              // renderHero() calls this after it rebuilds the slides

  function schedule() {
    clearTimeout(timer);
    if (!started || paused || !onScreen || calm.matches || document.hidden || slides().length < 2) return;
    timer = setTimeout(() => { show(hero.index + 1); schedule(); }, AUTOPLAY);
  }

  $("#hvPrev").addEventListener("click", () => show(hero.index - 1, true));
  $("#hvNext").addEventListener("click", () => show(hero.index + 1, true));
  $("#hvDots").addEventListener("click", event => {
    const dot = event.target.closest("button[data-i]");
    if (dot) show(Number(dot.dataset.i), true);
  });

  // arrow keys while the hero has focus
  root.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") { show(hero.index - 1, true); event.preventDefault(); }
    if (event.key === "ArrowRight") { show(hero.index + 1, true); event.preventDefault(); }
  });

  // "Order now" puts that drink in the bag
  root.addEventListener("click", event => {
    const buy = event.target.closest("[data-hero-add]");
    if (!buy) return;
    const slide = buy.closest(".hv-slide");
    addToCart(buy.dataset.heroAdd, 1, slide ? $(".hv-product img", slide) : null);
  });

  // swipe on touch screens (horizontal only, so vertical scrolling still works)
  let startX = null, startY = null;
  root.addEventListener("touchstart", event => {
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
  }, { passive: true });
  root.addEventListener("touchend", event => {
    if (startX === null) return;
    const dx = event.changedTouches[0].clientX - startX;
    const dy = event.changedTouches[0].clientY - startY;
    startX = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(hero.index + (dx < 0 ? 1 : -1), true);
  }, { passive: true });

  // pause rules
  root.addEventListener("mouseenter", () => { paused = true; clearTimeout(timer); });
  root.addEventListener("mouseleave", () => { paused = false; schedule(); });
  root.addEventListener("focusin", () => { paused = true; clearTimeout(timer); });
  root.addEventListener("focusout", () => { paused = false; schedule(); });
  document.addEventListener("visibilitychange", schedule);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; schedule(); }, { threshold: .25 }).observe(root);
  }

  const begin = () => { started = true; schedule(); };
  if (window.__loaderDone) begin();
  else window.addEventListener("loader-done", begin, { once: true });

  show(hero.index);
})();


// ---------- stats: numbers count up the first time they scroll into view ----------
(function statsCountUp() {
  const numbers = $$("[data-count]");
  if (!numbers.length) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  function run(el) {
    const target = Number(el.dataset.count) || 0;
    if (calm.matches || target <= 1) { el.textContent = target; return; }
    const start = performance.now();
    const DURATION = 1100;
    const tick = now => {
      const t = Math.min(1, (now - start) / DURATION);
      el.textContent = Math.round(target * (1 - Math.pow(1 - t, 3)));   // ease-out
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  if (!("IntersectionObserver" in window)) {              // numbers already show their final value
    numbers.forEach(el => el.closest(".sx-item")?.classList.add("counted"));
    return;
  }
  const seen = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.closest(".sx-item")?.classList.add("counted");
      run(entry.target);
      observer.unobserve(entry.target);
    });
  }, { threshold: .6 });
  numbers.forEach(el => seen.observe(el));
})();


// ---------- welcome page: a full-screen transition (not part of the scrolling page) ----------
// Beans close in around the logo (welcome page) and open back out to reveal the ad page.
//   page opens  -> welcome shows, then opens by itself (or on scroll down / swipe up / any key)
//   scroll UP at the very top of the ad page -> beans close in and the welcome page comes back
(function welcome() {
  const cover = $("#cover"), box = $("#coverBeans"), logo = $("#coverLogo"), cue = $("#coverCue");
  if (!cover || !box || !logo) return;
  const root = document.documentElement;

  let seed = 21;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Real coffee-bean photos (transparent PNG). Each file shows one bean or a small group.
  // To change the look, swap these links, or use files from your own images folder.
  const BEAN_PHOTOS = [
    "https://wallpapers.com/images/hd/dark-roast-coffee-bean-png-05242024-prmhtgro8681p2d8.png",
    "https://wallpapers.com/images/hd/coffee-bean-vector-png-32-jv2e2ah0iyii5bv7.png",
    "https://wallpapers.com/images/hd/light-roast-coffee-bean-png-39-cmodskogvu8qw4ot.png",
    "https://wallpapers.com/images/hd/coffee-bean-set-png-93-cjdzr6rqb5nk4ui7.png"
  ];

  // beans, laid out in diagonal sprays; each remembers where it flies in from
  // (fewer, bigger beans than before: every photo is a whole bean or a handful of them)
  const items = [];
  let html = "";
  for (let i = -2; i < 8; i++) {
    const x0 = i * 17 - 6, y0 = 112, ang = (-38 + (rand() - .5) * 10) * Math.PI / 180;
    for (let t = 0; t < 200; t += 19 + rand() * 11) {
      const x = x0 + Math.cos(ang) * t * 0.62 + (rand() - .5) * 5;
      const y = y0 + Math.sin(ang) * t + (rand() - .5) * 5;
      if (x < -6 || x > 106 || y < -8 || y > 108) continue;
      const dx = (x - 50) / 30, dy = (y - 50) / 36;
      if (dx * dx + dy * dy < 1) continue;                 // keep the middle clear for the emblem and name
      const corner = Math.min(Math.hypot(x, y), Math.hypot(100 - x, y), Math.hypot(x, 100 - y), Math.hypot(100 - x, 100 - y));
      items.push({
        x, y, s: 9 + rand() * 9, rot: Math.round(rand() * 360), d: Math.min(1, corner / 70) * 0.55 + rand() * 0.15,
        photo: Math.floor(rand() * BEAN_PHOTOS.length), flip: rand() < .5 ? -1 : 1,
        dur: 7 + rand() * 6, delay: -rand() * 8
      });
    }
  }
  items.forEach(b => {
    // depth of field: big beans are close to the camera (blurred), small ones are far away (soft)
    const depth = b.s > 14.5 ? " near" : b.s < 11 ? " far" : "";
    html += `<i class="cb${depth}" style="left:${b.x.toFixed(1)}%;top:${b.y.toFixed(1)}%;--s:${b.s.toFixed(1)}vmin;--fx:${b.flip};--dur:${b.dur.toFixed(1)}s;--dl:${b.delay.toFixed(1)}s">` +
      `<img data-src="${BEAN_PHOTOS[b.photo]}" data-fallback="1" alt="" decoding="async" draggable="false"></i>`;
  });
  box.innerHTML = html;
  const els = $$(".cb", box);

  // The photos start loading only once the page is ready, so they never hold up the opening loader.
  let beansLoaded = false;
  function loadBeans() {
    if (beansLoaded) return;
    beansLoaded = true;
    $$("img[data-src]", box).forEach(img => { img.src = img.dataset.src; });
  }
  box.addEventListener("load", e => { if (e.target.tagName === "IMG") e.target.classList.add("ready"); }, true);
  // if a photo cannot load (no internet, link removed) show the drawn bean instead, so there are no holes
  box.addEventListener("error", e => {
    const img = e.target;
    if (!img || img.tagName !== "IMG" || !img.parentElement) return;
    img.parentElement.innerHTML = '<svg viewBox="0 0 100 130" aria-hidden="true"><use href="#bean"/></svg>';
  }, true);
  const startLoading = () => { if (!skipIntro) loadBeans(); };   // coming back mid-visit: wait until the welcome page is needed
  if (document.readyState === "complete") startLoading();
  else window.addEventListener("load", startLoading, { once: true });

  // small bean sprays kept in two corners of the ad page
  const fixed = $("#botanicals");
  if (fixed) {
    const spray = corner => {
      let out = "";
      for (let i = 0; i < 6; i++) {
        const t = i / 5, s = 4.2 + rand() * 2.8 - t * 1.2, along = t * 9, across = (rand() - .5) * 3;
        const x = corner === "tr" ? 99 - along * 0.8 + across : 1 + along * 0.5 - across;
        const y = corner === "tr" ? 16 + along * 1.6 + across : 97 - along * 1.2 - across;
        out += `<i class="fb" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--s:${s.toFixed(1)}vmin;--r:${Math.round(rand() * 360)}deg;--d:${(i * 0.1).toFixed(2)}s"><svg viewBox="0 0 100 130"><use href="#bean"/></svg></i>`;
      }
      return out;
    };
    fixed.innerHTML = spray("tr") + spray("bl");
  }

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = t => t * t * (3 - 2 * t);

  let pt = 0, pv = 0;            // target / shown progress: 1 = welcome page, 0 = ad page
  let bgForce = !skipIntro;       // keep the cover colour solid until the first reveal (no flash of the ad page)
  let cool = 0, last = performance.now(), leftTop = 0, painted = -1;

  function paint() {
    if (Math.abs(pv - painted) < 0.0003) return;
    painted = pv;
    els.forEach((el, i) => {
      const b = items[i], t = ease(clamp((pv - b.d * 0.6) / 0.4));
      const ox = (b.x - 50) * 1.4, oy = (b.y - 50) * 1.4;
      el.style.opacity = t;
      el.style.transform = `translate3d(${ox * (1 - t)}vw,${oy * (1 - t)}vh,0) rotate(${b.rot - 140 * (1 - t)}deg) scale(${0.3 + 0.7 * t})`;
    });
    const lt = ease(clamp((pv - 0.3) / 0.5));
    logo.style.opacity = lt;
    logo.style.transform = `scale(${0.6 + 0.4 * lt}) rotate(${-110 * (1 - lt)}deg)`;
    cover.style.setProperty("--lt", lt.toFixed(3));      // the name under the emblem fades in with it (see .cover-title)
    if (cue) cue.style.opacity = clamp((pv - 0.9) * 10);
    const showing = pv > 0.5;
    if (showing !== !!window.__welcomeShowing) { window.__welcomeShowing = showing; syncPanels(); }
    cover.style.opacity = bgForce ? 1 : clamp(pv * 4);
    cover.style.visibility = pv < 0.002 && !bgForce ? "hidden" : "visible";
    cover.style.pointerEvents = pv > 0.05 ? "auto" : "none";
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const step = dt * 0.85;                                   // ~1.2s for a full open/close
    pv += clamp(pt - pv, -step, step);
    if (bgForce && pv >= 0.999) bgForce = false;
    root.classList.toggle("welcome-open", pt > 0 || pv > 0.01);
    if (pt === 1 && pv > 0.7 && window.scrollY > 0) window.scrollTo(0, 0); // welcome is covering: reset the page underneath
    paint();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // The welcome page opens on a scroll DOWN, a swipe UP, a click, or Enter / Space / Esc / arrow-down.
  // Scrolling UP is never blocked any more (before, scrolling up near the top was hijacked and threw you
  // back to the welcome page, which felt like the page was fighting you).
  let lockOpen = 0, lockClose = 0;
  function openAd()  { const n = performance.now(); if (pt === 0 || n < lockOpen) return; pt = 0; bgForce = false; lockClose = n + 700; }
  const showingWelcome = () => pt > 0 || pv > 0.01;

  // first visit: the welcome page appears after the logo-cup loader, then opens by itself
  function begin() {
    if (skipIntro) return;                     // already played on this visit (or reduced motion)
    sessionSet(KEYS.intro, "1");
    pt = 1;
    setTimeout(() => { if (pt === 1) { lockOpen = 0; openAd(); } }, 3400);
  }
  if (window.__loaderDone) begin(); else window.addEventListener("loader-done", begin, { once: true });

  window.addEventListener("wheel", e => { if (showingWelcome() && e.deltaY > 0) openAd(); }, { passive: true });

  let ty = null;
  window.addEventListener("touchstart", e => { ty = e.touches[0].clientY; }, { passive: true });
  window.addEventListener("touchmove", e => {
    if (ty === null || !showingWelcome()) return;
    if (e.touches[0].clientY - ty < -20) { ty = null; openAd(); }
  }, { passive: true });

  window.addEventListener("keydown", e => {
    if (!showingWelcome()) return;
    if (["ArrowDown", "PageDown", " ", "End", "Enter", "Escape"].includes(e.key) && !e.target.closest("button, a, input, textarea, select")) {
      e.preventDefault();
      openAd();
    }
  });

  if (cue) cue.addEventListener("click", openAd);
  cover.addEventListener("click", openAd);

  // clicking the logo goes back to the top of the page
  $$(".logo").forEach(a => a.addEventListener("click", e => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }));

  // the corner bean sprays only live on the ad page
  function fade() { if (fixed) fixed.style.opacity = String(clamp(1 - window.scrollY / (window.innerHeight * 0.7))); }
  window.addEventListener("scroll", fade, { passive: true });
  fade();
})();

// Coming back from paying: the practice wallet or the GCash / Maya app sends the phone to index.html?pay=LV-000123.
// Show that order (paid = thank you + receipt; still waiting = the payment screen again).
(async function returnFromPayment() {
  const number = new URLSearchParams(location.search).get("pay");
  if (!number) return;
  try { history.replaceState(null, "", location.pathname + location.hash); } catch { /* ignore */ }
  if (!Store.user || Store.user.role !== "customer") return;
  try { await loadOrders(); } catch { return; }
  const order = getOrders().find(o => o.number === number);
  if (!order || (getStatus(order) === "Cancelled" && order.paid !== true)) return;

  // Paid (the server says so) and the customer has not seen the thank-you yet: confirming screen, then THANK YOU.
  let thanked = false;
  try { thanked = !!sessionStorage.getItem("juviruThanked:" + number); } catch { /* ignore */ }
  if (order.paymentMethod === "cashless" && order.paid === true && !thanked) {
    await finishPayment(order, { progress: true });
    return;
  }
  openCart("done");
  showDone(order);
})();
