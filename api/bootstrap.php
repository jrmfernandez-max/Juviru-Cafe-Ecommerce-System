<?php
// =====================================
// JUVIRU CAFÉ - API BOOTSTRAP
// Sessions, CSRF protection, JSON helpers, "who is signed in" and small shared helpers.
// =====================================
if (!defined('LV_API') && !defined('LV_SETUP')) { http_response_code(403); exit; }

require_once __DIR__ . '/db.php';

date_default_timezone_set(lv_config()['timezone']);

// ---------- errors & JSON replies ----------

class ApiException extends Exception {
    public $status;
    public $codeName;
    public $extra;
    public function __construct($message, $status = 400, $codeName = '', array $extra = []) {
        parent::__construct($message);
        $this->status = $status;
        $this->codeName = $codeName;
        $this->extra = $extra;
    }
}

// Stop the request with an error the browser can show to the user.
function fail($message, $status = 400, $codeName = '', array $extra = []) {
    throw new ApiException($message, $status, $codeName, $extra);
}

function json_out($data, $status = 200) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_PARTIAL_OUTPUT_ON_ERROR);
    exit;
}

function read_json() {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') return [];
    if (strlen($raw) > 100000) fail('Request too large.', 413);
    $data = json_decode($raw, true);
    if (!is_array($data)) fail('Invalid request.', 400);
    return $data;
}

// ---------- time & money ----------
// Times are stored in UTC ("2026-11-22 10:30:00") and sent to the browser as milliseconds.

function now_utc() { return gmdate('Y-m-d H:i:s'); }

function to_ms($utc) { return $utc ? strtotime($utc . ' UTC') * 1000 : null; }

function display_date($utc) {
    $d = new DateTime($utc, new DateTimeZone('UTC'));
    $d->setTimezone(new DateTimeZone(lv_config()['timezone']));
    return $d->format('n/j/Y, g:i:s A');
}

// Money is calculated in whole centavos (integers), so there are no 0.1 + 0.2 rounding errors.
function to_cents($value) { return (int) round(((float) $value) * 100); }
function cents_to_str($cents) { return number_format($cents / 100, 2, '.', ''); }
function cents_to_num($cents) { return round($cents / 100, 2); }

// ---------- store hours ----------

// The café clock as "HH:MM". Only the automated tests set LAVERJA_TEST_CLOCK (to check open / closed hours at any time of day).
function lv_hhmm() {
    $t = getenv('LAVERJA_TEST_CLOCK');
    return ($t && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $t)) ? $t : date('H:i');
}

function store_is_open() {
    $s = lv_config()['store'];
    if (empty($s['enforce'])) return true;
    $now = lv_hhmm();
    return $now >= $s['open'] && $now < $s['close'];
}

// Delivery speeds and their fees in pesos: ['Priority • < 45 mins' => 80, 'Standard • 45 mins' => 60, ...]
function delivery_fees() {
    $out = [];
    foreach (lv_config()['delivery_options'] as $o) $out[(string) $o['label']] = (int) $o['fee'];
    return $out;
}

// The lowest delivery SPEED fee (shown as "Delivery from ₱50"). "Order for later" is not counted: it has no price of its own.
function delivery_fee_from() {
    $fees = delivery_fees();
    return $fees ? min($fees) : 0;
}

function store_hours_label() {
    $s = lv_config()['store'];
    return date('g:i A', strtotime($s['open'])) . ' to ' . date('g:i A', strtotime($s['close']));
}

// ---------- session & CSRF ----------

