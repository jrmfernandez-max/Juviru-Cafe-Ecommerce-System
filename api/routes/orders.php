<?php
// =====================================
// JUVIRU CAFÉ - ORDERS
// Customers place orders. Admin and couriers move them along. Every rule is checked HERE.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

// ---------- place an order (customer) ----------

// Checks the time slot picked for "Order for later" and returns it as text like "3:30 PM".
function later_time_label($raw) {
    $cfg = lv_config();
    $raw = is_string($raw) ? trim($raw) : '';
    if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $raw, $m)) {
        fail('Please pick a time for your order.', 422);
    }
    $picked = (int) $m[1] * 60 + (int) $m[2];
    $open   = hhmm_to_minutes($cfg['store']['open']);
    $close  = hhmm_to_minutes($cfg['store']['close']);
    $now    = hhmm_to_minutes(lv_hhmm());

    if ($picked < $open || $picked > $close - 30) {
        fail('Please pick a time within our hours (' . store_hours_label() . '). The last slot is 30 minutes before closing.', 422);
    }
    if ($picked < $now + (int) $cfg['later_min_minutes']) {
        fail(store_is_open()
            ? 'That time is too soon. Please pick a later time slot, or choose As soon as possible.'
            : 'That time is not available today. Please pick another time slot.', 422);
    }
    return date('g:i A', strtotime($raw));
}

function hhmm_to_minutes($hhmm) {
    $parts = explode(':', (string) $hhmm);
    return (int) $parts[0] * 60 + (int) (isset($parts[1]) ? $parts[1] : 0);
}

