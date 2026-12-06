<?php
// =====================================
// JUVIRU CAFÉ - SESSION, LOGIN, REGISTER
// One login for everyone. The ACCOUNT decides the role (admin / courier / customer).
// Passwords are stored with password_hash() (bcrypt, salted) - never in plain text.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

// A real bcrypt hash of nothing useful. Checking it when the account doesn't exist keeps the
// reply time the same, so nobody can discover which usernames exist by timing the server.
const LV_DUMMY_HASH = '$2y$10$3oD/hU764V60LS7CEiXMU.0nlIKGjjHyHdwKvPy8jVsBb0UWjie1m';

function public_config() {
    $c = lv_config();
    return [
        'deliveryFee' => delivery_fee_from(),                     // the lowest fee: "Delivery from ₱50"
        'whenOptions' => [$c['asap_option'], $c['later_option']],  // what Pick up can choose
        'deliveryOptions' => array_map(function ($o) {             // what Delivery can choose (besides "later"), with fees
            return ['value' => (string) $o['label'], 'fee' => (int) $o['fee'], 'note' => (string) $o['note']];
        }, $c['delivery_options']),
        'defaultDelivery' => $c['default_delivery'],
        'laterFee'    => (int) $c['later_fee'],
        'asapOption'  => $c['asap_option'],
        'laterOption' => $c['later_option'],
        'payWindowMinutes' => (int) lv_config()['pay_window_minutes'],
        'payments'    => pay_public_config(),
        'etaMinutes'  => (object) $c['eta_minutes'],
        'minPassword' => (int) $c['min_password'],
        'store'       => [
            'open'  => store_is_open(),
            'hours' => store_hours_label(),
            'from'  => lv_config()['store']['open'],     // "08:00"
            'to'    => lv_config()['store']['close'],    // "21:00"
            'now'   => lv_hhmm(),                        // café time when this was sent (the page keeps counting from it)
        ],
        'maxQuantity' => 20,
        'courierMaxActive' => (int) $c['courier_max_active'],
    ];
}

// First call of every page: who am I, what is the CSRF token, and the public settings.
function route_session() {
    json_out([
        'ok'     => true,
        'user'   => user_payload(current_user()),
        'csrf'   => $_SESSION['csrf'],
        'config' => public_config(),
        'rev'    => rev_all(),
    ]);
}

// Cheap check the pages run every few seconds: "did anything change?"
function route_rev() {
    $GLOBALS['lv_no_touch'] = true;
    expire_orders();                // cancels unpaid Cashless / uncollected cash orders and bumps the rev so every page updates
    auto_assign_deliveries();       // e.g. an "Order for later" whose time is near
    json_out(['ok' => true, 'rev' => rev_all(), 'user' => user_payload(current_user()), 'open' => store_is_open()]);
}

function route_auth_login() {
    $in = read_json();
    $ident = strtolower(trim((string) (isset($in['identifier']) ? $in['identifier'] : '')));
    $password = (string) (isset($in['password']) ? $in['password'] : '');
    if ($ident === '' || $password === '') fail('Please enter your email or username and your password.', 422);
    if (strlen($ident) > 120 || strlen($password) > 200) fail('Incorrect email/username or password.', 401, 'bad_login');

    throttle_check($ident);
    seed_staff_account($ident);       // only does something for an email listed under 'seed_staff' in config.php
    if (strpos($ident, '@') === false) {
        try { ensure_extras(); } catch (Throwable $e) { /* sign-in must never fail because of this */ }   // also creates the practice couriers ('seed_couriers') the very first time
    }

    // an email -> its account (customers, and any staff with an email); anything else -> staff/courier username
    $column = strpos($ident, '@') !== false ? 'email' : 'username';
    $user = db_one("SELECT * FROM users WHERE $column = ? AND active = 1", [$ident]);

    $good = password_verify($password, $user ? $user['password_hash'] : LV_DUMMY_HASH) && $user;
    if (!$good) {
        throttle_fail($ident);
        fail('Incorrect email/username or password.', 401, 'bad_login');
    }

    throttle_clear($ident);
    if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
        db_exec('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $user['id']]);
    }

    sign_in_session($user);
    json_out(['ok' => true, 'user' => user_payload($user), 'csrf' => $_SESSION['csrf']]);
}

