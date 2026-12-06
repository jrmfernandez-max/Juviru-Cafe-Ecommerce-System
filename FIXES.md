# Juviru Café — what was fixed (round 2)

> **Honest note:** the 51-issue list from the first audit was lost when our chat was reset, so this checklist was
> **rebuilt by re-checking the code**, area by area (Everywhere / Customer / Courier / Admin). Your original numbers (X-1, C-1, K-1, A-1 …)
> may not match one-to-one. If you still have the old list, send it and I will cross-check it line by line.
> Every item below has an automatic test behind it (see the bottom).

## Key takeaway first

| Your request | What I did |
|---|---|
| "Lahat ng 51 issues gawin" | Fixed and tested everything below (4 areas) |
| "Ibalik yung realistic picture" | Menu photos are realistic again (cut-out photos + Unsplash backups). If a link ever fails, it falls back to your own drawings, never a broken image |
| "Old homepage may kulang / nawawala" | Put back the **announcement bar**, **reading-progress line**, **floating coffee beans**, and the **Our Story** menu link. The page also no longer goes blank when the menu is empty |
| "Bagong SQL, `database.sql`, lahat nandun na" | `database/database.sql` — database + tables + 8 menu items + admin + courier accounts, in **one** file |

---

## Everywhere (the whole website)

| # | Problem | Fix |
|---|---|---|
| X-1 | Menu, orders and accounts lived in each browser only, so the 3 pages never matched | One MySQL database + PHP API for everyone |
| X-2 | Passwords were readable in the page source | Passwords are stored hashed (bcrypt); nothing secret is in the JavaScript |
| X-3 | The browser decided the price | The server reads prices from the database; the browser only sends item + quantity |
| X-4 | Anyone could fake a request | Session cookie + CSRF token on every change |
| X-5 | An order could jump to any status | Server-side rules: Pending → Processing → Ready → (Out for delivery) → Completed, or Cancelled |
| X-6 | Two couriers could take the same order | The take is one atomic step in the database — only the first wins |
| X-7 | Times followed each device's clock | Saved in UTC, shown in local time (`Updated 3:05 PM`) |
| X-8 | When the connection dropped, nothing told you | A "No connection" banner appears, then "Back online"; refresh slows down while offline |
| X-9 | After a password change, other devices stayed signed in | Changing or resetting a password signs out every other device |
| X-10 | Panels and dialogs could not be used with a keyboard | Focus moves inside, Tab stays inside, **Esc** closes, focus returns to the button, the page behind is blocked |
| X-11 | Empty database = blank homepage | Friendly "menu is being set up" message, hero/best sellers hide, **Restore starter menu** button for the admin |

## Customer (index.html / script.js)

| # | Problem | Fix |
|---|---|---|
| C-1 | Announcement bar was missing | Back; shows open/closed, hours and delivery fee **from the server** |
| C-2 | Reading-progress line was missing | Back (`#scrollBar`) and grows as you scroll |
| C-3 | Floating coffee beans were missing | Back (`#beans`) |
| C-4 | No "Our Story" link in the menu bar | Added |
| C-5 | Scrolling up at the top was blocked (scroll hijack) | Removed. Wheel, ↑ and Page Up work normally |
| C-6 | The welcome page could come back by itself | It only shows once, on purpose |
| C-7 | Menu cards had a button inside a button (screen readers got confused) | Each card has one real "open" button |
| C-8 | Filter buttons did not say which was selected | `aria-pressed` on each |
| C-9 | The bag drawer was hidden visually but not for keyboard users | Closed drawer is `inert`; open drawer traps focus |
| C-10 | Prices changed or items sold out and the bag changed silently | A notice inside the bag says exactly what changed |
| C-11 | Customers could not cancel | **Cancel** on a Pending order (tap twice to confirm) |
| C-12 | Ordering the same thing again took many taps | **Order again** in My Orders |
| C-13 | Opening hours were typed in many places | One source: the server. Visit section, footer and stats follow it |
| C-14 | A broken picture link showed a broken image | Fallback chain: database photo → backup realistic photo → your local drawing → plain placeholder |
| C-15 | Hero broke if the featured drinks were deleted | It uses whatever items exist; hides only if the menu is empty |

## Courier (courier.html / courier.js)

| # | Problem | Fix |
|---|---|---|
| K-1 | Could not give an order back | **Give back** (only before the delivery has started) |
| K-2 | A courier could grab unlimited orders | Limit from `api/config.php` (`courier_max_active`, default 3) shown in the page |
| K-3 | Tabs worked only with the mouse | Arrow keys move between tabs; tabs announce `aria-selected` |
| K-4 | No sign when the connection was lost | Same "No connection / Back online" banner |
| K-5 | Couriers could touch orders that were not theirs | Server refuses it; only your own orders can be started/delivered |
| K-6 | Timestamps were unclear | `5 min ago · 3:05 PM` style |
| K-7 | Admin reset of a password did not log the courier out | It now does (and the old password stops working) |
| K-8 | Idle sessions stayed open forever | Staff sessions expire after 120 idle minutes (the 4-second auto-refresh does **not** count as activity) |
| K-9 | Login page keyboard/screen-reader gaps | Arrow keys switch Sign in / Create account; show-password button reports its state |