function route_orders_create() {
    $user = require_role('customer');
    $in = read_json();
    $cfg = lv_config();

    $type = (string) (isset($in['type']) ? $in['type'] : 'Delivery');
    if (!in_array($type, ORDER_TYPES, true)) fail('Please choose Delivery, Pick up or Dine in.', 422);
    $delivery = $type === 'Delivery';

    // What the customer chose under "When": a delivery speed, "As soon as possible" or "Order for later".
    $asap = $cfg['asap_option'];
    $laterOption = $cfg['later_option'];
    $speeds = delivery_fees();                                                          // ['Standard • 45 mins' => 60, ...]
    $whenRaw = isset($in['when']) ? $in['when'] : '';
    $when = is_string($whenRaw) ? $whenRaw : '';
    if ($when !== $asap && $when !== $laterOption && !isset($speeds[$when])) fail('Please choose when you want your order.', 422);
    if ($type === 'Dine in') $when = $asap;                                             // dine in: they are coming now, no time to pick
    elseif (!$delivery && $when !== $laterOption) $when = $asap;                        // pick up has no delivery speeds: any speed = "as soon as possible"
    elseif ($delivery && $when === $asap) $when = $cfg['default_delivery'];             // a delivery that says "as soon as possible" (older page) = the default speed
    $isLater = $when === $laterOption;

    // Closed: no Dine in and nothing "as soon as possible" (not the delivery speeds either). Only "Order for later" is accepted.
    if (!store_is_open()) {
        if ($type === 'Dine in') {
            fail('Dine in is not available while we are closed. Orders are open ' . store_hours_label() . '. You can still order Delivery or Pick up for later today.', 409, 'closed');
        }
        if (!$isLater) {
            fail('We are closed right now. Orders are open ' . store_hours_label() . '. You can still choose Order for later.', 409, 'closed');
        }
    }

    if ($isLater) {
        // "Order for later" needs a real time today: HH:MM, inside store hours, not too soon.
        $when .= ' • ' . later_time_label(isset($in['schedule']) ? $in['schedule'] : '');
    }


    $method = (string) (isset($in['payment']) ? $in['payment'] : 'cash');
    if ($method === 'gcash') $method = 'cashless';          // old pages (cached in a browser) still send "gcash": same thing, new name
    if (!in_array($method, ['cash', 'cashless'], true)) fail('Please choose a payment method.', 422);
    $paymentLabel = $method === 'cashless' ? 'Cashless' : ($delivery ? 'Cash on delivery' : 'Pay at the counter');

    $phone = v_phone(isset($in['phone']) ? $in['phone'] : '', $delivery);
    $address = $delivery ? v_address(isset($in['address']) ? $in['address'] : '') : '';
    $pin = $delivery ? v_pin($in) : null;               // the map pin from "Use my current location" (optional)
    $notes = clean_text(isset($in['notes']) ? $in['notes'] : '', 160);

    // How many unfinished orders does this customer already have? (stops spam)
    $open = (int) db_val(
        "SELECT COUNT(*) FROM orders WHERE customer_id = ? AND status NOT IN ('Completed', 'Delivered', 'Cancelled')",
        [$user['id']]
    );
    if ($open >= $cfg['customer_max_open_orders']) {
        fail('You already have ' . $open . ' orders in progress. Please wait for one to finish.', 429, 'too_many');
    }

    // ---- the bag: we trust only the product IDs and quantities, NEVER the prices ----
    $lines = isset($in['items']) ? $in['items'] : [];
    if (!is_array($lines) || !$lines) fail('Your bag is empty.', 422);
    if (count($lines) > 30) fail('Too many different items in one order.', 422);

    $wanted = [];
    foreach ($lines as $line) {
        $id = is_array($line) && isset($line['id']) ? (string) $line['id'] : '';
        $qty = is_array($line) && isset($line['quantity']) ? (int) $line['quantity'] : 0;
        if ($id === '' || $qty < 1 || $qty > 20) fail('One of the items in your bag is not valid.', 422);
        $wanted[$id] = min(20, (isset($wanted[$id]) ? $wanted[$id] : 0) + $qty);
    }

    $found = [];
    foreach (db_all('SELECT * FROM products WHERE id IN (' . placeholders(count($wanted)) . ')', array_keys($wanted)) as $p) {
        $found[$p['id']] = $p;
    }

    $gone = [];
    foreach ($wanted as $id => $qty) {
        if (!isset($found[$id]) || (int) $found[$id]['available'] !== 1 || !empty($found[$id]['archived'])) $gone[$id] = isset($found[$id]) ? $found[$id]['name'] : $id;
    }
    if ($gone) {
        fail('Some items are no longer available: ' . implode(', ', $gone) . '. Please update your bag.', 409, 'unavailable',
            ['unavailableIds' => array_keys($gone)]);
    }

    $subtotal = 0;
    foreach ($wanted as $id => $qty) $subtotal += to_cents($found[$id]['price']) * $qty;
    // The fee comes from the speed the customer picked (the server decides, never the page); "Order for later" uses 'later_fee'
    // from api/config.php (0 = free, no price shown). Pick up and dine in are free.
    $fee = $delivery ? ($isLater ? (int) $cfg['later_fee'] : (isset($speeds[$when]) ? $speeds[$when] : delivery_fee_from())) * 100 : 0;
    $total = $subtotal + $fee;
    $now = now_utc();

    // Same customer + same key = the same order. Return the one that already exists instead of creating a second.
    $key = isset($in['clientKey']) && is_string($in['clientKey']) && preg_match('/^[A-Za-z0-9_-]{8,40}$/', $in['clientKey']) ? $in['clientKey'] : null;
    ensure_client_key_column();
    if ($key) {
        $dup = db_one('SELECT id FROM orders WHERE customer_id = ? AND client_key = ?', [$user['id'], $key]);
        if ($dup) json_out(['ok' => true, 'duplicate' => true, 'order' => load_order_by_id($dup['id'], 'customer')], 200);
    }

    ensure_paid_column();
    if ($pin) ensure_pin_columns();                     // older databases get the two pin columns the first time a pinned order comes in

    try {
    $orderId = db_tx(function () use ($user, $type, $when, $method, $paymentLabel, $phone, $address, $pin, $notes, $wanted, $found, $subtotal, $fee, $total, $now, $key) {
        // temporary unique number, replaced by the real one as soon as we know the order's id
        db_exec(
            'INSERT INTO orders (number, customer_id, customer_name, customer_email, type, status, when_text, payment_method, payment_label,
                                 phone, address, notes, subtotal, delivery_fee, total, courier_id, cancel_reason, created_at, status_at, completed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL)',
            ['T' . bin2hex(random_bytes(8)), $user['id'], $user['name'], $user['email'], $type, 'Pending', $when, $method, $paymentLabel,
             $phone, $address, $notes, cents_to_str($subtotal), cents_to_str($fee), cents_to_str($total), '', $now, $now]
        );
        $id = db_last_id();
        db_exec('UPDATE orders SET number = ? WHERE id = ?', ['LV-' . str_pad((string) $id, 6, '0', STR_PAD_LEFT), $id]);
        if ($key) db_exec('UPDATE orders SET client_key = ? WHERE id = ?', [$key, $id]);
        if ($pin) db_exec('UPDATE orders SET lat = ?, lng = ? WHERE id = ?', [$pin[0], $pin[1], $id]);

        foreach ($wanted as $pid => $qty) {            // a copy of name + price, so later menu edits never change old orders
            db_exec(
                'INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, ?, ?, ?)',
                [$id, $pid, $found[$pid]['name'], $found[$pid]['price'], $qty]
            );
        }
        stock_take($id, 'LV-' . str_pad((string) $id, 6, '0', STR_PAD_LEFT), $wanted, $found, $user);   // counted products: take from stock (fails if not enough)
        db_exec('DELETE FROM carts WHERE user_id = ?', [$user['id']]);                 // the saved bag becomes the order
        add_event($id, null, 'Pending', $user, 'Order placed');
        return $id;
    });
    } catch (PDOException $e) {
        // two taps arrived at the same moment: the unique key stopped the second one. Hand back the first order.
        $dup = $key ? db_one('SELECT id FROM orders WHERE customer_id = ? AND client_key = ?', [$user['id'], $key]) : null;
        if (!$dup) throw $e;
        json_out(['ok' => true, 'duplicate' => true, 'order' => load_order_by_id($dup['id'], 'customer')], 200);
    }

    rev_bump('orders');
    json_out(['ok' => true, 'order' => load_order_by_id($orderId, 'customer')], 201);
}