// Creates a staff account listed in config.php ('seed_staff') the first time its own email is used to sign in. It never changes
// an account that already exists, so a password changed later stays changed.
function seed_staff_account($ident) {
    if (strpos($ident, '@') === false) return;
    $cfg = lv_config();
    $list = isset($cfg['seed_staff']) && is_array($cfg['seed_staff']) ? $cfg['seed_staff'] : [];
    foreach ($list as $s) {
        $email = strtolower(trim((string) (isset($s['email']) ? $s['email'] : '')));
        if ($email === '' || $email !== $ident) continue;
        $password = (string) (isset($s['password']) ? $s['password'] : '');
        $username = strtolower(trim((string) (isset($s['username']) ? $s['username'] : '')));
        $name = trim((string) (isset($s['name']) ? $s['name'] : 'Staff'));
        if (strlen($password) < (int) $cfg['min_password'] || !preg_match('/^[a-z0-9._-]{3,20}$/', $username)) return;
        if (db_one('SELECT id FROM users WHERE email = ?', [$email])) return;
        if (db_one('SELECT id FROM users WHERE username = ?', [$username])) {
            error_log('[Juviru] seed_staff skipped: the username ' . $username . ' is already used by another account.');
            return;
        }
        try {
            db_exec('INSERT INTO users (role, name, username, email, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
                ['staff', mb_substr($name, 0, 40), $username, $email, password_hash($password, PASSWORD_DEFAULT), now_utc()]);
        } catch (PDOException $e) { /* two sign-ins at the same moment: the other one created it */ }
        return;
    }
}

function route_auth_register() {
    $in = read_json();
    $name = v_name(isset($in['name']) ? $in['name'] : '', 'name');
    $email = v_email(isset($in['email']) ? $in['email'] : '');
    $password = v_password(isset($in['password']) ? $in['password'] : '');

    if (db_one('SELECT id FROM users WHERE email = ?', [$email])) {
        fail('That email already has an account. Try signing in.', 409, 'email_taken');
    }

    try {
        db_exec(
            'INSERT INTO users (role, name, username, email, password_hash, active, created_at) VALUES (?, ?, NULL, ?, ?, 1, ?)',
            ['customer', $name, $email, password_hash($password, PASSWORD_DEFAULT), now_utc()]
        );
    } catch (PDOException $e) {                        // two sign-ups with the same email at the same moment
        fail('That email already has an account. Try signing in.', 409, 'email_taken');
    }

    $user = db_one('SELECT * FROM users WHERE id = ?', [db_last_id()]);
    sign_in_session($user);
    json_out(['ok' => true, 'user' => user_payload($user), 'csrf' => $_SESSION['csrf']], 201);
}

function route_auth_logout() {
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    forget_current_user();
    json_out(['ok' => true, 'csrf' => $_SESSION['csrf']]);
}

// Settings -> "Full name" (customer, staff, admin). The email / username is what you sign in with, so it is not changed here.
// Couriers edit all of their details through courier/profile instead.
function route_auth_profile() {
    $user = require_login();
    if (in_array($user['role'], OPS_ROLES, true)) fail("This is a café account, so its name cannot be changed.", 403, 'fixed_account');
    $in = read_json();
    $name = v_name(isset($in['name']) ? $in['name'] : '', 'full name');
    db_exec('UPDATE users SET name = ? WHERE id = ?', [$name, $user['id']]);
    $fresh = db_one('SELECT * FROM users WHERE id = ?', [$user['id']]);
    forget_current_user();
    json_out(['ok' => true, 'user' => user_payload($fresh)]);
}

function route_auth_password() {
    $user = require_login();
    $in = read_json();

    if (!password_verify((string) (isset($in['current']) ? $in['current'] : ''), $user['password_hash'])) {
        fail('Your current password is not correct.', 403, 'bad_password');
    }
    $new = v_password(isset($in['password']) ? $in['password'] : '');

    db_exec('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($new, PASSWORD_DEFAULT), $user['id']]);
    $fresh = db_one('SELECT * FROM users WHERE id = ?', [$user['id']]);
    forget_current_user();
    sign_in_session($fresh);                           // fresh session id; this device stays signed in, all others are signed out
    json_out(['ok' => true, 'csrf' => $_SESSION['csrf']]);
}