## Admin (dashboard.html / admin.js)

| # | Problem | Fix |
|---|---|---|
| A-1 | The top-right name was always the same | Shows the real signed-in name |
| A-2 | No "last updated" | `Updated hh:mm` clock |
| A-3 | Products could not be edited | **Edit** window (name, price, category, badge, picture, description) with messages for bad input |
| A-4 | No picture preview or warning | Preview + message under the field for bad links |
| A-5 | Deleting a product lost the menu forever | **Restore starter menu** button |
| A-6 | Orders could be cancelled with no reason | A "why?" window; the reason is saved and shown in the order details |
| A-7 | Cancelling was one accidental click | The status stays unchanged until you confirm in the window |
| A-8 | No date filter | All / Today / 7 days / 30 days |
| A-9 | No way to take data out | **Export CSV** (opens correctly in Excel, with Filipino characters) |
| A-10 | The order window rebuilt itself on every refresh, losing your selection | It no longer redraws while open |
| A-11 | Couriers' passwords could not be reset | **Reset password** (min. 8 characters, checked on screen) |
| A-12 | Dialogs not keyboard friendly | Focus trap, Esc, and focus **returns to the same button even after the list redraws** |
| A-13 | Dashboard numbers and table could disagree | Both come from the same server data |
| A-14 | Old orders broke when a product was deleted | Orders keep their own copy of the name and price |
| A-15 | Logging in repeatedly could guess passwords | Server lock after repeated wrong tries |
| A-16 | Messages were not read by screen readers | Toasts and form errors use live regions |
| A-17 | *(extra)* No way to replace the default admin password | **Change password** button (top-right of the dashboard): asks for the current password, checks the new one on screen, signs out other devices |

---

## Files that changed

`index.html`, `script.js`, `shared.js`, `auth.js`, `login.html`, `courier.html`, `courier.js`, `dashboard.html`, `admin.js`,
`home-extras.css` (new), `staff-extras.css` (new), `api/*`, `setup.php`, `database/database.sql` (new).
Your own `style.css`, `login.css`, `logo.png` and `images/` were **not touched** — the two new CSS files sit on top of them.

## How it was tested

| Test | Result |
|---|---|
| API test (login, roles, orders, status rules, couriers, throttling, hostile input, …) | 204 / 204 passed |
| Real-browser test, round 1 (login, order, dashboard, courier, live updates) | 38 / 38 passed |
| Real-browser test, round 2 (everything in this file) | 72 / 72 passed |
| `database.sql` imported **twice** into a fresh database, then signed in as admin and courier, registered a customer and placed an order | passed |

## What I could NOT test here (be aware)

1. **Real MySQL/XAMPP** — my test machine has no MySQL, so I tested the same SQL through SQLite. The file uses plain, standard MySQL; it should import cleanly, but your first import is the real proof.
2. **The photo links** (Unsplash / wallpapers.com) — my test machine has no internet. If any link is blocked or removed later, the fallback chain shows your local drawing instead.
3. **"Dating realistic picture"** — I could not see your old pictures, so I restored the realistic photo style. If you meant a specific picture, tell me which and I will put exactly that one.

---

## Juviru update (rename, logo, beans, menu)

| What you asked | What changed |
|---|---|
| Rename the website to **Juviru** | Every page, title, logo text, footer, hero, dashboard/login/courier header, CSV file name (`juviru-orders-…`), browser keys, database name (`juviru`), session name. The product `la-verja-latte` is now `juviru-latte` ("Juviru Latte"). |
| Nicer logo | New emblem: a lowercase **j** with a coffee-bean dot and two steam curls inside a dark-brown seal with the ring text "JUVIRU CAFÉ · EST. 2026". Same artwork on all four pages and as the browser-tab icon. Files: `logo.png`, `logo.svg`, `logo-mark.svg`. (Your old `logo.png` was kept as `logo-la-verja-old.png`.) |
| Remove the coffee beans on the side | The beans that fly in at the left/right edge while you scroll are gone (the code and the `#beans` layer). The beans on the first cover screen were left as they are. |
| Add more products | 6 new items → 14 total: Caramel Macchiato, Vanilla Latte, Hazelnut Latte, Café Mocha, Mango Shake, Cheesecake Slice. Each has a realistic photo link and a local drawing in `images/products/`. |
| Hero tagline sat on top of the drink photo | The photo is slightly smaller on wide screens and the tagline sits under it. |
| Pictures in "Our house latte" / "Fuel your day" were drawings | Those five pictures now start as the real photos (the same ones as the menu) instead of the drawings. The drawing is only the last backup if no internet. |
| Old database still showed the old 8 items | **No re-import needed.** The first time the menu loads, an older database upgrades itself once (`api/upgrade.php`): `la-verja-latte` becomes `juviru-latte` (old orders keep pointing at it), the 6 new items are added, and the menu order is tidied. It never brings back an item you deleted on purpose. |

