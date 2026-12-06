<?php
// =====================================
// JUVIRU CAFÉ - ONLINE PAYMENTS (Cashless)
// One small layer with two "providers":
//   demo      a practice wallet page (pay.html). No real money. For school demos.
//   paymongo  real payments through PayMongo. The server asks PayMongo for the QR / app link, then checks by itself
//             whether the customer has paid. The customer never presses an "I've paid" button.
// Settings are in api/config.php  ->  'payments'.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

// ---------- settings ----------

function pay_cfg() {
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $c = lv_config();
    $p = isset($c['payments']) && is_array($c['payments']) ? $c['payments'] : [];
    $get = function ($k, $default = '') use ($p) { return isset($p[$k]) ? $p[$k] : $default; };
    $mode = $get('mode', 'demo') === 'paymongo' ? 'paymongo' : 'demo';
    $cfg = [
        'mode'            => $mode,
        'public_base_url' => trim((string) $get('public_base_url')),
        'card'            => $mode === 'demo' && !empty($get('card', true)),     // a real card needs PayMongo's own card form (not built)
        'key'             => trim((string) $get('paymongo_secret_key')),
        'api'             => trim((string) $get('paymongo_api', 'https://api.paymongo.com/v1')),
        'ca_bundle'       => trim((string) $get('ca_bundle')),
    ];
    return $cfg;
}

// What the browser may know (never the key).
function pay_public_config() {
    $c = pay_cfg();
    return ['mode' => $c['mode'], 'card' => $c['card']];
}

const PAY_APPS = ['gcash' => 'GCash', 'maya' => 'Maya'];

// ---------- the payments table (older databases get it here, once) ----------

function ensure_payments_table() {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        db_val('SELECT id FROM payments WHERE 1 = 0');
        return;
    } catch (Throwable $e) { /* missing: create it below */ }

    $mysql = db_driver() === 'mysql';
    $id = $mysql ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    try {
        db_exec("CREATE TABLE IF NOT EXISTS payments (
            id $id,
            order_id INT NOT NULL,
            provider VARCHAR(10) NOT NULL,
            app VARCHAR(10) NOT NULL,
            token VARCHAR(40) NOT NULL,
            provider_ref VARCHAR(80) NOT NULL DEFAULT '',
            amount_cents INT NOT NULL,
            status VARCHAR(12) NOT NULL,
            created_at DATETIME NOT NULL,
            expires_at DATETIME NOT NULL,
            checked_at DATETIME NULL,
            paid_at DATETIME NULL,
            UNIQUE (token),
            FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
        )" . ($mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : ''));
        db_exec('CREATE INDEX idx_payments_order ON payments (order_id)');
    } catch (Throwable $e) {
        db_val('SELECT id FROM payments WHERE 1 = 0');      // another request made it a moment ago: fine. Still missing: this throws.
    }
}

// ---------- addresses ----------

function pay_lan_ip() {
    // The address of the network card that reaches the router (no packet is sent for a UDP "connect").
    $fp = @stream_socket_client('udp://192.0.2.1:9', $errno, $errstr, 1);
    if ($fp) {
        $name = @stream_socket_get_name($fp, false);
        fclose($fp);
        if ($name && preg_match('/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/', $name, $m) && strpos($m[1], '127.') !== 0 && $m[1] !== '0.0.0.0') return $m[1];
    }
    $ip = @gethostbyname(@gethostname());
    if ($ip && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) && strpos($ip, '127.') !== 0) return $ip;
    return '';
}

