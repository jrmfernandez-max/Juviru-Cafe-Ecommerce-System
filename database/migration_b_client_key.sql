-- OPTIONAL. The site adds this column by itself the first time an order is placed.
-- Run it in phpMyAdmin (database juviru) only if you prefer to do it by hand.
ALTER TABLE orders ADD COLUMN client_key VARCHAR(40) NULL;
CREATE UNIQUE INDEX uq_orders_client ON orders (customer_id, client_key);
