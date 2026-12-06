<?php
// =====================================
// JUVIRU CAFÉ - COURIER + STAFF ACCOUNTS
// Couriers are managed on the Staff page (staff and admin). Staff accounts are managed by the admin only.
// A courier is a user with role "courier". "Remove" only switches the account off, so the
// username can never be reused by someone else and old deliveries keep their history.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

function route_couriers_create() {
    require_role(OPS_ROLES);
    $in = read_json();
    $name = v_name(isset($in['name']) ? $in['name'] : '', "courier's name");
    $username = v_username(isset($in['username']) ? $in['username'] : '');
    $password = v_password(isset($in['password']) ? $in['password'] : '');

    if (db_one('SELECT id FROM users WHERE username = ?', [$username])) fail('That username is already taken.', 409, 'username_taken');

    try {
        db_exec(
            'INSERT INTO users (role, name, username, email, password_hash, active, created_at) VALUES (?, ?, ?, NULL, ?, 1, ?)',
            ['courier', $name, $username, password_hash($password, PASSWORD_DEFAULT), now_utc()]
        );
    } catch (PDOException $e) {
        fail('That username is already taken.', 409, 'username_taken');
    }
    rev_bump('couriers');
    json_out(['ok' => true, 'username' => $username], 201);
}

function find_courier($in) {
    $id = (int) (isset($in['id']) ? $in['id'] : 0);
    $c = db_one("SELECT * FROM users WHERE id = ? AND role = 'courier' AND active = 1", [$id]);
    if (!$c) fail('Courier not found.', 404);
    return $c;
}

// Admin sets a new password (for a courier who forgot theirs).
function route_couriers_password() {
    require_role(OPS_ROLES);
    $in = read_json();
    $c = find_courier($in);
    $password = v_password(isset($in['password']) ? $in['password'] : '');
    db_exec('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $c['id']]);
    json_out(['ok' => true]);
}

function route_couriers_delete() {
    require_role(OPS_ROLES);
    $in = read_json();
    $c = find_courier($in);

    $busy = (int) db_val(
        "SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status IN ('Processing', 'Out for delivery')",
        [$c['id']]
    );
    if ($busy > 0) fail("This courier still has $busy unfinished " . ($busy === 1 ? 'order' : 'orders') . '. Reassign them first.', 409, 'busy');

    db_exec('UPDATE users SET active = 0 WHERE id = ?', [$c['id']]);
    rev_bump('couriers');
    json_out(['ok' => true]);
}


// ---------- staff accounts (admin only) ----------
// A staff member runs the day-to-day orders and couriers on the Staff page. They can NOT touch the menu, inventory,
// customers, reports, order history or other accounts: those stay with the admin (see require_role in each route).

function route_staff_list() {
    require_role('admin');
    $rows = db_all("SELECT id, name, username, created_at FROM users WHERE role = 'staff' AND active = 1 ORDER BY created_at, id");
    json_out(['ok' => true, 'staff' => array_map(function ($r) {
        return ['id' => (int) $r['id'], 'name' => $r['name'], 'username' => $r['username'], 'createdAt' => to_ms($r['created_at'])];
    }, $rows)]);
}

function route_staff_create() {
    require_role('admin');
    $in = read_json();
    $name = v_name(isset($in['name']) ? $in['name'] : '', "staff member's name");
    $username = v_username(isset($in['username']) ? $in['username'] : '');
    $password = v_password(isset($in['password']) ? $in['password'] : '');
    if (db_one('SELECT id FROM users WHERE username = ?', [$username])) fail('That username is already taken.', 409, 'username_taken');
    try {
        db_exec('INSERT INTO users (role, name, username, email, password_hash, active, created_at) VALUES (?, ?, ?, NULL, ?, 1, ?)',
            ['staff', $name, $username, password_hash($password, PASSWORD_DEFAULT), now_utc()]);
    } catch (PDOException $e) {
        fail('That username is already taken.', 409, 'username_taken');
    }
    json_out(['ok' => true, 'username' => $username], 201);
}

function find_staff($in) {
    $c = db_one("SELECT * FROM users WHERE id = ? AND role = 'staff' AND active = 1", [(int) (isset($in['id']) ? $in['id'] : 0)]);
    if (!$c) fail('Staff account not found.', 404);
    return $c;
}

function route_staff_password() {
    require_role('admin');
    $in = read_json();
    $c = find_staff($in);
    db_exec('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash(v_password(isset($in['password']) ? $in['password'] : ''), PASSWORD_DEFAULT), $c['id']]);
    json_out(['ok' => true]);
}

function route_staff_delete() {
    require_role('admin');
    $c = find_staff(read_json());
    db_exec('UPDATE users SET active = 0 WHERE id = ?', [$c['id']]);       // switched off, never deleted: the order history keeps who did what
    json_out(['ok' => true]);
}