function start_session() {
    if (session_status() === PHP_SESSION_ACTIVE) return;

    $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('JUVIRUSESS');                       // own name, so other XAMPP projects can't clash
    session_set_cookie_params([
        'lifetime' => 0,                               // ends when the browser closes
        'path'     => '/',
        'secure'   => $https,
        'httponly' => true,                            // JavaScript can't read the cookie
        'samesite' => 'Lax',                           // not sent on cross-site POSTs
    ]);
    session_start();

    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

// Every POST must carry the token the server gave this session (a forged page can't know it).
function require_csrf() {
    $sent = isset($_SERVER['HTTP_X_CSRF_TOKEN']) ? $_SERVER['HTTP_X_CSRF_TOKEN'] : '';
    if (!is_string($sent) || !hash_equals($_SESSION['csrf'], $sent)) {
        fail('Your session expired. Please try again.', 403, 'csrf');
    }
}

// ---------- who is signed in ----------

function current_user() {
    if (array_key_exists('lv_user', $GLOBALS)) return $GLOBALS['lv_user'];
    $GLOBALS['lv_user'] = null;

    if (empty($_SESSION['uid'])) return null;
    $u = db_one('SELECT * FROM users WHERE id = ? AND active = 1', [$_SESSION['uid']]);
    if (!$u) { unset($_SESSION['uid']); return null; }

    // A password change (or an admin resetting a courier's password) signs out every OTHER device:
    // the session remembers a fingerprint of the password it was opened with.
    if (isset($_SESSION['pw']) && !hash_equals($_SESSION['pw'], password_fingerprint($u))) {
        unset($_SESSION['uid'], $_SESSION['pw']);
        return null;
    }

    // staff accounts are signed out after a while of doing nothing
    if ($u['role'] !== 'customer') {
        $idle = (int) lv_config()['staff_idle_minutes'] * 60;
        if (isset($_SESSION['last']) && time() - $_SESSION['last'] > $idle) {
            unset($_SESSION['uid']);
            return null;
        }
    }
    // the 4-second "anything new?" check must not count as activity, or the idle timeout would never fire
    if (empty($GLOBALS['lv_no_touch'])) $_SESSION['last'] = time();
    return $GLOBALS['lv_user'] = $u;
}

function password_fingerprint($u) { return substr(hash('sha256', $u['password_hash']), 0, 24); }

function forget_current_user() { unset($GLOBALS['lv_user']); }

function require_login() {
    $u = current_user();
    if (!$u) fail('Please sign in first.', 401, 'auth');
    return $u;
}

function require_role($roles) {
    $u = require_login();
    if (!in_array($u['role'], (array) $roles, true)) fail('You do not have access to this.', 403, 'forbidden');
    return $u;
}

// What the browser is allowed to know about the signed-in user (never the password hash).
function user_payload($u) {
    if (!$u) return null;
    $p = ['role' => $u['role'], 'name' => $u['name']];
    if (!empty($u['photo'])) $p['photo'] = $u['photo'];          // only says which picture: it is served by GET auth/photo
    if ($u['role'] === 'customer') $p['email'] = $u['email'];
    else {
        $p['username'] = $u['username'];
        if (!empty($u['email'])) $p['email'] = $u['email'];       // (the practice staff account signs in with an email)
    }
    return $p;
}

function sign_in_session($u) {
    session_regenerate_id(true);                       // new session id after login (stops session fixation)
    $_SESSION['uid'] = (int) $u['id'];
    $_SESSION['pw'] = password_fingerprint($u);
    $_SESSION['last'] = time();
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    forget_current_user();
}

function client_ip() { return isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : ''; }

// ---------- login throttling (stored in the database, so refreshing the page doesn't reset it) ----------

function throttle_check($ident) {
    $cfg = lv_config()['login'];
    $since = gmdate('Y-m-d H:i:s', time() - $cfg['window_minutes'] * 60);

    $byAccount = db_one('SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM login_attempts WHERE ident = ? AND created_at > ?', [$ident, $since]);
    $byIp = db_one('SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM login_attempts WHERE ip = ? AND created_at > ?', [client_ip(), $since]);

    $blocked = null;
    if ((int) $byAccount['n'] >= $cfg['max_fails_per_account']) $blocked = $byAccount['oldest'];
    elseif ((int) $byIp['n'] >= $cfg['max_fails_per_ip']) $blocked = $byIp['oldest'];

    if ($blocked) {
        $wait = max(1, (int) ceil((strtotime($blocked . ' UTC') + $cfg['window_minutes'] * 60 - time()) / 60));
        fail("Too many tries. Please wait $wait minute" . ($wait === 1 ? '' : 's') . ' and try again.', 429, 'throttled', ['retryMinutes' => $wait]);
    }
}

function throttle_fail($ident) {
    db_exec('INSERT INTO login_attempts (ident, ip, created_at) VALUES (?, ?, ?)', [$ident, client_ip(), now_utc()]);
    if (mt_rand(1, 50) === 1) db_exec('DELETE FROM login_attempts WHERE created_at < ?', [gmdate('Y-m-d H:i:s', time() - 86400)]);
}

function throttle_clear($ident) { db_exec('DELETE FROM login_attempts WHERE ident = ?', [$ident]); }