// The address a PHONE can use to reach this site, folder included, without a slash at the end.
function pay_public_base() {
    $cfg = pay_cfg();
    if ($cfg['public_base_url'] !== '') return rtrim($cfg['public_base_url'], '/');

    $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    $host = isset($_SERVER['HTTP_HOST']) ? (string) $_SERVER['HTTP_HOST'] : '';
    if (!preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$/', $host)) $host = 'localhost';
    $name = strtolower(preg_replace('/:\d+$/', '', $host));
    $port = preg_match('/:(\d+)$/', $host, $m) ? ':' . $m[1] : '';
    if ($name === 'localhost' || strpos($name, '127.') === 0) {
        $ip = pay_lan_ip();
        if ($ip !== '') $host = $ip . $port;
    }
    $script = isset($_SERVER['SCRIPT_NAME']) ? str_replace('\\', '/', (string) $_SERVER['SCRIPT_NAME']) : '/api/index.php';
    $dir = rtrim(dirname(dirname($script)), '/');
    if ($dir === '.' || $dir === '\\') $dir = '';
    return ($https ? 'https' : 'http') . '://' . $host . $dir;
}

// false when the phone could not open the address (it still says "localhost").
function pay_base_reachable($base) {
    $host = strtolower((string) parse_url($base, PHP_URL_HOST));
    return $host !== '' && $host !== 'localhost' && strpos($host, '127.') !== 0 && $host !== '::1' && $host !== '[::1]';
}

function pay_new_token() { return bin2hex(random_bytes(12)); }       // 24 letters/numbers: nobody can guess it

// ---------- recording a payment ----------

// The payment has arrived. Safe to call twice (the second call changes nothing).
function pay_mark_paid($paymentId, $note = '') {
    ensure_paid_column();
    $result = db_tx(function () use ($paymentId, $note) {
        $p = db_one('SELECT * FROM payments WHERE id = ?' . for_update(), [$paymentId]);
        if (!$p) return null;
        $o = db_one('SELECT * FROM orders WHERE id = ?' . for_update(), [$p['order_id']]);
        if (!$o) return null;

        $now = now_utc();
        if ($p['status'] !== 'paid') db_exec("UPDATE payments SET status = 'paid', paid_at = ?, checked_at = ? WHERE id = ?", [$now, $now, $p['id']]);
        if (!empty($o['paid_at'])) return ['id' => (int) $o['id'], 'changed' => false];       // already recorded

        $label = pay_label_for($p);
        if ($o['status'] === 'Cancelled') {
            // the money arrived after the order was cancelled (for example it was paid at the last second): the café must refund it
            add_event($o['id'], 'Cancelled', 'Cancelled', null, 'Payment arrived after the order was cancelled. Please refund it. (' . $label . ' ' . $p['provider_ref'] . ')');
            return ['id' => (int) $o['id'], 'changed' => true];
        }
        db_exec('UPDATE orders SET paid_at = ?, payment_label = ? WHERE id = ? AND paid_at IS NULL', [$now, $label, $o['id']]);
        add_event($o['id'], $o['status'], $o['status'], null, mb_substr('Paid: ' . $label . ($note !== '' ? ' ' . $note : ''), 0, 200));
        return ['id' => (int) $o['id'], 'changed' => true];
    });
    if ($result && $result['changed']) rev_bump('orders');
    return $result;
}

function pay_label_for($payment) {
    $names = ['gcash' => 'GCash', 'maya' => 'Maya', 'qrph' => 'QR Ph'];
    return 'Cashless · ' . (isset($names[$payment['app']]) ? $names[$payment['app']] : 'Online');
}

// ---------- PayMongo ----------

function paymongo_call($method, $path, $body = null) {
    $cfg = pay_cfg();
    if ($cfg['key'] === '') fail('Online payment is not set up yet. The PayMongo key is missing in api/config.php.', 503, 'pay_not_ready');

    $url = rtrim($cfg['api'], '/') . $path;
    $headers = ['Authorization: Basic ' . base64_encode($cfg['key'] . ':'), 'Accept: application/json', 'Content-Type: application/json'];
    $json = $body === null ? null : json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $raw = false;
    $code = 0;
    $err = '';

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_TIMEOUT        => 20,
            CURLOPT_CONNECTTIMEOUT => 8,
        ]);
        if ($json !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $json);
        if ($cfg['ca_bundle'] !== '') curl_setopt($ch, CURLOPT_CAINFO, $cfg['ca_bundle']);
        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
    } else {
        $ctx = stream_context_create(['http' => [
            'method' => $method, 'header' => implode("\r\n", $headers), 'content' => $json === null ? '' : $json,
            'timeout' => 20, 'ignore_errors' => true,
        ]]);
        $raw = @file_get_contents($url, false, $ctx);
        if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) $code = (int) $m[1];
        if ($raw === false) $err = 'request failed (is the openssl extension on?)';
    }

    $generic = 'We could not reach the payment service. Please try again in a moment.';
    if ($raw === false) {
        error_log('[Juviru] PayMongo ' . $method . ' ' . $path . ': ' . $err);
        fail(lv_config()['debug'] ? 'PayMongo: ' . $err : $generic, 502, 'pay_provider');
    }
    $data = json_decode($raw, true);
    if ($code >= 400 || !is_array($data)) {
        $detail = isset($data['errors'][0]['detail']) ? (string) $data['errors'][0]['detail'] : 'HTTP ' . $code;
        error_log('[Juviru] PayMongo ' . $method . ' ' . $path . ' -> ' . $code . ': ' . $detail);
        fail(lv_config()['debug'] ? 'PayMongo: ' . $detail : 'The payment service could not start this payment. Please try again.', 502, 'pay_provider');
    }
    return $data;
}