---

## Delivery options + your own logo

| What you asked | What changed |
|---|---|
| "Deliver in" → **Priority • < 45 mins / Standard • 45 mins / Saver • 60 mins / Order for later** (with your reference screenshot) | The dropdown is now 4 cards like the reference. Each has its own **delivery fee**: Priority ₱80, Standard ₱60, Saver ₱50, **Order for later has no price (₱0)**. **Standard is picked by default.** Pick up / Dine in have no fee, so the prices hide for them. The **server** works out the fee from the option (nobody can change it from the browser). Change names/fees in `api/config.php` (`when_options`, `when_fees`, `when_notes`). |
| (needed so "Order for later" makes sense) | Choosing "Order for later" opens a **time picker for today** (every 30 minutes, first slot at least 1 hour from now, last slot 30 minutes before closing). The server checks it too. The saved text looks like `Order for later • 3:30 PM`. Old orders keep their old text and still display fine. |
| Replace all logos with the new one | Your logo (bean + JUVIRU) is now used in the header, footer, "Visit us" section, hero badge, login page, courier page, admin dashboard and the browser-tab icon. Files: `logo.png` (full logo), `logo-mark.png` (bean only), `favicon.png`. On dark areas (footer, admin sidebar, courier header) the bean sits on a soft cream circle so its real colours stay visible. The old drawn seal and `logo.svg` / `logo-mark.svg` are removed from the project. |

---

## Round 3: back to top, cancel reason, phone logo

| What you reported | What changed |
|---|---|
| "Back to top" did nothing | The link pointed at the header, but the header is fixed on screen, so there was nothing to scroll to. It now scrolls the page to the very top (smoothly). |
| Cancelling must need a reason | Pressing **Cancel order** now opens a small form: pick a reason (required) and add details (required when you pick "Other"). The server refuses a customer cancellation without a reason, so it can't be skipped. The reason is saved as `Customer: <reason>`, the café sees it in the dashboard, and the customer sees it on the cancelled card. What the customer types is kept while the list refreshes by itself. |
| Is the time real? | Yes. Order times and the "Order for later" slots come from the **server clock in Philippine time (Asia/Manila)**, not from the customer's phone. If the XAMPP computer's clock is wrong, the times will be wrong too, so keep the PC's date and time correct. |
| Logo too big on phones, overlapping the text | The "Visit us" logo is now sized by screen: about 380 px on desktop, 290 px on tablets, 200 px on phones. (Before, an old style forced it to fill the whole column.) It no longer touches the text. |
| "Order for later" still showed a price | Its delivery fee is now ₱0, so there is no price on the card **or** in the order summary. Change it in `api/config.php` (`when_fees`) if you want to charge for it. |
| (found while testing) | A list sent in place of text used to become the word "Array" and was accepted; it is now treated as empty text and refused. |

---

## Round 4: simpler checkout, cashless, pin my location

| What you asked | What changed |
|---|---|
| "Mas simple, hindi magulo" checkout (like the Muhera reference, but keep our own order summary) | The checkout still opens in the **same-size drawer**. It is now **numbered steps**: 1 How would you like your order? · 2 Delivery details · 3 When · 4 Payment. For **Pick up** the "Delivery details" step is hidden and the numbers fix themselves (1, 2, 3). **Dine in** has no "When" at all. The order summary at the bottom is yours, unchanged. |
| Delivery inspired by the reference: no Priority / Standard / Saver | Gone. There are only two choices: **As soon as possible** (shows "Arrives in about 45 min" for delivery, "Ready in about 15 min" for pick up) and **Order for later** (pick a time today). **One flat delivery fee: ₱50** for every delivery, including Order for later (so nobody can use "later" to skip the fee). Pick up / Dine in are free. Settings: `api/config.php` → `delivery_fee`, `when_options`, `eta_minutes`. Old pages or old orders that say Priority / Standard / Saver are still accepted and saved as "As soon as possible". |
| Detailed delivery form | Mobile number, **Street + barangay**, **City / municipality**, **Province**, **Country** (fixed: Philippines). The server still stores one joined address (`Blk 5, Barangay Poblacion, Silang, Cavite, Philippines`), so couriers and admin see it as before. |
| "Pin my current location, auto-generate the address so the customer doesn't type" | A **Use my current location** button. The browser asks permission, then the page reads the street, barangay, city and province from OpenStreetMap and fills the three boxes. The barangay is the last part (e.g. `Ninoy Aquino Circle, Purok 157, San Jose, Tolentino West`), and the customer should still check it and add the house number. A **map with a pin** appears: the customer can drag the pin (or tap the map) if it is not exactly at the door and the address updates. The exact pin is saved with the order. If the location is blocked or there is no internet, the page says so and the customer just types the address (that always works). |
| "Gcash demo only, cashless na lang" | Payment is **Cash** or **Cashless** ("No cash needed"). The word GCash is gone. Old orders that say GCash show as Cashless. |
| "Adjust mo rin kay courier and admin" | **Courier:** each card shows a clock chip (**ASAP** or **Later · 8:30 PM**) and the map chip becomes **Open pin** (opens the exact spot in Google Maps) when the customer used the pin. **Admin:** the order list shows the same ASAP / Later badge, the order details show a **Map pin** link, and the CSV export has two new columns: **When** and **Map pin**. |