// ---------- list orders (what you get depends on who you are) ----------

function route_orders_list() {
    $user = require_login();
    expire_orders();
    ensure_extras();
    $meta = [];

    if (in_array($user['role'], OPS_ROLES, true)) {
        $limit = max(1, min(500, (int) (isset($_GET['limit']) ? $_GET['limit'] : 200)));
        $offset = max(0, (int) (isset($_GET['offset']) ? $_GET['offset'] : 0));
        $visible = cafe_visible_sql('o');                  // unpaid Cashless orders are not the café's yet
        $rows = db_all(ORDER_SELECT . " WHERE $visible ORDER BY o.id DESC LIMIT $limit OFFSET $offset");
        $meta['total'] = (int) db_val("SELECT COUNT(*) FROM orders o WHERE $visible");

    } elseif ($user['role'] === 'courier') {
        // ONLY this courier's own orders: the ones on their list (assigned, not delivered yet) + their recent finished ones.
        // Orders of other couriers, and orders nobody has been assigned to, are never sent to a courier.
        $rows = array_merge(
            db_all(ORDER_SELECT . " WHERE o.courier_id = ? AND o.type = 'Delivery' AND o.status IN ('Processing', 'Out for delivery') ORDER BY o.id", [$user['id']]),
            db_all(ORDER_SELECT . " WHERE o.courier_id = ? AND o.status IN ('Completed', 'Delivered') ORDER BY o.completed_at DESC LIMIT 30", [$user['id']])
        );
        $meta['deliveredToday'] = (int) db_val(
            "SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status IN ('Completed', 'Delivered') AND completed_at >= ?",
            [$user['id'], day_start_utc()]
        );

    } else {
        $rows = db_all(ORDER_SELECT . ' WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 100', [$user['id']]);
    }

    json_out(['ok' => true, 'orders' => shape_orders($rows, $user['role']), 'meta' => $meta]);
}

// ---------- change status ----------

function find_order_for_update($number) {
    $row = db_one('SELECT * FROM orders WHERE number = ?' . for_update(), [(string) $number]);
    if (!$row) fail('Order not found.', 404);
    return $row;
}

