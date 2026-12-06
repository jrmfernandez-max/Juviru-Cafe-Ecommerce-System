<?php
// =====================================
// JUVIRU CAFÉ - EXTRAS (courier tools, customers, stock, reports, notifications, reviews)
// New tables / columns are created here by themselves the first time they are needed,
// the same way the older "ensure_..." helpers in orders_lib.php do it. Nothing has to be imported.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

const LOW_STOCK_AT = 5;          // "low stock" warning when a tracked product has this many (or fewer) left

// ---------- tables and columns ----------

function pk_sql() { return db_driver() === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'; }

function ensure_column($table, $column, $definition) {
    try { db_val("SELECT $column FROM $table WHERE 1 = 0"); return; } catch (Throwable $e) { /* missing */ }
    try { db_exec("ALTER TABLE $table ADD COLUMN $column $definition"); }
    catch (Throwable $e) { db_val("SELECT $column FROM $table WHERE 1 = 0"); }   // another request added it a moment ago
}

function ensure_table($name, $sql) {
    try { db_val("SELECT 1 FROM $name WHERE 1 = 0"); return; } catch (Throwable $e) { /* missing */ }
    try { db_exec($sql); } catch (Throwable $e) { db_val("SELECT 1 FROM $name WHERE 1 = 0"); }
}

function ensure_extras() {
    static $done = false;
    if ($done) return;
    $done = true;
    $pk = pk_sql();
    $engine = db_driver() === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';

    ensure_column('users', 'available', 'TINYINT NOT NULL DEFAULT 1');      // courier: ready for new deliveries
    ensure_column('users', 'photo', "VARCHAR(80) NOT NULL DEFAULT ''");       // a customer's profile picture
    ensure_column('orders', 'picked_up_at', 'DATETIME NULL');                // courier: got the order from the counter
    ensure_column('orders', 'auto_hold', 'TINYINT NOT NULL DEFAULT 0');      // 1 = the staff took the courier off: do not give it out by itself
    ensure_column('products', 'stock', 'INT NULL');                          // NULL = stock is not counted for this product
    ensure_column('products', 'archived', 'TINYINT NOT NULL DEFAULT 0');     // archived = hidden from the website (never deleted)
    ensure_column('products', 'archived_at', 'DATETIME NULL');

    ensure_table('stock_log', "CREATE TABLE stock_log (
        id $pk, product_id VARCHAR(40) NOT NULL, change_qty INT NOT NULL, stock_after INT NOT NULL,
        reason VARCHAR(80) NOT NULL DEFAULT '', order_number VARCHAR(20) NULL, actor_id INT NULL, created_at DATETIME NOT NULL
    )$engine");
    ensure_table('notifications', "CREATE TABLE notifications (
        id $pk, role VARCHAR(10) NOT NULL, user_id INT NULL, order_number VARCHAR(20) NULL,
        message VARCHAR(200) NOT NULL, created_at DATETIME NOT NULL, read_at DATETIME NULL
    )$engine");
    ensure_table('reviews', "CREATE TABLE reviews (
        id $pk, order_id INT NOT NULL, customer_id INT NOT NULL, rating INT NOT NULL, delivery_rating INT NULL,
        comment VARCHAR(300) NOT NULL DEFAULT '', created_at DATETIME NOT NULL, UNIQUE (order_id)
    )$engine");

    // ----- the delivery workflow (Staff + Courier pages) -----
    ensure_column('stock_log', 'stock_before', 'INT NULL');                   // inventory history: the number before the change
    ensure_table('courier_attendance', "CREATE TABLE courier_attendance (
        id $pk, courier_id INT NOT NULL, day VARCHAR(10) NOT NULL, time_in DATETIME NOT NULL, time_out DATETIME NULL
    )$engine");
    ensure_table('courier_profiles', "CREATE TABLE courier_profiles (
        user_id INT PRIMARY KEY, phone VARCHAR(20) NOT NULL DEFAULT '', email VARCHAR(120) NOT NULL DEFAULT '',
        address VARCHAR(160) NOT NULL DEFAULT '', emergency_name VARCHAR(60) NOT NULL DEFAULT '',
        emergency_relation VARCHAR(30) NOT NULL DEFAULT '', emergency_phone VARCHAR(20) NOT NULL DEFAULT '',
        employee_id VARCHAR(30) NOT NULL DEFAULT '', vehicle_type VARCHAR(20) NOT NULL DEFAULT '',
        plate_no VARCHAR(20) NOT NULL DEFAULT '', license_no VARCHAR(30) NOT NULL DEFAULT '',
        photo VARCHAR(80) NOT NULL DEFAULT '', updated_at DATETIME NULL
    )$engine");
    ensure_table('delivery_proofs', "CREATE TABLE delivery_proofs (
        id $pk, order_id INT NOT NULL, courier_id INT NOT NULL, file VARCHAR(80) NOT NULL, mime VARCHAR(20) NOT NULL,
        size INT NOT NULL, created_at DATETIME NOT NULL, UNIQUE (order_id)
    )$engine");
    ensure_table('courier_locations', "CREATE TABLE courier_locations (
        order_id INT PRIMARY KEY, courier_id INT NOT NULL, lat DECIMAL(9,6) NOT NULL, lng DECIMAL(9,6) NOT NULL,
        accuracy INT NULL, updated_at DATETIME NOT NULL
    )$engine");
    ensure_table('carts', "CREATE TABLE carts (
        user_id INT NOT NULL, product_id VARCHAR(40) NOT NULL, quantity INT NOT NULL, updated_at DATETIME NOT NULL,
        PRIMARY KEY (user_id, product_id)
    )$engine");
    // ----- the courier profile: address in parts (province > city > barangay > street + ZIP) and the vehicle's make and model -----
    ensure_column('courier_profiles', 'addr_province', "VARCHAR(40) NOT NULL DEFAULT ''");
    ensure_column('courier_profiles', 'addr_city',     "VARCHAR(60) NOT NULL DEFAULT ''");
    ensure_column('courier_profiles', 'addr_barangay', "VARCHAR(60) NOT NULL DEFAULT ''");
    ensure_column('courier_profiles', 'addr_street',   "VARCHAR(100) NOT NULL DEFAULT ''");
    ensure_column('courier_profiles', 'addr_zip',      "VARCHAR(10) NOT NULL DEFAULT ''");
    ensure_column('courier_profiles', 'vehicle_model', "VARCHAR(40) NOT NULL DEFAULT ''");
    seed_courier_accounts();
    migrate_delivery_statuses();
}

// Creates the courier accounts listed under 'seed_couriers' in api/config.php.
//  - a username that does not exist yet -> the account is created (name, password, work details);
//  - a username that is already a courier whose work details were never filled in (a test account) -> only its name and work details
//    are filled in. Its password, phone, email, address and photo are never touched;
//  - anything else is left alone, so a changed password stays changed and a courier switched off on the Staff page is not brought back.
function seed_courier_accounts() {
    try {
        $list = lv_config()['seed_couriers'] ?? [];
        if (!is_array($list) || !$list) return;
        $names = [];
        foreach ($list as $c) $names[] = strtolower(trim((string) ($c['username'] ?? '')));
        $names = array_values(array_filter($names, function ($n) { return preg_match('/^[a-z0-9._-]{3,20}$/', $n); }));
        if (!$names) return;
        $in = implode(',', array_fill(0, count($names), '?'));
        $have = [];
        foreach (db_all("SELECT u.id, u.username, u.role, u.active, p.employee_id, p.plate_no, p.vehicle_type
                           FROM users u LEFT JOIN courier_profiles p ON p.user_id = u.id WHERE u.username IN ($in)", $names) as $r) $have[$r['username']] = $r;
        $min = (int) lv_config()['min_password'];
        $changed = false;
        foreach ($list as $c) {
            $username = strtolower(trim((string) ($c['username'] ?? '')));
            if (!in_array($username, $names, true)) continue;
            $name = mb_substr(trim((string) ($c['name'] ?? $username)), 0, 60);
            $work = [(string) ($c['employee_id'] ?? ''), (string) ($c['vehicle_type'] ?? ''), (string) ($c['vehicle_model'] ?? ''),
                     (string) ($c['plate_no'] ?? ''), (string) ($c['license_no'] ?? '')];
            try {
                if (isset($have[$username])) {
                    $r = $have[$username];
                    $blank = trim((string) $r['employee_id']) === '' && trim((string) $r['plate_no']) === '' && trim((string) $r['vehicle_type']) === '';
                    if ($r['role'] !== 'courier' || (int) $r['active'] !== 1 || !$blank) continue;
                    db_exec('UPDATE users SET name = ? WHERE id = ?', [$name, $r['id']]);
                    if (db_one('SELECT user_id FROM courier_profiles WHERE user_id = ?', [$r['id']])) {
                        db_exec('UPDATE courier_profiles SET employee_id = ?, vehicle_type = ?, vehicle_model = ?, plate_no = ?, license_no = ?, updated_at = ? WHERE user_id = ?',
                            array_merge($work, [now_utc(), $r['id']]));
                    } else {
                        db_exec('INSERT INTO courier_profiles (employee_id, vehicle_type, vehicle_model, plate_no, license_no, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
                            array_merge($work, [now_utc(), $r['id']]));
                    }
                } else {
                    $password = (string) ($c['password'] ?? '');
                    if (strlen($password) < $min) continue;
                    db_exec('INSERT INTO users (role, name, username, email, password_hash, active, created_at) VALUES (?, ?, ?, NULL, ?, 1, ?)',
                        ['courier', $name, $username, password_hash($password, PASSWORD_DEFAULT), now_utc()]);
                    $id = (int) db_val('SELECT id FROM users WHERE username = ?', [$username]);
                    db_exec('INSERT INTO courier_profiles (employee_id, vehicle_type, vehicle_model, plate_no, license_no, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
                        array_merge($work, [now_utc(), $id]));
                }
                $changed = true;
            } catch (Throwable $e) { /* another request did it at the same moment: fine */ }
        }
        if ($changed) rev_bump('couriers');
    } catch (Throwable $e) {
        error_log('[Juviru] seed_couriers skipped: ' . $e->getMessage());
    }
}

// One-time clean-up of orders made before the new status flow (Delivery: Pending -> Processing -> Out for delivery -> Delivered).
// A delivery that was "Ready" is simply "Processing" now; a delivery that was "Completed" is "Delivered". Nothing is lost
// (the order history keeps the old words), and once nothing matches, this is one cheap query.
function migrate_delivery_statuses() {
    try {
        if (!db_one("SELECT id FROM orders WHERE type = 'Delivery' AND status IN ('Ready', 'Completed') LIMIT 1")) return;
        db_exec("UPDATE orders SET status = 'Processing' WHERE type = 'Delivery' AND status = 'Ready'");
        db_exec("UPDATE orders SET status = 'Delivered' WHERE type = 'Delivery' AND status = 'Completed'");
        rev_bump('orders');
    } catch (Throwable $e) {
        error_log('[Juviru] status migration skipped: ' . $e->getMessage());
    }
}

// ---------- notifications (also the admin's activity log) ----------

// role = who sees it. userId = one person (customer / courier), or null for "the café" (the Staff page; admin kept as the old name).
function notify($role, $userId, $orderNumber, $message) {
    if ($role === 'admin') $role = 'staff';                 // day-to-day alerts belong to the Staff page now
    try {
        ensure_extras();
        db_exec('INSERT INTO notifications (role, user_id, order_number, message, created_at) VALUES (?, ?, ?, ?, ?)',
            [$role, $userId, $orderNumber, mb_substr($message, 0, 200), now_utc()]);
    } catch (Throwable $e) { /* a missing notification must never break an order */ }
}

// The admin's own bell (finished orders only). Kept apart from the staff's list, so reading one does not mark the other as read.
function notify_admin($orderNumber, $message) {
    try {
        ensure_extras();
        db_exec('INSERT INTO notifications (role, user_id, order_number, message, created_at) VALUES (?, ?, ?, ?, ?)',
            ['admin', null, $orderNumber, mb_substr($message, 0, 200), now_utc()]);
    } catch (Throwable $e) { /* a missing notification must never break an order */ }
}

// Called by add_event() for every order event. Turns it into the right messages.
function notify_for_event($orderId, $from, $to, $user, $note) {
    $o = db_one('SELECT number, customer_id, courier_id, type, payment_method, paid_at FROM orders WHERE id = ?', [$orderId]);
    if (!$o) return;
    $n = $o['number'];
    $change = $from !== $to;
    $cust = (int) $o['customer_id'];

    if ($from === null) {                                              // order placed
        if ($o['payment_method'] === 'cash') notify('staff', null, $n, "New order #$n is waiting for you to confirm.");
        notify('customer', $cust, $n, "Your order #$n was received. We will confirm it shortly.");
        return;
    }
    if (strpos($note, 'Paid:') === 0) { notify('staff', null, $n, "Payment received. New order #$n is waiting for you to confirm."); return; }
    if (strpos($note, 'Failed delivery') === 0) {
        notify('staff', null, $n, "Failed delivery for #$n: " . trim(mb_substr($note, 16)) . '. Assign a courier again.');
        notify('customer', $cust, $n, "We could not deliver order #$n. The café will contact you.");
        return;
    }
    if (strpos($note, 'Assigned to') === 0 && $o['courier_id']) {
        $who = trim(mb_substr($note, 11));
        notify('courier', (int) $o['courier_id'], $n, "New delivery assigned to you: #$n");
        notify('customer', $cust, $n, "Good news! $who will deliver your order #$n.");
        if (!$user) notify('staff', null, $n, "Order #$n was given to $who automatically (next in line).");
        return;
    }
    if (strpos($note, 'Picked up') === 0) { notify('staff', null, $n, "Order #$n was picked up by the courier."); return; }
    if (strpos($note, 'Courier removed') === 0) { return; }
    if (strpos($note, 'Proof photo') === 0) { notify('staff', null, $n, "Proof of delivery photo uploaded for #$n."); return; }
    if (!$change) return;

    $mine = [
        'Processing' => "Alright! We got your order! Your order #$n is now processing.",
        'Ready' => "Your order #$n is ready.",
        'Out for delivery' => "Your order #$n is out for delivery. You can follow your rider live on the map.",
        'Completed' => "Your order #$n was completed. Enjoy!",
        'Delivered' => "Your order #$n was delivered. Thank you for ordering from Juviru Café!",
        'Cancelled' => "Your order #$n was cancelled.",
    ];
    if (isset($mine[$to])) notify('customer', $cust, $n, $mine[$to]);
    if ($to === 'Processing' && $o['type'] === 'Delivery') notify('staff', null, $n, "Order #$n is confirmed.");
    if (is_done($to)) {                                                // the café (staff AND admin) hears about every finished order
        $rider = $o['courier_id'] ? (string) db_val('SELECT name FROM users WHERE id = ?', [$o['courier_id']]) : '';
        $done = $to === 'Delivered'
            ? "Order #$n is complete. " . ($rider !== '' ? $rider : 'The courier') . ' delivered it (proof photo saved).'
            : "Order #$n is complete.";
        notify('staff', null, $n, $done);
        notify_admin($n, $done);
    }
    if ($to === 'Out for delivery') notify('staff', null, $n, "Order #$n is out for delivery.");
    if ($to === 'Cancelled') {
        notify('staff', null, $n, "Order #$n cancelled" . ($note !== '' ? ': ' . $note : ''));
        if ($o['courier_id']) notify('courier', (int) $o['courier_id'], $n, "Order #$n was cancelled.");
    }
}

function route_notifications_list() {
    $user = require_login();
    ensure_extras();
    $cafe = in_array($user['role'], OPS_ROLES, true);
    $mine = $user['role'] === 'admin' && isset($_GET['box']) && $_GET['box'] === 'admin';      // the dashboard's bell
    $where = $mine ? "role = 'admin'" : ($cafe ? "role = 'staff'" : 'role = ? AND user_id = ?');
    $params = $cafe ? [] : [$user['role'], $user['id']];
    $rows = db_all("SELECT id, order_number, message, created_at, read_at FROM notifications WHERE $where ORDER BY id DESC LIMIT 40", $params);
    $unread = (int) db_val("SELECT COUNT(*) FROM notifications WHERE $where AND read_at IS NULL", $params);
    json_out(['ok' => true, 'unread' => $unread, 'notifications' => array_map(function ($r) {
        return ['id' => (int) $r['id'], 'order' => $r['order_number'], 'message' => $r['message'],
                'at' => to_ms($r['created_at']), 'read' => $r['read_at'] !== null];
    }, $rows)]);
}

function route_notifications_read() {
    $user = require_login();
    ensure_extras();
    $in = read_json();
    if ($user['role'] === 'admin' && isset($in['box']) && $in['box'] === 'admin') db_exec("UPDATE notifications SET read_at = ? WHERE role = 'admin' AND read_at IS NULL", [now_utc()]);
    elseif (in_array($user['role'], OPS_ROLES, true)) db_exec("UPDATE notifications SET read_at = ? WHERE role = 'staff' AND read_at IS NULL", [now_utc()]);
    else db_exec('UPDATE notifications SET read_at = ? WHERE role = ? AND user_id = ? AND read_at IS NULL', [now_utc(), $user['role'], $user['id']]);
    json_out(['ok' => true]);
}

// ---------- F: customers (admin) ----------

function route_customers_list() {
    require_role('admin');
    $q = trim((string) (isset($_GET['q']) ? $_GET['q'] : ''));
    $where = "u.role = 'customer'";
    $params = [];
    if ($q !== '') {
        $like = '%' . str_replace(['%', '_'], ['', ''], $q) . '%';
        $where .= ' AND (u.name LIKE ? OR u.email LIKE ?)';
        array_push($params, $like, $like);
    }
    $rows = db_all("SELECT u.id, u.name, u.email, u.active, u.created_at,
            (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id) AS orders,
            (SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.customer_id = u.id AND o.status IN ('Completed', 'Delivered')) AS spent
        FROM users u WHERE $where ORDER BY u.created_at DESC, u.id DESC LIMIT 200", $params);
    json_out(['ok' => true, 'customers' => array_map(function ($r) {
        return ['id' => (int) $r['id'], 'name' => $r['name'], 'email' => $r['email'], 'active' => (int) $r['active'] === 1,
                'since' => to_ms($r['created_at']), 'orders' => (int) $r['orders'], 'spent' => cents_to_num(to_cents($r['spent']))];
    }, $rows)]);
}

function route_customers_orders() {
    require_role('admin');
    $id = (int) (isset($_GET['id']) ? $_GET['id'] : 0);
    $c = db_one("SELECT id, name, email FROM users WHERE id = ? AND role = 'customer'", [$id]);
    if (!$c) fail('Customer not found.', 404);
    $rows = db_all(ORDER_SELECT . ' WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 100', [$id]);
    json_out(['ok' => true, 'customer' => ['name' => $c['name'], 'email' => $c['email']], 'orders' => shape_orders($rows, 'admin')]);
}

// Switch a customer account off / on. Their old orders stay. A switched-off customer can no longer sign in.
function route_customers_active() {
    $admin = require_role('admin');
    $in = read_json();
    $id = (int) (isset($in['id']) ? $in['id'] : 0);
    $active = !empty($in['active']) ? 1 : 0;
    $c = db_one("SELECT id, name FROM users WHERE id = ? AND role = 'customer'", [$id]);
    if (!$c) fail('Customer not found.', 404);
    db_exec("UPDATE users SET active = ? WHERE id = ? AND role = 'customer'", [$active, $id]);
    json_out(['ok' => true]);
}

// ---------- G: stock ----------

// Used when an order is placed (inside its transaction). Products with no stock number are not counted.
function stock_take($orderId, $orderNumber, array $wanted, array $found, $user) {
    ensure_extras();
    foreach ($wanted as $pid => $qty) {
        $row = db_one('SELECT stock FROM products WHERE id = ?', [$pid]);
        if (!$row || $row['stock'] === null) continue;
        $took = db_exec('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?', [$qty, $pid, $qty]);
        if ($took !== 1) fail('Sorry, only ' . (int) $row['stock'] . ' left of ' . $found[$pid]['name'] . '. Please update your bag.', 409, 'unavailable', ['unavailableIds' => [$pid]]);
        stock_after_change($pid, -$qty, 'Order ' . $orderNumber, $orderNumber, $user ? $user['id'] : null);
    }
}

// Put the stock back when an order is cancelled.
function stock_return($orderId, $user = null) {
    ensure_extras();
    $o = db_one('SELECT number FROM orders WHERE id = ?', [$orderId]);
    foreach (db_all('SELECT product_id, quantity FROM order_items WHERE order_id = ?', [$orderId]) as $it) {
        $row = db_one('SELECT stock FROM products WHERE id = ?', [$it['product_id']]);
        if (!$row || $row['stock'] === null) continue;
        db_exec('UPDATE products SET stock = stock + ? WHERE id = ?', [(int) $it['quantity'], $it['product_id']]);
        stock_after_change($it['product_id'], (int) $it['quantity'], 'Order ' . $o['number'] . ' cancelled', $o['number'], $user ? $user['id'] : null);
    }
}

// Writes the inventory history line (every IN and OUT is kept: who, when, why, how many, before and after) and switches a
// product off when it runs out (and back on when stock comes back). Low / out-of-stock products are shown on the Inventory page.
function stock_after_change($pid, $delta, $reason, $orderNumber, $actorId) {
    $p = db_one('SELECT name, stock, available FROM products WHERE id = ?', [$pid]);
    if (!$p || $p['stock'] === null) return;
    $now = (int) $p['stock'];
    db_exec('INSERT INTO stock_log (product_id, change_qty, stock_after, stock_before, reason, order_number, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$pid, $delta, $now, $now - $delta, mb_substr($reason, 0, 80), $orderNumber, $actorId, now_utc()]);
    if ($now <= 0 && (int) $p['available'] === 1) { db_exec('UPDATE products SET available = 0 WHERE id = ?', [$pid]); rev_bump('products'); }
    elseif ($now > 0 && $delta > 0 && $now - $delta <= 0 && (int) $p['available'] === 0) { db_exec('UPDATE products SET available = 1 WHERE id = ?', [$pid]); rev_bump('products'); }
}

// Admin: Stock IN (+), Stock OUT (-), or set the exact number. Whole numbers only; the stock can never go below 0.
// Every change needs a reason and is written to the inventory history (who, when, before, after). "set": null stops counting that product.
function route_products_stock() {
    $admin = require_role('admin');
    ensure_extras();
    $in = read_json();
    $id = (string) (isset($in['id']) ? $in['id'] : '');
    $reason = clean_text(isset($in['reason']) ? $in['reason'] : '', 80);

    $result = db_tx(function () use ($id, $in, $reason, $admin) {
        $p = db_one('SELECT id, name, stock, archived FROM products WHERE id = ?', [$id]);
        if (!$p) fail('Product not found.', 404);
        if (array_key_exists('set', $in) && ($in['set'] === null || $in['set'] === '')) {
            db_exec('UPDATE products SET stock = NULL WHERE id = ?', [$p['id']]);
            return $p['id'];
        }
        if (mb_strlen($reason) < 3) fail('Please write a short reason (for example: Restock, Spoiled, Counted again).', 422, 'reason_required');
        $before = $p['stock'] === null ? 0 : (int) $p['stock'];
        if (array_key_exists('set', $in)) {
            $new = v_whole_qty($in['set'], 0, 100000, 'Stock');
            $delta = $new - $before;
            if ($delta === 0) fail('That is already the stock number.', 422, 'no_change');
            db_exec('UPDATE products SET stock = ? WHERE id = ?', [$new, $p['id']]);
        } else {
            $delta = v_whole_qty(isset($in['delta']) ? $in['delta'] : '', -100000, 100000, 'Quantity');
            if ($delta === 0) fail('Type how many to add or remove.', 422, 'bad_qty');
            // one atomic step: the number can never drop below zero, even when two people (or an order) change it at the same moment
            $ok = db_exec('UPDATE products SET stock = COALESCE(stock, 0) + ? WHERE id = ? AND COALESCE(stock, 0) + ? >= 0', [$delta, $p['id'], $delta]);
            if ($ok !== 1) fail('That would make the stock negative. There are only ' . $before . ' left.', 422, 'negative_stock');
        }
        stock_after_change($p['id'], $delta, $reason, null, $admin['id']);
        return $p['id'];
    });
    rev_bump('products');
    $row = db_one('SELECT stock, available FROM products WHERE id = ?', [$result]);
    json_out(['ok' => true, 'stock' => $row['stock'] === null ? null : (int) $row['stock'], 'available' => (int) $row['available'] === 1]);
}

// The inventory history: every Stock IN and Stock OUT, newest first. With ?id= it is one product; without, all of them.
// Filters: q (product name), type (in | out), from / to (dates, café time zone), limit / offset.
function route_products_stock_log() {
    require_role('admin');
    ensure_extras();
    $tz = new DateTimeZone(lv_config()['timezone']);
    $utc = new DateTimeZone('UTC');
    $where = ['1 = 1'];
    $params = [];
    $id = (string) (isset($_GET['id']) ? $_GET['id'] : '');
    if ($id !== '') { $where[] = 'l.product_id = ?'; $params[] = $id; }
    $q = trim((string) (isset($_GET['q']) ? $_GET['q'] : ''));
    if ($q !== '') {
        $like = '%' . str_replace(['%', '_'], ['', ''], $q) . '%';
        $where[] = '(p.name LIKE ? OR l.reason LIKE ? OR l.order_number LIKE ?)';
        array_push($params, $like, $like, $like);
    }
    $type = isset($_GET['type']) ? (string) $_GET['type'] : '';
    if ($type === 'in') $where[] = 'l.change_qty > 0';
    elseif ($type === 'out') $where[] = 'l.change_qty < 0';
    foreach (['from' => '>=', 'to' => '<'] as $k => $op) {
        $d = isset($_GET[$k]) ? (string) $_GET[$k] : '';
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)) continue;
        $day = new DateTime($d . ' 00:00:00', $tz);
        if ($k === 'to') $day->modify('+1 day');                         // "to" includes the whole last day
        $where[] = "l.created_at $op ?";
        $params[] = $day->setTimezone($utc)->format('Y-m-d H:i:s');
    }
    $limit = max(1, min(100, (int) (isset($_GET['limit']) ? $_GET['limit'] : 25)));
    $offset = max(0, (int) (isset($_GET['offset']) ? $_GET['offset'] : 0));
    $w = implode(' AND ', $where);
    $from = 'FROM stock_log l LEFT JOIN products p ON p.id = l.product_id LEFT JOIN users u ON u.id = l.actor_id';
    $total = (int) db_val("SELECT COUNT(*) $from WHERE $w", $params);
    $rows = db_all("SELECT l.id, l.product_id, p.name AS product, l.change_qty, l.stock_before, l.stock_after, l.reason, l.order_number, l.created_at, u.name AS who, u.role AS who_role
                      $from WHERE $w ORDER BY l.id DESC LIMIT $limit OFFSET $offset", $params);
    json_out(['ok' => true, 'days' => days_of(array_column(db_all('SELECT created_at FROM stock_log'), 'created_at')), 'total' => $total, 'log' => array_map(function ($r) {
        $change = (int) $r['change_qty'];
        $after = (int) $r['stock_after'];
        return ['id' => (int) $r['id'], 'productId' => $r['product_id'], 'product' => $r['product'] !== null ? $r['product'] : $r['product_id'],
                'type' => $change >= 0 ? 'IN' : 'OUT', 'qty' => abs($change), 'change' => $change,
                'before' => $r['stock_before'] !== null ? (int) $r['stock_before'] : $after - $change, 'after' => $after,
                'reason' => $r['reason'], 'order' => $r['order_number'], 'at' => to_ms($r['created_at']),
                'by' => $r['who'] !== null ? $r['who'] : 'System', 'byRole' => $r['who_role']];
    }, $rows)]);
}

// ---------- J: reviews ----------

function route_reviews_create() {
    $user = require_role('customer');
    ensure_extras();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $rating = (int) (isset($in['rating']) ? $in['rating'] : 0);
    $dr = isset($in['deliveryRating']) && $in['deliveryRating'] !== '' && $in['deliveryRating'] !== null ? (int) $in['deliveryRating'] : null;
    if ($rating < 1 || $rating > 5) fail('Please choose 1 to 5 stars.', 422);
    if ($dr !== null && ($dr < 1 || $dr > 5)) fail('Delivery rating must be 1 to 5 stars.', 422);
    $comment = clean_text(isset($in['comment']) ? $in['comment'] : '', 300);

    $o = db_one('SELECT id, customer_id, status, type FROM orders WHERE number = ?', [$number]);
    if (!$o || (int) $o['customer_id'] !== (int) $user['id']) fail('That order is not yours.', 403);
    if (!is_done($o['status'])) fail('You can review an order once it is completed.', 409);
    if ($o['type'] !== 'Delivery') $dr = null;
    if (db_one('SELECT id FROM reviews WHERE order_id = ?', [$o['id']])) fail('You already reviewed this order. Thank you!', 409);

    try {
        db_exec('INSERT INTO reviews (order_id, customer_id, rating, delivery_rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [$o['id'], $user['id'], $rating, $dr, $comment, now_utc()]);
    } catch (PDOException $e) { fail('You already reviewed this order. Thank you!', 409); }
    notify('admin', null, $number, "New review for #$number: $rating/5");
    rev_bump('orders');
    json_out(['ok' => true, 'order' => load_order_by_id($o['id'], 'customer')], 201);
}

function route_reviews_list() {
    require_role('admin');
    ensure_extras();
    $rows = db_all('SELECT r.rating, r.delivery_rating, r.comment, r.created_at, o.number, o.customer_name
                      FROM reviews r JOIN orders o ON o.id = r.order_id ORDER BY r.id DESC LIMIT 50');
    $avg = db_one('SELECT COUNT(*) AS n, AVG(rating) AS a, AVG(delivery_rating) AS d FROM reviews');
    json_out(['ok' => true,
        'summary' => ['count' => (int) $avg['n'], 'rating' => $avg['a'] === null ? null : round((float) $avg['a'], 1),
                      'deliveryRating' => $avg['d'] === null ? null : round((float) $avg['d'], 1)],
        'reviews' => array_map(function ($r) {
            return ['number' => $r['number'], 'customer' => $r['customer_name'], 'rating' => (int) $r['rating'],
                    'deliveryRating' => $r['delivery_rating'] === null ? null : (int) $r['delivery_rating'],
                    'comment' => $r['comment'], 'at' => to_ms($r['created_at'])];
        }, $rows)]);
}

// ---------- H: reports ----------

// period = daily (last 7 days) | weekly (last 12 weeks, Monday start) | monthly (last 12 months). Numbers use the café's local dates.
function route_reports() {
    require_role('admin');
    ensure_extras();
    $period = isset($_GET['period']) ? (string) $_GET['period'] : 'daily';
    if (!in_array($period, ['daily', 'weekly', 'monthly'], true)) $period = 'daily';
    $tz = new DateTimeZone(lv_config()['timezone']);
    $utc = new DateTimeZone('UTC');

    $bucketOf = function ($utcStr) use ($period, $tz, $utc) {
        $d = (new DateTime($utcStr, $utc))->setTimezone($tz);
        if ($period === 'weekly') $d->modify('monday this week');
        if ($period === 'monthly') $d->modify('first day of this month');
        return $d->format('Y-m-d');
    };

    $buckets = [];
    $cursor = new DateTime('today', $tz);
    $count = $period === 'daily' ? 7 : 12;
    if ($period === 'weekly') $cursor->modify('monday this week');
    if ($period === 'monthly') $cursor->modify('first day of this month');
    for ($i = 0; $i < $count; $i++) {
        $key = $cursor->format('Y-m-d');
        $buckets[$key] = ['label' => $key, 'orders' => 0, 'completed' => 0, 'cancelled' => 0, 'revenue' => 0];
        $cursor->modify($period === 'daily' ? '-1 day' : ($period === 'weekly' ? '-1 week' : '-1 month'));
    }
    $buckets = array_reverse($buckets, true);
    $first = array_key_first($buckets);
    $since = (new DateTime($first . ' 00:00:00', $tz))->setTimezone($utc)->format('Y-m-d H:i:s');

    $types = [];
    foreach (ORDER_TYPES as $t) $types[$t] = ['name' => $t, 'orders' => 0, 'revenue' => 0];
    $visible = cafe_visible_sql('o');
    foreach (db_all("SELECT o.type, o.created_at, o.completed_at, o.status_at, o.status, o.total FROM orders o
                      WHERE $visible AND (o.created_at >= ? OR o.completed_at >= ? OR o.status_at >= ?)", [$since, $since, $since]) as $r) {
        $b = $bucketOf($r['created_at']);
        if (isset($buckets[$b])) $buckets[$b]['orders']++;
        if (is_done($r['status']) && $r['completed_at']) {
            $b = $bucketOf($r['completed_at']);
            if (isset($buckets[$b])) {
                $buckets[$b]['completed']++; $buckets[$b]['revenue'] += to_cents($r['total']);
                if (isset($types[$r['type']])) { $types[$r['type']]['orders']++; $types[$r['type']]['revenue'] += to_cents($r['total']); }
            }
        }
        if ($r['status'] === 'Cancelled') {
            $b = $bucketOf($r['status_at']);
            if (isset($buckets[$b])) $buckets[$b]['cancelled']++;
        }
    }
    $series = []; $totRev = 0; $totDone = 0; $totCancel = 0;
    foreach ($buckets as $b) {
        $totRev += $b['revenue']; $totDone += $b['completed']; $totCancel += $b['cancelled'];
        $b['revenue'] = cents_to_num($b['revenue']);
        $series[] = $b;
    }

    $items = db_all("SELECT oi.name, SUM(oi.quantity) AS qty, SUM(oi.quantity * oi.price) AS money, COUNT(DISTINCT oi.order_id) AS orders
                       FROM order_items oi JOIN orders o ON o.id = oi.order_id
                      WHERE o.status IN ('Completed', 'Delivered') AND o.completed_at >= ? AND $visible GROUP BY oi.name ORDER BY qty DESC LIMIT 10", [$since]);

    // courier performance: finished, failed, and the average minutes from "Out for delivery" to "Completed"
    $couriers = [];
    foreach (db_all("SELECT id, name FROM users WHERE role = 'courier' ORDER BY name") as $c) {
        $done = (int) db_val("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status IN ('Completed', 'Delivered')", [$c['id']]);
        $failed = (int) db_val("SELECT COUNT(*) FROM order_events WHERE actor_id = ? AND actor_role = 'courier' AND note LIKE 'Failed delivery%'", [$c['id']]);
        $mins = [];
        foreach (db_all("SELECT a.created_at AS s, b.created_at AS f FROM order_events a JOIN order_events b ON b.order_id = a.order_id
                          WHERE a.to_status = 'Out for delivery' AND a.actor_id = ? AND b.to_status IN ('Completed', 'Delivered') AND b.actor_id = ? ORDER BY a.id DESC LIMIT 100", [$c['id'], $c['id']]) as $m) {
            $mins[] = (strtotime($m['f'] . ' UTC') - strtotime($m['s'] . ' UTC')) / 60;
        }
        $couriers[] = ['name' => $c['name'], 'delivered' => $done, 'failed' => $failed,
                       'avgMinutes' => $mins ? round(array_sum($mins) / count($mins)) : null];
    }

    json_out(['ok' => true, 'period' => $period, 'series' => $series,
        'types' => array_values(array_map(function ($t) { $t['revenue'] = cents_to_num($t['revenue']); return $t; }, $types)),
        'totals' => ['revenue' => cents_to_num($totRev), 'completed' => $totDone, 'cancelled' => $totCancel],
        'products' => array_map(function ($r) { return ['name' => $r['name'], 'quantity' => (int) $r['qty'], 'revenue' => cents_to_num(to_cents($r['money'])), 'orders' => (int) $r['orders']]; }, $items),
        'couriers' => $couriers]);
}