// Ask PayMongo for a QR (computer) or an app link (phone). Returns ['ref' => ..., 'qrImage' => ..., 'openUrl' => ..., 'app' => ...]
function paymongo_start($order, $app, $device) {
    $cents = to_cents($order['total']);
    if ($cents < 100) fail('This total is too small for an online payment.', 409);
    $type = $device === 'phone' ? ($app === 'maya' ? 'paymaya' : 'gcash') : 'qrph';     // computer: one QR that every bank / e-wallet app can scan

    $intent = paymongo_call('POST', '/payment_intents', ['data' => ['attributes' => [
        'amount' => $cents,                          // PayMongo counts in centavos: 20000 = ₱200.00
        'currency' => 'PHP',
        'payment_method_allowed' => [$type],
        'description' => 'Juviru Café order ' . $order['number'],
        'metadata' => ['order' => $order['number']],
    ]]]);
    $id = isset($intent['data']['id']) ? (string) $intent['data']['id'] : '';
    $clientKey = isset($intent['data']['attributes']['client_key']) ? (string) $intent['data']['attributes']['client_key'] : '';
    if ($id === '' || $clientKey === '') fail('The payment service sent an unexpected reply.', 502, 'pay_provider');

    $method = paymongo_call('POST', '/payment_methods', ['data' => ['attributes' => ['type' => $type]]]);
    $methodId = isset($method['data']['id']) ? (string) $method['data']['id'] : '';
    if ($methodId === '') fail('The payment service sent an unexpected reply.', 502, 'pay_provider');

    $attrs = ['payment_method' => $methodId, 'client_key' => $clientKey];
    if ($type !== 'qrph') $attrs['return_url'] = pay_public_base() . '/index.html?pay=' . rawurlencode($order['number']);
    $attached = paymongo_call('POST', '/payment_intents/' . rawurlencode($id) . '/attach', ['data' => ['attributes' => $attrs]]);
    $next = isset($attached['data']['attributes']['next_action']) ? $attached['data']['attributes']['next_action'] : null;

    $out = ['ref' => $id, 'qrImage' => '', 'openUrl' => '', 'app' => $type === 'qrph' ? 'qrph' : $app];
    if ($type === 'qrph') {
        $img = isset($next['code']['image_url']) ? (string) $next['code']['image_url'] : '';
        if (!preg_match('#^data:image/(png|jpeg|jpg|svg\+xml);base64,[A-Za-z0-9+/=]+$#', $img)) fail('The payment service did not send a QR code.', 502, 'pay_provider');
        $out['qrImage'] = $img;
    } else {
        $link = isset($next['redirect']['url']) ? (string) $next['redirect']['url'] : '';
        if (!preg_match('#^https?://#i', $link)) fail('The payment service did not send a link to ' . PAY_APPS[$app] . '.', 502, 'pay_provider');
        $out['openUrl'] = $link;
    }
    return $out;
}

