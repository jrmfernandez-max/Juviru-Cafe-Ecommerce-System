-- =====================================
-- JUVIRU CAFÉ - DATABASE (MySQL / MariaDB)
-- You do NOT have to import this by hand: opening setup.php does it for you.
-- (If you prefer phpMyAdmin: create a database named juviru, then import this file.)
-- =====================================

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
