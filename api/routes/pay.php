<?php
// =====================================
// JUVIRU CAFÉ - PAYMENT ROUTES
//   POST pay/start          customer picks GCash / Maya -> the server makes the QR (computer) or the app link (phone)
//   GET  pay/status         the page asks "paid yet?" every few seconds (this is how the "I've paid" button is gone)
//   GET  pay/info           (demo mode) what the practice wallet page (pay.html) shows
//   POST pay/demo-confirm   (demo mode) the practice wallet "pays" the order
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

function pay_find_order($number) {
    $row = db_one('SELECT * FROM orders WHERE number = ?', [(string) $number]);
    if (!$row) fail('Order not found.', 404);
    return $row;
}

function route_pay_start() {
    $user = require_role('customer');
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $app = isset($in['app']) && is_string($in['app']) ? $in['app'] : '';
    $device = isset($in['device']) && $in['device'] === 'phone' ? 'phone' : 'desktop';
    if (!isset(PAY_APPS[$app])) fail('Please choose GCash or Maya.', 422);

    ensure_paid_column();
    ensure_payments_table();
    $order = pay_find_order($number);
    if ((int) $order['customer_id'] !== (int) $user['id']) fail('That order is not yours.', 403);
    if ($order['payment_method'] !== 'cashless') fail('This order is paid in cash. There is nothing to pay online.', 409);
    if ($order['status'] === 'Cancelled') fail('This order was cancelled (for example because it was not paid in time). Please place a new order.', 409, 'cancelled');
    if (!empty($order['paid_at'])) fail('This order is already paid.', 409, 'already_paid');
    if ((int) db_val('SELECT COUNT(*) FROM payments WHERE order_id = ?', [$order['id']]) >= 8) {
        fail('Too many payment tries for this order. Please place a new order or ask the café.', 429);
    }

    $cfg = pay_cfg();
    $now = now_utc();
    $expires = gmdate('Y-m-d H:i:s', time() + 30 * 60);       // a QR Ph code lasts 30 minutes
    $token = pay_new_token();
    $out = ['ok' => true, 'mode' => $cfg['mode'], 'app' => $app, 'device' => $device, 'expiresAt' => to_ms($expires)];
    $ref = '';
    $savedApp = $app;

    if ($cfg['mode'] === 'paymongo') {
        $made = paymongo_start($order, $app, $device);
        $ref = $made['ref'];
        $savedApp = $made['app'];
        if ($made['qrImage'] !== '') $out['qrImage'] = $made['qrImage'];
        if ($made['openUrl'] !== '') $out['openUrl'] = $made['openUrl'];
        $out['app'] = $made['app'];
    } else {
        $base = pay_public_base();
        $out['token'] = $token;                                 // the phone opens pay.html?t=<token> on the same address it is already using
        $out['qr'] = $base . '/pay.html?t=' . $token;           // the computer shows this as a QR; it must be an address the phone can reach
        $out['reachable'] = pay_base_reachable($base);
    }

    db_exec(
        'INSERT INTO payments (order_id, provider, app, token, provider_ref, amount_cents, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$order['id'], $cfg['mode'], $savedApp, $token, $ref, to_cents($order['total']), 'pending', $now, $expires]
    );
    json_out($out);
}

function route_pay_status() {
    $user = require_login();
    if (!in_array($user['role'], ['customer', 'admin'], true)) fail('Not allowed.', 403);
    $number = isset($_GET['number']) ? (string) $_GET['number'] : '';

    ensure_paid_column();
    $order = pay_find_order($number);
    if ($user['role'] === 'customer' && (int) $order['customer_id'] !== (int) $user['id']) fail('That order is not yours.', 403);

    $state = pay_state_for_order($order);
    json_out(['ok' => true, 'state' => $state, 'order' => load_order_by_id($order['id'], $user['role'])]);
}

// ---------- the practice wallet (demo mode only) ----------

function pay_demo_only() {
    if (pay_cfg()['mode'] !== 'demo') fail('Not found.', 404);
}

function pay_demo_token() {
    $t = isset($_GET['t']) ? $_GET['t'] : '';
    if (!is_string($t) || !preg_match('/^[a-f0-9]{24}$/', $t)) fail('This payment link is not valid.', 404, 'bad_token');
    return $t;
}

// What the wallet page needs to show: how much, to whom, and whether the link still works.
function pay_demo_view($token) {
    ensure_paid_column();
    ensure_payments_table();
    $p = db_one('SELECT * FROM payments WHERE token = ? AND provider = ?', [$token, 'demo']);
    if (!$p) fail('This payment link is not valid.', 404, 'bad_token');
    $o = db_one('SELECT * FROM orders WHERE id = ?', [$p['order_id']]);
    if (!$o) fail('This payment link is not valid.', 404, 'bad_token');

    if (!empty($o['paid_at']) || $p['status'] === 'paid') $state = 'paid';
    elseif ($o['status'] === 'Cancelled') $state = 'cancelled';
    elseif ($p['status'] !== 'pending' || now_utc() >= $p['expires_at']) $state = 'expired';
    else $state = 'ready';
    return ['payment' => $p, 'order' => $o, 'state' => $state];
}

function route_pay_info() {
    pay_demo_only();
    $v = pay_demo_view(pay_demo_token());
    json_out([
        'ok'     => true,
        'state'  => $v['state'],
        'number' => $v['order']['number'],
        'amount' => cents_to_num((int) $v['payment']['amount_cents']),
        'app'    => $v['payment']['app'],
        'appName' => PAY_APPS[$v['payment']['app']],
    ]);
}

function route_pay_demo_confirm() {
    pay_demo_only();
    $in = read_json();
    $_GET['t'] = isset($in['t']) ? $in['t'] : '';
    $v = pay_demo_view(pay_demo_token());
    if ($v['state'] === 'paid') json_out(['ok' => true, 'state' => 'paid', 'number' => $v['order']['number']]);
    if ($v['state'] !== 'ready') fail($v['state'] === 'cancelled' ? 'This order was cancelled, so it can no longer be paid.' : 'This payment link has expired. Go back to the café page and start again.', 409, $v['state']);

    pay_mark_paid($v['payment']['id'], '(practice wallet)');
    json_out(['ok' => true, 'state' => 'paid', 'number' => $v['order']['number']]);
}