// 'paid' | 'pending' | 'failed' (the customer backed out, or the time ran out)
function paymongo_state($ref) {
    $res = paymongo_call('GET', '/payment_intents/' . rawurlencode($ref));
    $status = isset($res['data']['attributes']['status']) ? (string) $res['data']['attributes']['status'] : '';
    if ($status === 'succeeded') return 'paid';
    if ($status === 'awaiting_payment_method') return 'failed';      // PayMongo: back to "no method" = cancelled or timed out
    return 'pending';
}

// ---------- checking an order ----------

// The payment state of an order:  'paid' | 'cancelled' | 'pending' | 'failed' | 'none'
// $force skips the "don't ask PayMongo more than once every 2 seconds" rule (used right before an unpaid order is cancelled).
function pay_state_for_order(array $order, $force = false) {
    if (!empty($order['paid_at'])) return 'paid';
    if ($order['status'] === 'Cancelled') return 'cancelled';
    if (!isset($order['payment_method']) || $order['payment_method'] !== 'cashless') return 'none';
    return pay_check_open_payments($order, $force);
}

// Looks at every payment try of this order that is still open (a customer can try GCash, go back, try Maya...).
// A try that PayMongo says is paid is recorded. 'paid' if any try is paid, 'pending' if one is still open, otherwise 'failed' (or 'none' = never tried).
function pay_check_open_payments(array $order, $force = false) {
    ensure_payments_table();
    $rows = db_all('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC', [$order['id']]);
    if (!$rows) return 'none';

    $open = false;
    $now = now_utc();
    foreach ($rows as $p) {
        if ($p['status'] === 'paid') return 'paid';
        if ($p['status'] !== 'pending') continue;

        if ($now >= $p['expires_at']) {
            db_exec("UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'pending'", [$p['id']]);
            continue;
        }
        if ($p['provider'] === 'paymongo') {
            $recent = $p['checked_at'] && (strtotime($now . ' UTC') - strtotime($p['checked_at'] . ' UTC')) < 2;
            if ($recent && !$force) { $open = true; continue; }
            try {
                $state = paymongo_state($p['provider_ref']);
            } catch (ApiException $e) {
                $open = true;                                   // a network hiccup is not a failed payment: ask again next time
                continue;
            }
            db_exec('UPDATE payments SET checked_at = ? WHERE id = ?', [$now, $p['id']]);
            if ($state === 'paid') {
                pay_mark_paid($p['id'], $p['provider_ref']);
                return 'paid';
            }
            if ($state === 'failed') {
                db_exec("UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'pending'", [$p['id']]);
                continue;
            }
        }
        $open = true;
    }
    return $open ? 'pending' : 'failed';
}

// Real payments: the customer may have paid in the app and never come back to the page. Whenever any page asks "did anything change?",
// look at the few orders that are still waiting (at most 5, each at most every 5 seconds) so the café sees "paid" without anyone pressing anything.
function pay_reconcile_pending() {
    if (pay_cfg()['mode'] !== 'paymongo') return;
    ensure_payments_table();
    $now = now_utc();
    $stale = gmdate('Y-m-d H:i:s', time() - 5);
    $ids = db_all(
        "SELECT DISTINCT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE p.provider = 'paymongo' AND p.status = 'pending' AND p.expires_at > ? AND (p.checked_at IS NULL OR p.checked_at < ?)
            AND o.paid_at IS NULL
          LIMIT 5",
        [$now, $stale]
    );
    foreach ($ids as $r) {
        // includes orders that were cancelled a moment ago: if the money still arrives, the order's history says "refund it"
        $order = db_one('SELECT * FROM orders WHERE id = ?', [$r['order_id']]);
        if ($order) pay_check_open_payments($order);
    }
}