### Be aware
- The location button and the map need **internet**, and the browser only shares location on **https or `localhost`** (not on `http://192.168...`). On a phone through your Wi-Fi, the button will say to type the address instead. That is a browser rule, not a bug.
- Address lookup uses the free OpenStreetMap service (about 1 request per second is its rule). Fine for a school project / small café; a busy shop would need its own paid geocoder.
- The ETA texts (45 min / 15 min) are **my defaults**. Change them in `api/config.php` → `eta_minutes`.
- **No re-import needed** for the pin: the first time an order with a pin arrives, an older database adds its two columns (`lat`, `lng`) by itself. A fresh `database.sql` already has them.
- `images/decor/` (from the hero idea you rejected) is unused. You can delete that folder.

### Tested
Backend 254 checks, customer + staff pages in a real browser 62 + 102 checks (fake GPS and a fake address service in the sandbox). The real map and the real OpenStreetMap lookup were checked live on your localhost.

---

## Round 5: Cashless = pay first, receipt, no-shows

| What you asked | What changed |
|---|---|
| "Papipiliin muna kung cashless or card, tapos QR, tapos confirmation" | After **Place order** with Cashless, the drawer shows **Pay for your order** (no thank-you yet): 1) **Cashless or Card** 2) if Cashless: **GCash or Maya**, then a **QR code** with the amount 3) press **I've paid**. If Card: a card form (**16 digits**, name, expiry, CVV; checked in the browser, never sent or saved). Same for **Delivery, Pick up and Dine in**. The QR is made by the website itself (`qr.js`, no internet). |
| "Tsaka ka mag thank you if paid na" | The **Thank you** screen, the order number and the tracker only appear **after** payment. Cash orders still thank the customer right away (nothing to pay online). |
| "May receipt under ng confirmation, pwedeng i-save o i-screenshot" | After paying: a **receipt** (PAID, order no., date and time, paid with, reference, type, address, items, delivery fee, total) and a **Save receipt as image** button (downloads a PNG). |
| Not paid yet / left the screen | **My orders** shows "Waiting for payment" and a **Pay now** button. The café **cannot start** an unpaid Cashless order. Unpaid after **15 minutes** = cancelled by itself. |
| "What if hindi kinuha / hindi sumulpot?" (Pay at the counter) | A cash Pick up / Dine in order that is **Ready but not collected after 30 minutes** is cancelled as a **No-show**. Admin has a cancel reason "Customer did not show up (no-show)" and an "Awaiting payment" badge. Settings: `api/config.php` -> `pay_window_minutes`, `collect_window_minutes`. |

### Be aware
- **No real money moves.** This is a school project: the QR is a sample code (not a real GCash / Maya payment) and no card is charged. For testing the card form use `4242 4242 4242 4242`, any future date, any CVV.
- The database gets one new column (`orders.paid_at`) by itself the first time it is needed. Cashless orders that already existed count as paid.

---

## Round 6: GCash / Maya pay by themselves (no "I've paid" button)

| What you asked | What changed |
|---|---|
| "Anong I've paid button?" | **Gone.** The server creates the payment and the page asks "paid yet?" every 3 seconds. The moment it is paid, the Thank-you, tracker and receipt appear by themselves. The café side sees "paid" at the same time. |
| "Diretso sa app na pag PHONE, pag PC QR pa rin" | **Phone / tablet:** tap GCash or Maya and the app opens straight away. **Computer:** a QR code is shown. If the phone comes back to the website, it shows the receipt. |
| "General QR" | In real mode (PayMongo) a computer gets **one QR Ph code** that any bank or e-wallet app can scan. |
| Safety | A customer can no longer say "I paid with GCash" by themselves: only the payment itself can mark it paid. If the payment arrives after the order was cancelled, the order history says "refund it". |

Two modes in `api/config.php` -> `payments`:
- **demo** (default): a **practice wallet** page (`pay.html`) stands in for the GCash / Maya app. No real money. Good for the school demo.
- **paymongo**: real payments through PayMongo. See README section 3b.