function route_orders_status() {
    $user = require_login();
    ensure_extras();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $to = isset($in['status']) ? (string) $in['status'] : '';
    $reason = clean_text(isset($in['reason']) ? $in['reason'] : '', 160);
    if (!in_array($to, ALL_STATUSES, true)) fail('Unknown status.', 422);

    ensure_paid_column();
    $orderId = db_tx(function () use ($user, $number, $to, $reason) {
        $row = find_order_for_update($number);

        $problem = transition_error($user, $row, $to);
        if ($problem) fail($problem, 409, 'bad_transition');

        // A customer who cancels must say why (the café sees it in the dashboard). Checked AFTER the "is this allowed?" rules above.
        if ($to === 'Cancelled' && $user['role'] === 'customer') {
            if (mb_strlen($reason) < 3) fail('Please tell us why you want to cancel this order.', 422, 'reason_required');
            $reason = mb_substr('Customer: ' . $reason, 0, 160);
        }

        $now = now_utc();
        $set = 'status = ?, status_at = ?';
        $params = [$to, $now];
        if (is_done($to)) { $set .= ', completed_at = ?'; $params[] = $now; }
        if ($to === 'Cancelled') { $set .= ', cancel_reason = ?'; $params[] = $reason; }
        $params[] = $row['id'];
        $params[] = $row['status'];

        // "...AND status = old status": if someone else changed it a moment ago, this updates nothing.
        if (db_exec("UPDATE orders SET $set WHERE id = ? AND status = ?", $params) !== 1) {
            fail('Someone just changed this order. Please refresh and try again.', 409, 'conflict');
        }
        add_event($row['id'], $row['status'], $to, $user, $reason);
        if (is_final($to)) stop_tracking($row['id']);                 // the live map stops the moment the order is Delivered / Cancelled
        if ($to === 'Cancelled') stock_return($row['id'], $user);
        return $row['id'];
    });

    rev_bump('orders');
    auto_assign_deliveries();                     // just confirmed, or a courier was just freed
    json_out(['ok' => true, 'order' => load_order_by_id($orderId, $user['role'])]);
}

// ---------- pay for a Cashless order ----------
// The practice CARD form (card details are never sent here). Only the customer who owns the order can use it.
// GCash / Maya never come through here: the payment itself confirms them (routes/pay.php).
function route_orders_pay() {
    $user = require_login();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $method = isset($in['method']) && is_string($in['method']) ? $in['method'] : '';
    // GCash / Maya are NOT accepted here: they are confirmed by the payment itself (see routes/pay.php), never by the customer saying "I paid".
    $labels = ['card' => 'Card'];
    if (in_array($method, ['gcash', 'maya'], true)) fail('GCash and Maya payments are confirmed automatically once you pay in the app. Please use the payment screen.', 422, 'use_pay_flow');
    if (!isset($labels[$method])) fail('Please choose how you paid.', 422);
    if ($method === 'card' && !pay_cfg()['card']) fail('Card payments are not available right now. Please use GCash or Maya.', 409, 'card_off');
    if ($user['role'] !== 'customer') fail('Only the customer can pay for an order.', 403);

    ensure_paid_column();
    $orderId = db_tx(function () use ($user, $number) {
        $row = find_order_for_update($number);
        if ((int) $row['customer_id'] !== (int) $user['id']) fail('That order is not yours.', 403);
        if ($row['payment_method'] !== 'cashless') fail('This order is paid in cash. There is nothing to pay online.', 409);
        if ($row['status'] === 'Cancelled') fail('This order was cancelled (for example because it was not paid in time). Please place a new order.', 409, 'cancelled');
        if (!empty($row['paid_at'])) fail('This order is already paid.', 409, 'already_paid');

        $now = now_utc();
        db_exec('UPDATE orders SET paid_at = ?, payment_label = ? WHERE id = ?', [$now, 'Card', $row['id']]);
        add_event($row['id'], $row['status'], $row['status'], $user, 'Paid: practice card');
        return $row['id'];
    });

    rev_bump('orders');
    json_out(['ok' => true, 'order' => load_order_by_id($orderId, $user['role'])]);
}

// Admin records that a cancelled, already-paid Cashless order has been refunded (the money itself is returned outside this website).
function route_orders_refund() {
    $admin = require_role(OPS_ROLES);
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    ensure_refund_column();

    $orderId = db_tx(function () use ($admin, $number) {
        $row = find_order_for_update($number);
        if ($row['payment_method'] !== 'cashless' || empty($row['paid_at'])) fail('Only a paid Cashless order can be refunded.', 409);
        if ($row['status'] !== 'Cancelled') fail('Cancel the order first, then record the refund.', 409);
        if (!empty($row['refunded_at'])) fail('This order is already marked as refunded.', 409);
        db_exec('UPDATE orders SET refunded_at = ? WHERE id = ? AND refunded_at IS NULL', [now_utc(), $row['id']]);
        add_event($row['id'], 'Cancelled', 'Cancelled', $admin, 'Refunded');
        return $row['id'];
    });

    rev_bump('orders');
    json_out(['ok' => true, 'order' => load_order_by_id($orderId, 'admin')]);
}
