# Juviru Café — website + backend (PHP + MySQL)

Customer page, **staff page**, courier page and admin dashboard all read and write **one MySQL database** through a small PHP API (`api/`).
No more `localStorage` — what the customer orders is what the admin and courier see, live (refresh every ~4 seconds).

## 1. How to run it (XAMPP) — 4 steps

1. Put this folder at **`C:\xampp\htdocs\juviru`**.
2. Open **XAMPP Control Panel** → **Start** *Apache* and *MySQL*.
3. Open **http://localhost/phpmyadmin** → click **Import** → **Choose file** → pick **`database/database.sql`** → **Import**.
   (It creates the database `juviru`, the tables, the 14 menu items and the 2 staff accounts. It is safe to import again — it will not duplicate anything.)
4. Open **http://localhost/juviru/** — that's the website. Sign in at `login.html`.

> Already have the older database (before the Juviru rename)? You don't have to import again: the first time the menu loads it upgrades itself (renames the latte and adds the 6 new items). Your orders and accounts stay.

> Always open the site through `http://localhost/...`. Double-clicking `index.html` (a `file://` address) cannot reach PHP.

### Accounts that come with `database.sql`

| Role | Email / username | Password | Goes to |
|---|---|---|---|
| Admin | `admin@cafe.ph` (or `admin`) | `verja2026` | `dashboard.html` |
| Courier | `justinevincerussel@gmail.com` (or `justine`), the account that comes with the SQL file | `verja2026` | `courier.html` |
| Couriers (the group) | `Vince`, `Justine`, `Russel` (the capital letter does not matter) | `Juviru2026` | `courier.html` |
| Staff | `juviru@staff.cafe` (made automatically the first time you sign in with it. The admin page has no Staff tab any more, so this is the staff login; add or change the account in `seed_staff`, `api/config.php`) | `12345678` (weak: change it or delete the `seed_staff` block in `api/config.php` after the presentation) | `staff.html` |
| Customer | — | create one with **Create account** | `index.html` |

**Change both passwords before showing the site to anyone** (they are written inside the SQL file, so anyone who has the file knows them):

- **Admin / Staff / Courier / Customer:** click your **circle** (top right; on the website it is the "Hi, …" button) → **Settings** → **Change password**. (**Profile** and **Log out** are in the same menu.)
- **Courier who forgot the password:** the Staff page → *Couriers* → **Reset password** (the courier is signed out everywhere).
- **Staff:** change it yourself in **Settings**. The admin page has no Staff tab any more.

### The three practice couriers (Vince, Justine, Russel)

They are made by `seed_couriers` in `api/config.php`, the first time anybody signs in with one of those usernames (or opens the courier list). Everyone's **work details** are filled in (Employee ID, a motorcycle with its model, plate number and license number: these are made-up **practice** values). **Phone, email and the photo are left empty on purpose**: each person adds them under **circle → Settings**.

| Username | Name | Employee ID | Motorcycle |
|---|---|---|---|
| `Vince` | Vince Leonardo Midel | JVC-001 | Honda ADV 160 (Matte Black) |
| `Justine` | Justine Arciaga | JVC-002 | Yamaha NMAX 155 (Pearl White) |
| `Russel` | John Russel Fernandez | JVC-003 | Yamaha Aerox 155 (Racing Blue) |

- Password for all three: **`Juviru2026`**. It is in a file anyone can read, so **change it under Settings** (or delete the `seed_couriers` block) after the presentation.
- If a `justine` account already exists (the one from `database.sql`), it **keeps its own password, email and phone**. Only its name and work details are filled in, and only if those were empty.
- Once an account exists the seed never touches it again, so a changed password stays, and a courier the staff removed is not brought back.

## 2. What each file does