### Be aware
- **The PayMongo mode has not been run against the real PayMongo** (the test machine has no internet). It follows PayMongo's documentation and passes all tests against a fake PayMongo. Try it with the test key first. QR Ph codes made with test keys are live codes: don't pay them.
- For a **real phone** to open the demo wallet, the phone and the PC need the same Wi-Fi and the site must be opened by the PC's network address (see README 3b). On one computer, use "Can't scan the QR code?".
- Needs PHP **cURL** for PayMongo (on in XAMPP by default). New table `payments` is created by itself.
- Not built: webhooks (not needed, the server asks PayMongo), card payments through PayMongo (a real card needs PayMongo's own card form), refunds.

---

## Round 7: the café only sees paid Cashless orders, card "Processing…", a smaller checkout

| What you asked | What changed |
|---|---|
| "Pag nag pay thru card or QR, dapat automatic paid na" | It already was automatic for the customer. Now the **café side matches**: a Cashless order that is not paid is **not shown to the admin at all** (no "Awaiting payment" row, no "Mark as paid" button). When the payment arrives the order appears by itself, already paid, with the "New order" message. The dashboard numbers (counts, pending value) also ignore unpaid Cashless orders. The old "confirm by hand" method was **removed** from the server too. |
| Card flow for the presentation | Pressing Pay on the practice card form shows **"Contacting your bank…"** then **"Confirming your payment…"** (about 2 seconds), then the thank-you and receipt. The button is locked meanwhile, so it can't be pressed twice. No card data is ever sent. |
| "Check out tab, ang laki ng laman, ayusin para makita agad" | The checkout is **compact**: smaller title, headings, boxes and spacing. "Use my current location" sits on one line with its note. **City / Province / Country** share one row (the country is hidden on a phone because it never changes). On a phone the two choices (When, Payment) stay **side by side**. Pick up and Dine in now fit in one screen on a computer; Delivery almost does. On a **short laptop screen** the card form used to run below the fold (Expiry, CVV and the Pay button were hidden): the Pay button now stays in view, and the pay screen is smaller. All styles are in `home-extras.css` (your `style.css` was not touched). |
| "Gumawa ng example sa card pay para gumana" | The card form has a **Use sample card** link: one tap fills `4242 4242 4242 4242`, a name, an expiry that is always in the future (December, 4 years ahead) and CVV `123`. Then just press **Pay**. The long hint text under the form was removed. |
| Small fix found while checking | The **CVV** box on the card form ran past the edge of the drawer. Fixed. |

### Be aware
- A Cashless order is only visible to the café after payment. If a customer says "I paid" but the order is not on the admin page, the payment did not arrive: nothing can be marked by hand (on purpose).
- Late payment (after the order was cancelled) stays visible to the café as **Cancelled + "Please refund it"** in its history.

---

## Round 8: closed hours + delivery options back (open hours)

| What you asked | What changed |
|---|---|
| "Gawin mong unavailable ang as soon as possible sa tatlong category at dine in kapag store close hours" | While the café is **closed**: **Dine in** is greyed out ("Closed now"), **As soon as possible** is greyed out for Pick up, and the three delivery speeds are greyed out for Delivery ("Unavailable while we're closed", prices crossed out). Only **Order for later** is left, and it is ticked for you (for Delivery it moves to the top so it can't be missed). A calm yellow note explains it. If Dine in was your usual choice, you land on Pick up (your usual choice is kept for when we open). When the café opens or closes while the page is open, everything updates by itself. **The server refuses the same things**, so nobody can get around the page. |
| "Kapag open hours, yung second pic yung sundan para sa delivery options" | For **Delivery** while open: 4 cards like your reference, one per row: **Priority • < 45 mins ₱80** ("Shortest waiting time to get your order."), **Standard • 45 mins ₱60** (ticked first), **Saver • 60 mins ₱50**, **Order for later ₱60**. The summary and the Place order button follow the card. The **server works out the fee itself** from the card (a customer can't send their own fee). The admin and courier see the speed (for example "Standard • 45 mins"). Pick up keeps *As soon as possible* / *Order for later* with no fees. |
| "Gumamit ka common sense" (my choices, change them in `api/config.php`) | **Order for later costs ₱60** (the same as Standard), so "later" is not a way to skip the fee. **Order for later while closed** is allowed for **today only** (from 8 AM until 30 minutes before closing). After the last slot (for example at 10 PM) the button says **Closed for today** and nothing can be ordered until the café opens. The announcement bar now says "Delivery from ₱50". |
| (needed for the tests) | New test-only switch `LAVERJA_TEST_CLOCK=HH:MM` (set a fake café clock; it does nothing when it is not set). |

### Be aware
- The reference picture also showed **"Distance from you: 5.0 km"**. It is **not** built: it would need the café's exact map position. The fees are fixed per speed, not per distance.
- **Tomorrow's time slots are not built.** After closing time nobody can schedule anything until the café opens again.
- The old rule "one flat ₱50 for every delivery" (Round 4) is replaced by the fees above. Old orders keep their old fee.

---

## Round 9: the full workflow (customer → staff → courier → customer), Staff page, Inventory, live map

### What changed, by role

| Who | What changed |
|---|---|
| **Customer** | **Sign out asks first** ("Are you sure you want to sign out?" Cancel / Confirm Sign Out). **The bag is per account**, saved on the server: it is emptied on sign-out, another account never sees it, and a guest's bag joins the account on sign-in. **Delivery options redesigned** (icon cards for Delivery / Pick up / Dine in, radio rows with a fee pill for the speeds, bigger tap areas). **Fast checkout**: the fake 2-second card wait is gone; "Place order" shows a progress bar and finishes in well under 5 s. **GCash (blue/white) and Maya (black/green)** tiles, buttons and wallet page. **"Can't scan the QR code?"** opens the payment in a **new tab**; when the **server** confirms the payment, that tab closes, the main tab shows **"Confirming your payment…"** (about 2.5 s, with a progress bar), then a centred **THANK YOU FOR YOUR ORDER!** screen with **PAID** (Your payment has been successfully received. We appreciate your purchase!). Pop-up blocked? A note with a plain link appears. Order cards now say what is happening: *Order received* → **"Alright! We got your order! Your order is now processing."** (no more cancelling) → *on the way* with the **live map** → **ORDER DELIVERED** with date and time. The word "demo" is gone from every customer screen. |
| **Staff (new page `staff.html`)** | **Orders Management** (confirm, assign a courier, cancel with a reason, live map, proof photo, history of each order) and **Courier Management** (add, edit, reset password, switch off), moved here from the admin. The assign list shows only couriers who are timed in and under the delivery limit, **earliest time-in first**. Alerts for new / paid / delivered / failed orders. |
| **Courier** | New design, nav **My Deliveries · History · Alerts · Profile**. "On your list" shows **only the signed-in courier's** orders. Time in / out, Start delivery (shares **real GPS**), **proof photo required** (the "Mark as delivered" button stays locked and the server refuses too), Delivered moves the order to History and stops tracking. The "Failed attempts" counter is gone. Standard profile form (photo, contact details, address, emergency contact, vehicle and licence details). |
| **Admin** | "Administrator Store Management" label removed. **Products → Inventory**: stock tiles, Low / Out indicators, add / edit, **Stock In / Stock Out / Recount** with a required reason, a full **stock history** (filters: product, In/Out, dates, search), **Archive / Restore** instead of delete. **Whole-peso prices only** (100–9,999; no decimals, negatives or letters; checked in the page **and** on the server). **Orders History** (search, status / type / payment / date filters, proof photo, CSV). The **Orders** and **Couriers** tabs moved to Staff; the **Activity** tab is gone. (The Staff tab was removed in Round 10.) |

### Statuses
Order: **PENDING → PROCESSING → OUT FOR DELIVERY → DELIVERED** (Pick up / Dine in: Pending → Processing → Ready → Completed). Payment is separate: **UNPAID · PENDING PAYMENT · PAID · FAILED · REFUNDED**. Every change is checked by the server, time-stamped, attributed to who did it, and notified.

### Database changes and how to apply them
**Nothing to import.** The new tables and columns are created by the server the first time it runs (`ensure_extras()` in `api/routes/extras.php`): `stock_log`, `notifications`, `reviews`, `courier_attendance`, `courier_profiles`, `delivery_proofs`, `courier_locations`, `carts`, and `products.archived_at`. Old orders are tidied once (a delivery that was "Ready" becomes "Processing"; a delivery that was "Completed" becomes "Delivered"). **Back up the database first** (phpMyAdmin → Export), then open the site once as admin. Proof photos go to `private/proofs/` (blocked from direct download).

### Files
- **New:** `staff.html`, `staff.js`, `staff-page.css`, `courier-page.css`, `admin-page.css`, `tracker.js`, `api/routes/ops.php`, `api/routes/cart.php`.
- **Changed:** `index.html`, `script.js`, `home-extras.css`, `shared.js`, `auth.js`, `courier.html`, `courier.js`, `dashboard.html`, `admin.js`, `admin-extras.js`, `pay.html`, `wallet.js`, `wallet.css`, `api/*` (orders, products, couriers, stats, extras, validate, config, index), `README.md`, `FIXES.md`.
- **Not touched:** `style.css`, `login.css`.

### Tests run (in a sandbox, Chrome + PHP on SQLite)
Workflow API **130/130** · Inventory API **75/75** · Staff page **48/48** · Courier page **61/61** · Admin dashboard **91/91** · Customer side **75/75** · **End-to-end journey with four separate accounts 36/36** (customer → staff → courier → customer → admin, including proof photo, live map, inventory sync and the sign-out dialogs) · Pay-first checkout (QR, phone, PayMongo against a fake PayMongo) **74/74** · Closed-hours checkout **26/26**.

### Be aware (honest limits)
- **Not tried on a real MySQL here.** The test machine has no MySQL, so everything was run on SQLite. The SQL was written to work on both (no SQLite-only functions, ints cast for LIMIT, `FOR UPDATE` on MySQL), but **do one practice run on your XAMPP before presenting**.
- **The map was not drawn in the test machine** (no internet there). It needs internet in the browser (Leaflet + OpenStreetMap); without it, the panel still shows the rider's status and a Google Maps link. Set the real café position in `store_location` (`api/config.php`).
- **GPS** needs `https://` or `http://localhost` (see README section 3).
- **GCash / Maya official logos are not used** (copyright): the tiles use their colours and a letter mark only.
- **Payments are the practice wallet** unless PayMongo keys are set. The "paid" screen only appears after the **server** says paid; a message from the other tab is only a hint to ask the server.
- **One practice staff account is built in:** `juviru@staff.cafe` / `12345678` (`seed_staff` in `api/config.php`). It is created the first time someone signs in with that email, and an existing account is never changed. The password is weak on purpose for the practice run: change it (circle → Settings), or delete the `seed_staff` block, after the presentation. The admin page has no Staff tab any more (Round 10); the old admin-only API routes for staff accounts still exist but nothing on the page uses them.
- **Courier profile** being incomplete shows a banner and a badge; it does not block the courier.
- **Prices** must be 100–9,999 whole pesos. An older item with another price keeps it until edited (the edit form says so).
- A product with no stock number yet is "not counted" until its first **Stock In**; after that it cannot go below 0.
- `window.close()` is the browser's decision: if it refuses, the payment tab says "You can close this tab" and the main page still moves on.
- The old tests `e2e.py`, `browser.js` and `browser2.js` describe the **old** flow (admin runs orders, decimal prices, delete) and are replaced by the new suites.


## Round 10: one circle menu everywhere, a loading screen on sign-out, a cleaner admin

| You said | What changed |
|---|---|
| "ang OA, pede namang no courier is available" | The staff's assign window now says only **No courier is available.** |
| "bakit may price diyan? dapat wala yan" (Order for later) | **Order for later is free**: no price on the card and **Delivery fee: Free** in the summary (`later_fee` is `0` in `api/config.php`; put a number there if you want to charge for it). The three speeds keep their prices, and "Delivery from ₱50" ignores "later". |
| "pag nag sign out mag lo-loading mga 2–3 seconds, then bagsak sa home page" | Every role: **Log out → "Are you sure?" → Signing you out… (logo, spinner and a bar, 2.5 seconds) → the home page.** Nothing behind it can be clicked, and the live updates are paused so the page is not pulled to the login page. The website saves the bag first. |
| "tanggalin mo na yung Staff sa admin page" | The **Staff** tab and its section are gone from the admin dashboard. The staff login is `juviru@staff.cafe` (see below). |
| "yung refresh, tanggalin mo na" | The **Refresh** button is gone from the admin and staff pages (the pages already update by themselves every few seconds). |
| "ang random ng place ng change password" | The loose **Change password** button is gone. It lives in **My Profile** (circle → Settings), as a normal form. |
| "dapat napipindot yung Administrator… settings and log out… ganun din staff, courier, customer" | The **circle** is a button on **every** page. **Admin / Staff:** Settings, Log out (the sidebar "Sign Out" is gone). **Courier:** the circle replaces the "Sign out" button; Settings opens the **Profile** tab. **Customer:** the "Hi, …" button now has a circle with your letter; the menu is **My orders, Settings, Log out** (My orders stays because that is how a customer opens their orders; the old "Sign out" button inside that window is gone). **Settings** = your profile + change password. |

How it works: `shared.js` has one `mountAccountMenu()` (keyboard: Arrow keys, Esc, Tab; closes on a click outside; stays inside the screen on a phone) and one `signOutAndGoHome()`; the pages only say what the items do. On a phone the circle shows only the letter.

### The staff login
`juviru@staff.cafe` / `12345678` is made automatically the first time somebody signs in with that email (`seed_staff` in `api/config.php`; `seed_staff_account()` in `api/routes/auth.php`). It never changes an account that already exists. The password is weak: change it in Settings, or delete the block, after the presentation.

### Files
- **New:** none.
- **Changed:** `shared.js`, `admin.js`, `staff.js`, `courier.js`, `script.js`, `dashboard.html`, `staff.html`, `courier.html`, `index.html`, `login.html` and `pay.html` (version number only), `staff-extras.css`, `courier-page.css`, `home-extras.css`, `api/config.php`, `api/bootstrap.php`, `api/routes/auth.php`, `api/routes/orders.php` (comment), `README.md`, `FIXES.md`. Version is now `?v=20261125c` so the browser loads the new files (press Ctrl+F5 once if a page still looks old).
- **Not touched:** `style.css`, `login.css`.

### Tests run (Chrome + PHP on SQLite)
New: account menus on all four pages, the loading screen (about 2.5 s, ends on the home page), no Refresh / Staff tab / loose Change password, Settings pages with a working change-password form, "No courier is available.", "Order for later" with no price: **44/44**. Re-run after the change: workflow **130/130**, inventory **75/75**, staff page **49/49**, courier page **61/61**, admin dashboard **97/97**, customer side **77/77**, end-to-end journey **36/36**, pay-first checkout **74/74**, closed-hours checkout **26/26**.


## Round 11: one "Show", no repeated cards, "Notifications", the three couriers, a right-side Profile

| You said | What changed |
|---|---|
| "remove mo na yung mata. dapat show lang tlga sa lahat ng page" | The **eye** was not ours: Edge draws its own "reveal" icon inside every password box. It is switched off everywhere, and **every** password box now has the same text button: **Show** (it says **Hide** while the password is visible). This includes boxes the page draws later (add courier, reset password, change password). The sign-in page already had its own Show and is not doubled. The card CVV has none (it is not a password). |
| "avoid sana na redundant ang pangit tingnan" | The four number cards on the Staff **Orders** page (Pending / Processing / Out for delivery / Finished today) repeated the filter chips right below them, so they are gone. The **chips already show the counts**, and **Pending** turns amber while an order is waiting. On the Settings pages the big title no longer says "Settings" twice. |
| "yung alerts dapat name niyan is notification kahit saang page" | **Notifications** everywhere: the Staff bell and its popup, the courier tab and the courier's empty message, and the "N new notifications" toast. |
| (screenshot) the notifications popup was covered by the cards under it | Fixed. The top bar is now a layer above the page sections (but still below the dimmed backdrop and the windows, so every window's X still works). |
| "mag create ka ng tatlong courier account… Vince Leonardo Midel, Justine Arciaga, John Russel Fernandez… username Vince, Justine, Russel" | Made by `seed_couriers` in `api/config.php` (see README, section 1). Password for all three: `Juviru2026` (change it under Settings). Only the **work details** are filled in (Employee ID, motorcycle and model, plate, license: practice values). **Phone, email, address and picture are empty** for you to fill in. Usernames work in any capitalization. |
| "yung complete address is parang drop down… Cavite… municipality, Block Street, zip code" | The courier's address is now **Province → City / Municipality** (drop-downs) → **Barangay** → **ZIP code** (filled in for you, you can change it) → **Block, lot and street**. Province and city lists are in `ph-address.js` (Batangas, Cavite, Laguna, Metro Manila, Rizal; **Other (type it)** for anywhere else). The server checks the parts too and keeps the full address line for the Staff page. |
| "yung info lang is phone number, email address…" | The courier's form is shorter: About you (name, phone, email), Address, Work details (Employee ID, vehicle, **make and model**, plate, license, username). **Emergency contact is removed.** The profile is "complete" without a photo; the photo is the last thing it asks for. |
| "magaganda yung mga motor" | Honda ADV 160 (Matte Black), Yamaha NMAX 155 (Pearl White), Yamaha Aerox 155 (Racing Blue). The model shows on the Staff courier cards, in the assign list and in the courier's profile. |
| "yung view ng profile dapat nasa right side. pag clinick yung bilog lalabas profile then settings… sa profile view lang yon tapos kasunod non is log out" | The circle menu is **Profile, Settings, Log out** (customer: Profile, My orders, Settings, Log out). **Profile** opens a **read-only view that slides in from the right** (Esc, the X or a click outside closes it; "Edit in Settings" jumps to the form). **Settings** is where details and the password are changed. |
| "dapat clickable rin yung juviru profile… ganon din sa admin at customer" | The "Juviru Staff / Staff" chip (and the Administrator chip) is the same button as the circle: click it for the same menu. Admin, Staff and Customer can now change their **full name** in Settings (the sign-in name or email stays). |

### Be aware
- The three couriers' password `Juviru2026` is written in `api/config.php`. Change it after the presentation, or delete the `seed_couriers` block.
- An existing `justine` account (from `database.sql`) keeps its own password, email and phone; only its name and work details are filled in, and only if they were empty.
- The address list covers Batangas, Cavite, Laguna, Rizal and Metro Manila only (other places use **Other (type it)**). The ZIPs come from a Philippine Postal Corporation list and have not been checked town by town, so the courier can edit the ZIP.
- The practice motorcycle plates and license numbers are invented.
- The letter inside the circle in the menu and the Profile view was invisible on the first draft (a CSS clash). Fixed and tested.

### Files
- **New:** `ph-address.js`.
- **Changed:** `shared.js`, `admin.js`, `staff.js`, `courier.js`, `script.js`, `dashboard.html`, `staff.html`, `courier.html`, `index.html`, `login.html` and `pay.html` (version number only), `staff-extras.css`, `staff-page.css`, `courier-page.css`, `home-extras.css`, `api/config.php`, `api/index.php` (new route `auth/profile`), `api/routes/auth.php`, `api/routes/extras.php`, `api/routes/ops.php`, `README.md`, `FIXES.md`. Version is now `?v=20261125d` (press Ctrl+F5 once).
- **Database:** nothing to import. The new courier columns (`addr_province`, `addr_city`, `addr_barangay`, `addr_street`, `addr_zip`, `vehicle_model`) are added by the server by itself the first time it runs.
- **Not touched:** `style.css`, `login.css`.
- Tests only: `LAVERJA_NO_SEED=1` turns the three couriers off so they do not show up in other test databases.

### Tests run (Chrome + PHP on SQLite)
New: the three couriers (logins, work details, blank phone / email / address, the address parts, adopting an old account, a removed courier stays removed, name edit for customer and admin): **44/44**. Re-run after the change (old checks updated, new ones added for Show / Hide, the address drop-downs, the right-side Profile view, Notifications, the popup layer, the letter in the circle): workflow **130/130**, inventory **75/75**, staff page **56/56**, courier page **83/83**, admin dashboard **105/105**, customer side **77/77**, account menus **60/60**, end-to-end journey **36/36**, pay-first checkout **74/74**, closed-hours checkout **26/26**. While re-running I found and fixed one mistake of my own: the first version of the Notifications fix put the top bar above the order window's X button.
