-- =====================================================================
-- JUVIRU CAFÉ  -  database.sql   (MySQL / MariaDB, made for XAMPP)
--
-- ONE file, everything inside:
--   1. the database  juviru
--   2. all the tables (users, products, orders, order_items, order_events, login_attempts, meta)
--   3. the 14 starter menu items, each with its realistic picture
--   4. the ADMIN and COURIER accounts (see the bottom of this file)
--
-- HOW TO USE IT (phpMyAdmin):
--   XAMPP Control Panel: Start Apache + MySQL -> open http://localhost/phpmyadmin
--   -> click "Import" (top menu, with NO database selected) -> Choose File: database.sql -> Import.
--   Done. Open the website. You do NOT need to run setup.php any more.
--
-- SAFE TO IMPORT AGAIN: nothing is dropped or overwritten. Missing tables/items are added; menu items,
-- accounts and orders that already exist are left exactly as they are.
-- (Want a completely clean start? In phpMyAdmin drop the database juviru first, then import.)
-- =====================================================================

SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS `juviru` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `juviru`;

-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------

-- Everyone who can sign in: admin, couriers and customers.
-- Customers sign in with their EMAIL, admin/couriers with their USERNAME.
-- Only a bcrypt hash of the password is stored, never the password itself.
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role VARCHAR(10) NOT NULL,                 -- admin | courier | customer
  name VARCHAR(80) NOT NULL,
  username VARCHAR(30) NULL,
  email VARCHAR(120) NULL,
  password_hash VARCHAR(255) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,      -- 0 = switched off (a removed courier)
  created_at DATETIME NOT NULL,              -- all times are saved in UTC
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(40) PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  category VARCHAR(12) NOT NULL,             -- coffee | noncoffee | pastry | meal
  description VARCHAR(120) NOT NULL DEFAULT '',
  image VARCHAR(500) NOT NULL DEFAULT '',
  tag VARCHAR(20) NOT NULL DEFAULT '',
  available TINYINT(1) NOT NULL DEFAULT 1,   -- 0 = sold out
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  number VARCHAR(20) NOT NULL,               -- LV-000001, LV-000002 ... (never repeats)
  customer_id INT NOT NULL,
  customer_name VARCHAR(80) NOT NULL,        -- copies, so the order stays correct if the account changes
  customer_email VARCHAR(120) NOT NULL,
  type VARCHAR(10) NOT NULL,                 -- Delivery | Pick up | Dine in
  status VARCHAR(20) NOT NULL,
  when_text VARCHAR(30) NOT NULL,
  payment_method VARCHAR(10) NOT NULL,       -- cash | cashless  (older rows may say gcash)
  payment_label VARCHAR(40) NOT NULL,
  phone VARCHAR(20) NOT NULL DEFAULT '',
  address VARCHAR(160) NOT NULL DEFAULT '',
  paid_at DATETIME NULL,                     -- Cashless: when it was paid (empty = still waiting). Cash orders never use it
  lat DECIMAL(9,6) NULL,                     -- exact spot from "Use my current location" (optional)
  lng DECIMAL(9,6) NULL,
  notes VARCHAR(160) NOT NULL DEFAULT '',
  subtotal DECIMAL(10,2) NOT NULL,
  delivery_fee DECIMAL(10,2) NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  courier_id INT NULL,
  cancel_reason VARCHAR(160) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  status_at DATETIME NOT NULL,
  completed_at DATETIME NULL,
  UNIQUE KEY uq_orders_number (number),
  KEY idx_orders_status (status),
  KEY idx_orders_created (created_at),
  FOREIGN KEY (customer_id) REFERENCES users(id),
  FOREIGN KEY (courier_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per item in an order. The name and price are COPIED from the menu at the time of
-- ordering, so changing or deleting a product later never changes old orders.
CREATE TABLE IF NOT EXISTS order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id VARCHAR(40) NOT NULL,
  name VARCHAR(60) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  quantity INT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Audit trail: every status change, who did it and when.
CREATE TABLE IF NOT EXISTS order_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  from_status VARCHAR(20) NULL,
  to_status VARCHAR(20) NOT NULL,
  actor_id INT NULL,
  actor_role VARCHAR(10) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  KEY idx_events_order (order_id, created_at),
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Wrong-password tries, for the login lock.
CREATE TABLE IF NOT EXISTS login_attempts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ident VARCHAR(120) NOT NULL,
  ip VARCHAR(45) NOT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_login_ident (ident, created_at),
  KEY idx_login_ip (ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Online payments for Cashless orders: one row per try (a QR / app link made for an order). The page asks "paid yet?" until a try is paid.
-- (An older database gets this table by itself the first time someone pays, so nothing needs to be re-imported.)
CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  provider VARCHAR(10) NOT NULL,             -- demo | paymongo
  app VARCHAR(10) NOT NULL,                  -- gcash | maya | qrph
  token VARCHAR(40) NOT NULL,                -- secret code in the practice wallet link
  provider_ref VARCHAR(80) NOT NULL DEFAULT '',   -- PayMongo payment intent id
  amount_cents INT NOT NULL,
  status VARCHAR(12) NOT NULL,               -- pending | paid | failed | expired
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  checked_at DATETIME NULL,
  paid_at DATETIME NULL,
  UNIQUE KEY uq_payments_token (token),
  KEY idx_payments_order (order_id),
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Change counters: the pages ask "did orders/products/couriers change?" every few seconds.
CREATE TABLE IF NOT EXISTS meta (
  k VARCHAR(20) PRIMARY KEY,
  v INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO meta (k, v) VALUES ('orders', 1), ('products', 1), ('couriers', 1);

-- ---------------------------------------------------------------------
-- 2. STARTER MENU  (admins can edit all of this later in Dashboard -> Products)
--    Each picture is the realistic photo. If a link ever stops working, the website falls back to a
--    backup photo and then to the drawing in images/products/ by itself.
-- ---------------------------------------------------------------------
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('juviru-latte', 'Juviru Latte', 145.00, 'coffee', 'Espresso · Fresh milk · House blend', 'https://wallpapers.com/images/hd/iced-coffee-with-cinnamon-png-jtj-0wb9hgwdfvoaur7c.png', 'Bestseller', 1, 0, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('spanish-latte', 'Spanish Latte', 150.00, 'coffee', 'Espresso · Milk · Condensed milk', 'https://wallpapers.com/images/featured/latte-png-png-zb9gnxafat0tth6w.png', '', 1, 1, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('cold-brew', 'Brown Sugar Cold Brew', 160.00, 'coffee', 'Cold brew · Brown sugar · Cream', 'https://wallpapers.com/images/hd/iced-espresso-coffee-png-25-v9oexs8cl4efm7rp.png', '', 1, 2, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('sea-salt-mocha', 'Sea Salt Mocha', 155.00, 'coffee', 'Espresso · Chocolate · Sea salt foam', 'https://wallpapers.com/images/hd/coffee-cup-with-cream-png-ufp-hf1qjqij6ijpw1o9.png', '', 1, 3, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('caramel-macchiato', 'Caramel Macchiato', 160.00, 'coffee', 'Espresso · Fresh milk · Caramel drizzle', 'https://wallpapers.com/images/hd/salted-caramel-latte-png-fch47-7mlgcy534t99jccv.png', '', 1, 4, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('vanilla-latte', 'Vanilla Latte', 150.00, 'coffee', 'Espresso · Fresh milk · Vanilla syrup', 'https://wallpapers.com/images/hd/vanilla-latte-png-52-2s101oq4halqm07x.png', '', 1, 5, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('hazelnut-latte', 'Hazelnut Latte', 155.00, 'coffee', 'Espresso · Fresh milk · Hazelnut syrup', 'https://wallpapers.com/images/hd/vanilla-latte-png-jbk-n41sbjf6aeopdjly.png', 'New', 1, 6, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('cafe-mocha', 'Café Mocha', 155.00, 'coffee', 'Espresso · Chocolate · Whipped cream', 'https://wallpapers.com/images/hd/mocha-latte-indulgence-png-gof57-c6l3bcetzwfdlssu.png', '', 1, 7, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('matcha-cloud', 'Matcha Cloud', 165.00, 'noncoffee', 'Japanese matcha · Fresh milk', 'https://wallpapers.com/images/hd/matcha-latte-art-top-view-oxjlfh8j8gm5xfv6-2.png', 'Fresh pick', 1, 8, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('strawberry-milk', 'Strawberry Milk', 145.00, 'noncoffee', 'Strawberry · Fresh milk', 'https://wallpapers.com/images/hd/strawberry-milk-smoothie-png-06252024-2abxvletuaf5i1z7.png', '', 1, 9, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('mango-shake', 'Mango Shake', 140.00, 'noncoffee', 'Ripe mango · Fresh milk · Ice', 'https://wallpapers.com/images/hd/tropical-mango-smoothie-png-71-d98zso3u3xi66vxd.png', 'New', 1, 10, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('butter-croissant', 'Butter Croissant', 110.00, 'pastry', 'Flaky layers · Freshly baked', 'https://wallpapers.com/images/hd/fresh-baked-croissant-isolated-igbh9ub8l2errl20.png', '', 1, 11, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('cinnamon-roll', 'Cinnamon Roll', 125.00, 'pastry', 'Cinnamon · Soft dough · Cream cheese', 'https://wallpapers.com/images/hd/freshly-baked-cinnamon-roll-png-06122024-fw7suckqiorpznww.png', '', 1, 12, UTC_TIMESTAMP());
INSERT IGNORE INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at) VALUES ('cheesecake-slice', 'Cheesecake Slice', 165.00, 'pastry', 'Creamy cheesecake · Graham crust · Strawberry', 'https://wallpapers.com/images/hd/cheesecake-slice-png-xrl-1l8tmgmoeugm18fp.png', '', 1, 13, UTC_TIMESTAMP());

-- ---------------------------------------------------------------------
-- 3. ACCOUNTS   (passwords are saved as bcrypt hashes, never as plain text)
--
--    ADMIN     sign in with  admin@cafe.ph          password  verja2026   (or the username: admin)
--    COURIER   sign in with  justinevincerussel@gmail.com   password  verja2026   (or the username: justine)
--    CUSTOMERS  just press "Create account" on the website - nobody needs to be added here.
--
--    Please CHANGE both passwords after your first sign-in (a project that goes online must not keep a known
--    password). Don't want these two accounts at all? Delete the two INSERT lines below before importing.
--    The courier's display name is only a guess from the email. Change it any time with:
--        UPDATE users SET name = 'Real Name' WHERE username = 'justine';
-- ---------------------------------------------------------------------
INSERT IGNORE INTO users (role, name, username, email, password_hash, active, created_at) VALUES ('admin', 'Administrator', 'admin', 'admin@cafe.ph', '$2y$10$rwRgjc0ee6LCmyvHbiQ5O.N8bk/EcUHjRfFFaE08nfih2Z8PPM1c.', 1, UTC_TIMESTAMP());
INSERT IGNORE INTO users (role, name, username, email, password_hash, active, created_at) VALUES ('courier', 'Justine Vince Russel', 'justine', 'justinevincerussel@gmail.com', '$2y$10$SjerOoGJ.Skb65T2QVSRLuushHxp68YEP33LvOFnI/SlMuF5JW.Le', 1, UTC_TIMESTAMP());

-- Tell the website the menu/orders changed (so already-open pages refresh on their own).
UPDATE meta SET v = v + 1 WHERE k IN ('products', 'couriers');

-- END OF FILE