| Path | Purpose |
|---|---|
| `database/database.sql` | **The only SQL file you need.** Database + tables + menu + admin + courier |
| `database/schema.sql` | Only used internally by `setup.php`. You don't import it |
| `setup.php` | *Optional* installer if you'd rather create your own admin than use the one in `database.sql` |
| `api/config.php` | **Settings**: database login, the delivery speeds and their fees (`delivery_options`, `later_fee`), the Pick up ETA text (`eta_minutes`), store hours, limits |
| `api/index.php` | The single entry point: `api/index.php?r=<route>` |
| `api/bootstrap.php` | Sessions, CSRF protection, helpers |
| `api/validate.php` | Server-side checks (names, emails, phone, address, prices, picture links) |
| `api/orders_lib.php` | The order rules (who may move an order from which status to which) |
| `api/pay_lib.php`, `api/routes/pay.php` | Online payments: the practice wallet and PayMongo, "paid yet?" checking |
| `pay.html`, `wallet.js`, `wallet.css` | The **practice wallet** page (stands in for the GCash / Maya app in demo mode) |
| `qr.js` | Draws QR codes in the browser (no internet needed) |
| `api/menu_defaults.php` | The 14 starter menu items (used by "Restore starter menu") |
| `api/upgrade.php` | One-time upgrade of an older database (renames the latte, adds the new items) |
| `api/routes/*.php` | auth, products, orders, couriers, stats |
| `shared.js` | The browser side of the API (`api()`, `Store`, `boot()`, live refresh), the circle menu, the full-screen **Profile** view and the **Show / Hide** on every password box |
| `script.js`, `index.html` | Customer website |
| `staff.html`, `staff.js`, `staff-page.css` | **Staff page**: Orders Management (confirm, assign a courier, cancel, live map, proof photo) and Courier Management |
| `courier.html`, `courier.js`, `courier-page.css` | Courier page: My Deliveries, History (pick **When**; the three number cards open them), the notification bell beside the profile (time in / out, picked up, start, GPS, proof photo, order complete). **Settings** is opened from the circle: name, contact number, email, work details, change password |
| `ph-address.js` | Not used any more (it fed the courier's home address form, which was removed). Safe to delete |
| `dashboard.html`, `admin.js`, `admin-extras.js`, `admin-page.css` | Admin dashboard: Overview, **Inventory** (**+ Add New Product**; **Edit** an item to change it or do Stock In / Out), **Orders History**, Customers, Reports, **Settings** (opened from the circle) |
| `tracker.js` | The live delivery map (customer + staff). Needs internet in the browser (Leaflet + OpenStreetMap) |
| `api/routes/ops.php` | Staff / courier work: time-in, assigning, GPS, proof photos, orders history |
| `api/routes/cart.php` | The customer's bag, saved per account on the server |
| `api/routes/extras.php` | Inventory (stock log), notifications, reviews, customers, reports. Also **creates the new tables by itself** the first time it runs |
| `auth.js`, `login.html` | One login page for everyone |
| `home-extras.css`, `staff-extras.css` | New styles that sit **on top of** your `style.css` / `login.css` (those two are untouched). |
| `FIXES.md` | The list of everything fixed in this round |
| `_backup_before_backend/` | Your files as they were before the backend (safe to delete later) |

## 3. Settings you may want to change (`api/config.php`)

- `db` → if your MySQL `root` has a password, put it in `'pass'`. (XAMPP default is empty.)
- `store_location` → the café's real **latitude / longitude** (Google Maps: right-click the café → click the numbers). The live map starts the route there. It is only a placeholder (Taal, Batangas) until you change it.
- `private/` (created by the server the first time a proof photo is saved) holds the **proof-of-delivery photos**. It is blocked from direct download; the photos are only given out by the PHP routes after checking who is asking. The `juviru` folder must be writable by Apache (it is by default in XAMPP).
- **Live GPS** (courier phone) only works on `https://` or `http://localhost`. On the presentation day, open the courier page on the **phone** through the PC's network address; if the browser refuses GPS on plain `http://192.168…`, test the courier on the PC itself (`http://localhost/juviru/`) or use the Chrome flag `unsafely-treat-insecure-origin-as-secure`.
- `delivery_options` (the 3 delivery speeds and their fees in pesos: **Priority ₱80, Standard ₱60, Saver ₱50**), `default_delivery` (the one ticked first), `later_fee` (fee of a Delivery set for later: **₱0, so "Order for later" shows no price**), `eta_minutes` (Pick up's "Ready in about 15 min"), `store` → opening hours (`'enforce' => false` turns the hours off).
- **While the café is closed** (outside `store` hours): *As soon as possible*, the three delivery speeds and **Dine in** are unavailable (greyed out, and the server refuses them too). Delivery and Pick up can still be ordered with **Order for later** (a time slot today, from opening time until 30 minutes before closing). After the last slot of the day the button says **Closed for today**.
- `payments` → **how Cashless is paid** (see section 3b below). `pay_window_minutes` (unpaid Cashless order is cancelled after this), `collect_window_minutes` (cash Pick up / Dine in not collected = no-show).
- `delivery_areas` → e.g. `['silang', 'cavite']` to refuse addresses outside your area.
- `courier_max_active`, `customer_max_open_orders`, `staff_idle_minutes`, `min_password`, `login` (lock rules).

### 3b. GCash / Maya payments (`payments` in `api/config.php`)

There is **no "I've paid" button**. The server creates the payment, the page asks "paid yet?" every 3 seconds, and the Thank-you + receipt appear by themselves.

**The café only sees a Cashless order once it is paid.** While the customer has not paid, the order exists only for the customer (My orders shows "Waiting for payment" and **Pay now**). The moment the payment arrives (GCash, Maya or card), the order appears on the admin page by itself with the usual "New order" message, and nobody has to press anything. An order nobody pays is cancelled after `pay_window_minutes` and the café never sees it. (If money arrives *after* a cancel, the order shows up for the café as Cancelled with the note "Please refund it".) Card: the practice card form takes about 2 seconds ("Contacting your bank…") and then marks the order paid by itself.

| Customer is on | What they see |
|---|---|
| **Phone / tablet** | Tap **GCash** or **Maya** → the app opens straight away (in demo mode: the practice wallet page) |
| **Computer** | A **QR code**. Scan it with the phone. This page updates by itself when it is paid |

`'mode' => 'demo'` (the default) uses the **practice wallet** (`pay.html`): one tap on "Pay" marks the order paid. **No real money.** For school demos only.
- For a real phone to open it, the phone and the PC must be on the **same Wi-Fi**, and the site should be opened with the PC's network address (for example `http://192.168.1.5/juviru/`), not `localhost`. Or write that address in `public_base_url`. The first time, Windows Firewall may ask if Apache can use the network: allow it for **private** networks.
- On a single computer you can use the **"Can't scan the QR code?"** button under the QR.

`'mode' => 'paymongo'` uses **real payments through [PayMongo](https://www.paymongo.com)**:
1. Create a PayMongo account and copy the **secret key** (starts with `sk_test_` for testing) into `paymongo_secret_key`. Never share it or put it in a public repository.
2. A computer gets **one QR Ph code** that any bank or e-wallet app can scan. A phone gets PayMongo's link that opens GCash / Maya.
3. Set `public_base_url` to the public address of your site (PayMongo sends the phone back there after paying).
4. The Card choice is hidden in this mode (a real card needs PayMongo's own card form, not built yet).
5. On Windows/XAMPP, if payments fail with an SSL certificate error, download `cacert.pem` and put its path in `ca_bundle`.

**Honest limits:** the PayMongo part was written from PayMongo's documentation and tested only against a **fake PayMongo** (no internet in the test machine), so try it with the **test key** first. PayMongo says QR Ph codes made with test keys are **live codes**: do not pay them for real. Webhooks are not used (the server asks PayMongo directly), so it works on localhost too.

### 3c. Presentation checklist (practice payments, no real money)

Open **four browsers / windows** (or three + a phone), each with its own account: **customer**, **staff**, **courier**, **admin**. (The staff login is `juviru@staff.cafe`, made automatically on its first sign-in. The couriers are `Vince`, `Justine` and `Russel` (password `Juviru2026`, see section 1), or one made by staff in *Courier Management*.)
1. **Courier:** sign in → **Time in** (the staff's assign list is sorted by who timed in first).
2. **Customer:** add items → Checkout → **Delivery** → **Cashless → GCash**. A QR appears. Tap **"Can't scan the QR code?"**: the payment opens in **a new tab**, press **Pay**, the tab closes by itself, the main tab shows **Confirming your payment…** for ~2.5 s, then **THANK YOU FOR YOUR ORDER! · PAID**.
3. **Staff:** the order appears by itself (Pending) → **Confirm order** → *Processing*. The customer's page says **"Alright! We got your order! Your order is now processing."** and can no longer cancel.
4. **Nothing to press:** the confirmed order goes to the next courier in line and shows under their *My Deliveries* (the staff can still **Change courier**).
5. **Courier:** **Mark as picked up** → **Start delivery** (shares GPS) → the customer and the staff get the **live map**. Take / choose the **proof photo** → **Order complete** (locked until a photo is uploaded) → the staff and admin get a notification.
6. **Customer:** **ORDER DELIVERED** with the date and time. **Staff / Admin:** open the order to see the proof photo. **Admin → Orders History** and **Inventory → stock history** show the order and the stock that went out.
7. Every role: click your **circle** → **Profile** (a read-only full-screen view), **Settings** (change your details and password) or **Log out** → "Are you sure you want to sign out?" → **Signing you out…** for about 2.5 seconds → the **home page**.

Before the day:
- Use the **phone's hotspot** for both the PC and the phone. School Wi-Fi often blocks device-to-device, so the phone can't open the PC.
- Open the site on the PC with its network address (for example `http://192.168.43.5/juviru/`), not `localhost`, or write it in `public_base_url`. In XAMPP, allow Apache on **Private networks** in Windows Firewall.
- No phone or no Wi-Fi? Use **"Can't scan the QR code?"** under the QR (step 2). If the browser blocks the pop-up it shows a link to open instead.
- The **map needs internet** on the viewer's computer (it loads Leaflet and OpenStreetMap). Without it the panel still shows the rider's status and a Google Maps link.
- To **show the closed state** in the daytime, temporarily set `'open'` and `'close'` under `store` in `api/config.php` to a time that is not now (for example `'open' => '18:00', 'close' => '22:00'`), refresh the website, and put it back afterwards. Dine in and *As soon as possible* turn grey; *Order for later* still works.
- Do one full practice run the day before. If a real PayMongo payment fails, set `'debug' => true` in `api/config.php` to see PayMongo's reason on screen (turn it off again after).
- If someone asks "is it real?": it is a sandbox simulation. Real GCash / Maya needs a merchant account (PayMongo). The code is ready to switch with `'mode' => 'paymongo'`, but it has only been tested against a fake PayMongo.

## 4. How the order flow is protected (server side)

```
Delivery          :  Pending → Processing → (courier: picked up) → Out for delivery → Delivered
Pick up / Dine in :  Pending → Processing → Ready → Completed
Any order that is still Pending can be Cancelled (with a reason). Delivered / Completed / Cancelled are final.
Payment is separate:  UNPAID · PENDING PAYMENT · PAID · FAILED · REFUNDED
```

- **Customer:** orders, pays, and can cancel **only while Pending**. After the staff confirms, the server refuses a cancel (the button is also gone).
- **Staff:** confirms (Pending → Processing), can pick or change the courier, can cancel with a reason, sees the live map and the proof photo.
- **The courier line (like a tricycle queue):** a confirmed delivery goes **by itself** to the next free courier. The first to time in goes first; after a delivery the courier joins the back of the line. If nobody is free, the order waits. An *Order for later* is given out `later_assign_minutes` before its time. Taking a courier off an order stops the automatic choice for that order. Switch it off with `'auto_assign' => false` in `api/config.php`.
- **Courier:** sees only **their own** orders. **Mark as picked up** → **Start delivery** (*Out for delivery*, GPS is shared) → **upload a proof photo (required)** → **Order complete** (saved as *Delivered*). The staff and the admin are notified. If an order cannot be delivered, the staff cancels it.
- **Admin:** inventory, orders history (read-only), customers, reports, and **Settings** (circle → account name and sign-in, which are fixed for the café's staff and admin accounts, + change password). The admin does not run orders any more.
- The server checks **who** may do **which** step and writes it to `order_events` (who, when, from → to). Payment is only ever marked paid by the server, never because a page says so.
- Prices are read from the database (whole pesos, 100–9,999). The browser only sends item ids and quantities. Stock can never go below 0 (one atomic update, so two customers can't take the last item).

## 5. If something goes wrong

| You see | Do this |
|---|---|
| "Open the site through XAMPP" | Use `http://localhost/juviru/` |
| "Cannot reach the database" | Start **MySQL** in XAMPP; check `api/config.php` |
| Menu / pictures / hero are empty | You haven't imported `database.sql` yet — or log in as admin → *Products* → **Restore starter menu** |
| A picture doesn't show | The pictures are internet links; check your connection. If a link dies, your local drawing is shown instead. You can paste a different link in *Products → Edit* |
| Import error in phpMyAdmin | Make sure **MySQL** is running and you chose the file from `database/`, and that it is `database.sql` (not `schema.sql`). Send me the red error text |
| Forgot the admin password | phpMyAdmin → database `juviru` → table `users` → delete the admin row → import `database.sql` again (it puts back `admin@cafe.ph` / `verja2026`) |
| The map is blank or says "could not load" | The viewer's browser has no internet (map files come from the web). The status text and the Google Maps link still work |
| Courier page says it can't get the location | The browser needs permission, and `https://` or `localhost` (see section 3) |
| Staff can't sign in | Use `juviru@staff.cafe` (it is created on its first sign-in from `seed_staff` in `api/config.php`; the password is the one written there, unless it was changed in Settings) |
| Error saving a proof photo | The `juviru` folder must be writable (it creates `private/proofs/` by itself) |
| Error 500 on `database/` or `_backup_before_backend/` | Those folders have an `.htaccess` that blocks downloads; if Apache dislikes it, delete that `.htaccess` |

## 6. Key takeaways

- **One SQL file:** `database/database.sql` — import it once and everything is there.
- **Logins:** admin `admin@cafe.ph` and courier `justinevincerussel@gmail.com`, both `verja2026` — change them.
- **Customers** just use *Create account*.
- Your `style.css` and `login.css` were not changed; the new looks are in `home-extras.css` and `staff-extras.css`.
