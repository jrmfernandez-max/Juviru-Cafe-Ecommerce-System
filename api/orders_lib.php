<?php
// =====================================
// JUVIRU CAFÉ - ORDER RULES
// ONE place that decides how an order may move from one status to another.
// (The old localStorage version checked these rules in the browser, which anyone could skip.)
//
//   Pick up / Dine in :  Pending -> Processing -> Ready -> Completed
//   Delivery          :  Pending -> Processing -> Out for delivery -> Delivered
//        Pending     = the customer placed it (the customer may still cancel)
//        Processing  = staff confirmed it (the customer can NOT cancel any more). The next free courier in line gets it
//                      by itself (or the staff picks one). The courier then marks it as picked up (orders.picked_up_at)
//        Out for delivery = only the assigned courier sets this, and only after picking it up
//        Delivered   = only the assigned courier sets this, and ONLY after a proof photo was saved
//   Any unfinished order can be Cancelled by staff/admin. Completed, Delivered and Cancelled are final.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

const ORDER_STEPS    = ['Pending', 'Processing', 'Ready', 'Completed'];
const DELIVERY_STEPS = ['Pending', 'Processing', 'Out for delivery', 'Delivered'];
const ALL_STATUSES   = ['Pending', 'Processing', 'Ready', 'Out for delivery', 'Completed', 'Delivered', 'Cancelled'];
const OPS_ROLES      = ['admin', 'staff'];       // who may run the day-to-day orders (the Staff page; admin keeps a backup right)
const ORDER_TYPES    = ['Delivery', 'Pick up', 'Dine in'];

function steps_for($type) { return $type === 'Delivery' ? DELIVERY_STEPS : ORDER_STEPS; }

function is_final($status) { return $status === 'Completed' || $status === 'Delivered' || $status === 'Cancelled'; }

// A finished, successful order: a Pick up / Dine in order is "Completed", a Delivery is "Delivered".
function is_done($status) { return $status === 'Completed' || $status === 'Delivered'; }
const DONE_SQL = "('Completed', 'Delivered')";

function next_status($row) {
    $steps = steps_for($row['type']);
    $i = array_search($row['status'], $steps, true);
    return ($i !== false && $i < count($steps) - 1) ? $steps[$i + 1] : null;
}

function prev_status($row) {
    $steps = steps_for($row['type']);
    $i = array_search($row['status'], $steps, true);
    return ($i !== false && $i > 0) ? $steps[$i - 1] : null;
}

// Returns a message if this person may NOT move this order to $to, or null when it is allowed.
function transition_error($user, $row, $to) {
    $from = $row['status'];
    $delivery = $row['type'] === 'Delivery';

    if (is_final($from)) return 'This order is already ' . strtolower($from) . '.';
    if ($from === $to) return 'The order is already ' . $to . '.';
    if ($to !== 'Cancelled' && needs_payment($row)) return 'This order is waiting for the customer to pay. It can be started once it is paid.';

    if (in_array($user['role'], OPS_ROLES, true)) {
        if ($to === 'Cancelled') return null;
        if ($delivery) {
            // staff confirm the order; the courier does everything after that
            if ($from === 'Pending' && $to === 'Processing') return null;
            if ($to === 'Out for delivery' || $to === 'Delivered') return 'Only the courier assigned to this order can start and finish its delivery.';
            return "An order can't jump from $from to $to.";
        }
        $allowed = $to === next_status($row) || $to === prev_status($row);
        if (!$allowed) return "An order can't jump from $from to $to. Move it one step at a time.";
        return null;
    }

    if ($user['role'] === 'courier') {
        if (!$delivery || (int) $row['courier_id'] !== (int) $user['id']) return 'That order is not on your list.';
        if ($from === 'Processing' && $to === 'Out for delivery') {
            if (empty($row['picked_up_at'])) return 'Mark the order as picked up first.';
            $c = db_one('SELECT id FROM users WHERE id = ? AND role = ? AND active = 1', [$user['id'], 'courier']);
            return $c ? null : 'Your account is not active.';
        }
        if ($from === 'Out for delivery' && $to === 'Delivered') {
            // the rule of the project: no photo of the handover, no "Delivered" (checked here, on the server, not just by greying a button)
            if (!delivery_proof_exists($row['id'])) return 'Upload the proof-of-delivery photo first. An order can only be marked Delivered after the photo is saved.';
            return null;
        }
        return "You can't change that order from $from to $to.";
    }

    if ($user['role'] === 'customer') {
        if ((int) $row['customer_id'] !== (int) $user['id']) return 'That order is not yours.';
        if ($to !== 'Cancelled') return 'Only the café can change the status of an order.';
        if ($from === 'Pending') return null;
        return 'The café already confirmed your order, so it can no longer be cancelled here. Please contact the café.';
    }

    return 'Not allowed.';
}

// Audit trail: who changed what, and when.
function add_event($orderId, $from, $to, $user, $note = '') {
    db_exec(
        'INSERT INTO order_events (order_id, from_status, to_status, actor_id, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$orderId, $from, $to, $user ? $user['id'] : null, $user ? $user['role'] : 'system', mb_substr($note, 0, 200), now_utc()]
    );
    // messages for the customer / courier / admin (see routes/extras.php). A problem here must never stop an order.
    if (function_exists('notify_for_event')) {
        try { notify_for_event($orderId, $from, $to, $user, (string) $note); } catch (Throwable $e) { /* ignore */ }
    }
}

// ---------- paying first (Cashless) ----------
// A Cashless order must be paid before the café starts it. `paid_at` is empty until then. Cash orders never need it.
// Older databases get the column here, once. Cashless orders that already exist count as paid (they were made before this rule).
function ensure_paid_column() {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        db_val('SELECT paid_at FROM orders WHERE 1 = 0');
        return;
    } catch (Throwable $e) { /* missing: add it below */ }
    try {
        db_exec('ALTER TABLE orders ADD COLUMN paid_at DATETIME NULL');
        db_exec("UPDATE orders SET paid_at = created_at WHERE payment_method <> 'cash'");
    } catch (Throwable $e) {
        db_val('SELECT paid_at FROM orders WHERE 1 = 0');       // another request added it a moment ago: fine
    }
}

function needs_payment($row) {
    return isset($row['payment_method']) && $row['payment_method'] === 'cashless'
        && empty($row['paid_at']) && !is_final($row['status']);
}

// What the café (admin) is allowed to see. A Cashless order nobody has paid is still the customer's business: it only
// shows up for the café once the money is in. (A payment that arrives after the order was cancelled stays visible, so it can be refunded.)
// $alias is the table alias used in the query ('o'), or '' when the query has none.
function cafe_visible_sql($alias = 'o') {
    ensure_paid_column();
    if (function_exists('ensure_payments_table')) ensure_payments_table();
    $p = $alias === '' ? '' : $alias . '.';
    return "(NOT ({$p}payment_method = 'cashless' AND {$p}paid_at IS NULL)"
         . " OR EXISTS (SELECT 1 FROM payments pp WHERE pp.order_id = {$p}id AND pp.status = 'paid'))";
}

// Cancels, by itself: (1) Cashless orders nobody paid in time, (2) cash Pick up / Dine in orders that sat Ready and were never collected.
// Runs whenever a page checks for news, so the dashboard and the customer see it without anyone pressing anything.
function expire_orders() {
    ensure_paid_column();
    if (function_exists('pay_reconcile_pending')) pay_reconcile_pending();      // real payments: notice a payment made in the app first
    $cfg = lv_config();
    $unpaidCut = gmdate('Y-m-d H:i:s', time() - 60 * (int) $cfg['pay_window_minutes']);
    $collectCut = gmdate('Y-m-d H:i:s', time() - 60 * (int) $cfg['collect_window_minutes']);

    $rows = db_all(
        "SELECT id, status, payment_method FROM orders
          WHERE (payment_method = 'cashless' AND paid_at IS NULL AND status = 'Pending' AND created_at < ?)
             OR (payment_method = 'cash' AND type IN ('Pick up', 'Dine in') AND status = 'Ready' AND status_at < ?)",
        [$unpaidCut, $collectCut]
    );
    $changed = false;
    foreach ($rows as $r) {
        // Real payments (PayMongo): the customer may have paid a moment ago and closed the page. Ask before cancelling.
        if ($r['payment_method'] === 'cashless' && function_exists('pay_cfg') && pay_cfg()['mode'] === 'paymongo') {
            $full = db_one('SELECT * FROM orders WHERE id = ?', [$r['id']]);
            if ($full && pay_state_for_order($full, true) === 'paid') { $changed = true; continue; }
        }
        $why = $r['payment_method'] === 'cashless'
            ? 'Not paid in ' . (int) $cfg['pay_window_minutes'] . ' minutes'
            : 'No-show: not collected in ' . (int) $cfg['collect_window_minutes'] . ' minutes';
        $now = now_utc();
        // "...AND status = old status": if someone moved it a moment ago, this changes nothing
        $done = db_exec('UPDATE orders SET status = ?, status_at = ?, cancel_reason = ? WHERE id = ? AND status = ?', ['Cancelled', $now, $why, $r['id'], $r['status']]);
        if ($done === 1) { add_event($r['id'], $r['status'], 'Cancelled', null, $why); if (function_exists('stock_return')) stock_return($r['id']); $changed = true; }
    }
    if ($changed) rev_bump('orders');
}

// ---------- the map pin columns ----------
// New installs get orders.lat / orders.lng from database.sql. A database made before that gets them here, once,
// the first time an order with a pin arrives (so nobody has to re-import anything).
function ensure_pin_columns() {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        db_val('SELECT lat, lng FROM orders WHERE 1 = 0');
        return;                                           // already there
    } catch (Throwable $e) { /* missing: add them below */ }
    try {
        if (db_driver() === 'mysql') {
            db_exec('ALTER TABLE orders ADD COLUMN lat DECIMAL(9,6) NULL, ADD COLUMN lng DECIMAL(9,6) NULL');
        } else {
            db_exec('ALTER TABLE orders ADD COLUMN lat DECIMAL(9,6)');
            db_exec('ALTER TABLE orders ADD COLUMN lng DECIMAL(9,6)');
        }
    } catch (Throwable $e) {
        db_val('SELECT lat, lng FROM orders WHERE 1 = 0');     // two orders arrived at the same moment and the other one added them: fine. Still missing: this throws.
    }
}

// ---------- duplicate-order guard ----------
// The checkout page sends a random key with every order. The same customer sending the same key twice (double tap,
// slow network + retry) gets the order they already made instead of a second one. Older databases get the column here, once.
function ensure_client_key_column() {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        db_val('SELECT client_key FROM orders WHERE 1 = 0');
        return;
    } catch (Throwable $e) { /* missing: add it below */ }
    try {
        db_exec('ALTER TABLE orders ADD COLUMN client_key VARCHAR(40) NULL');
        db_exec('CREATE UNIQUE INDEX uq_orders_client ON orders (customer_id, client_key)');
    } catch (Throwable $e) {
        db_val('SELECT client_key FROM orders WHERE 1 = 0');   // another request added it a moment ago: fine
    }
}

// ---------- refunds ----------
// A Cashless order that was paid and then cancelled needs its money given back. The café does that outside the website
// (GCash / Maya / bank) and then taps "Mark as refunded", which saves WHEN. Older databases get the column here, once.
function ensure_refund_column() {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        db_val('SELECT refunded_at FROM orders WHERE 1 = 0');
        return;
    } catch (Throwable $e) { /* missing: add it below */ }
    try {
        db_exec('ALTER TABLE orders ADD COLUMN refunded_at DATETIME NULL');
    } catch (Throwable $e) {
        db_val('SELECT refunded_at FROM orders WHERE 1 = 0');
    }
}

// Payment status, kept apart from the order status: Unpaid | Pending | Paid | Refunded
// Payment status is separate from the order status: Unpaid | Pending (waiting for the payment) | Paid | Failed | Refunded.
// $lastPay = the status of the newest online payment try ('pending', 'paid', 'failed', 'expired') or null when there was none.
function payment_status_of($r, $lastPay = null) {
    if ($r['payment_method'] === 'cashless') {
        if (!empty($r['refunded_at'])) return 'Refunded';
        if (!empty($r['paid_at'])) return 'Paid';
        if ($r['status'] === 'Cancelled') return ($lastPay === 'failed' || $lastPay === 'expired') ? 'Failed' : 'Unpaid';
        if ($lastPay === 'failed' || $lastPay === 'expired') return 'Failed';
        return $lastPay === 'pending' ? 'Pending' : 'Unpaid';
    }
    return is_done($r['status']) ? 'Paid' : 'Unpaid';        // cash is collected when the order is handed over
}

// ---------- reading orders ----------

const ORDER_SELECT = 'SELECT o.*, c.username AS courier_username, c.name AS courier_name
                      FROM orders o LEFT JOIN users c ON c.id = o.courier_id';

// Turn database rows into the shape the website expects.
// $viewer decides what is shown: a courier never sees the customer's email.
function shape_orders(array $rows, $viewer) {
    if (!$rows) return [];
    if ($viewer === 'staff') $viewer = 'admin';           // the café's staff see what the admin sees
    ensure_refund_column();
    if (function_exists('ensure_extras')) ensure_extras();

    $ids = array_map(function ($r) { return (int) $r['id']; }, $rows);
    $byOrder = [];
    $items = db_all(
        'SELECT order_id, product_id, name, price, quantity FROM order_items WHERE order_id IN (' . placeholders(count($ids)) . ') ORDER BY id',
        $ids
    );
    foreach ($items as $it) {
        $byOrder[$it['order_id']][] = [
            'id' => $it['product_id'], 'name' => $it['name'],
            'price' => cents_to_num(to_cents($it['price'])), 'quantity' => (int) $it['quantity'],
        ];
    }

    // Order history (from order_events). The customer sees only real status changes; the admin sees everything, notes included.
    $history = [];
    if ($viewer !== 'courier') {
        $evs = db_all(
            'SELECT order_id, from_status, to_status, actor_role, note, created_at FROM order_events WHERE order_id IN (' . placeholders(count($ids)) . ') ORDER BY created_at, id',
            $ids
        );
        foreach ($evs as $e) {
            $failed = strpos((string) $e['note'], 'Failed delivery') === 0;
            $change = $e['from_status'] !== $e['to_status'];
            if ($viewer === 'customer' && !$change && !$failed) continue;
            $item = ['status' => $e['to_status'], 'at' => to_ms($e['created_at']), 'by' => $e['actor_role']];
            if ($failed) $item['failed'] = true;
            if ($viewer === 'admin' && $e['note'] !== '') $item['note'] = $e['note'];
            $history[$e['order_id']][] = $item;
        }
    }

    // newest online payment try per order (for the "Failed" / "Pending" payment status)
    $lastPay = [];
    if (function_exists('ensure_payments_table')) {
        ensure_payments_table();
        foreach (db_all('SELECT order_id, status FROM payments WHERE order_id IN (' . placeholders(count($ids)) . ') ORDER BY id', $ids) as $pp) $lastPay[$pp['order_id']] = $pp['status'];
    }
    // proof-of-delivery photos (one per order) and the courier's phone number
    $proofs = [];
    foreach (db_all('SELECT order_id, created_at FROM delivery_proofs WHERE order_id IN (' . placeholders(count($ids)) . ')', $ids) as $pr) $proofs[$pr['order_id']] = $pr['created_at'];
    $courierPhone = [];
    $cids = array_values(array_unique(array_filter(array_map(function ($r) { return $r['courier_id']; }, $rows))));
    if ($cids) foreach (db_all('SELECT user_id, phone FROM courier_profiles WHERE user_id IN (' . placeholders(count($cids)) . ')', $cids) as $cp) $courierPhone[$cp['user_id']] = $cp['phone'];

    $reviews = [];
    if ($viewer !== 'courier' && function_exists('ensure_extras')) {
        ensure_extras();
        foreach (db_all('SELECT order_id, rating, delivery_rating, comment FROM reviews WHERE order_id IN (' . placeholders(count($ids)) . ')', $ids) as $rv) {
            $reviews[$rv['order_id']] = ['rating' => (int) $rv['rating'], 'deliveryRating' => $rv['delivery_rating'] === null ? null : (int) $rv['delivery_rating'], 'comment' => $rv['comment']];
        }
    }

    $out = [];
    foreach ($rows as $r) {
        $delivery = $r['type'] === 'Delivery';
        $o = [
            'number'       => $r['number'],
            'customer'     => $r['customer_name'],
            'date'         => display_date($r['created_at']),
            'createdAt'    => to_ms($r['created_at']),
            'items'        => isset($byOrder[$r['id']]) ? $byOrder[$r['id']] : [],
            'subtotal'     => cents_to_num(to_cents($r['subtotal'])),
            'total'        => cents_to_num(to_cents($r['total'])),
            'type'         => $r['type'],
            'when'         => $r['when_text'],
            'payment'      => $r['payment_label'],
            'paymentStatus' => payment_status_of($r, isset($lastPay[$r['id']]) ? $lastPay[$r['id']] : null),
            'paymentMethod' => $r['payment_method'],      // "cash" or "cashless" (older orders may say "gcash"); the courier collects money only for cash
            'notes'        => $r['notes'],
            'status'       => $r['status'],
            'statusAt'     => to_ms($r['status_at']),
            'completedAt'  => to_ms($r['completed_at']),
            'cancelReason' => $r['cancel_reason'],
        ];
        if ($r['payment_method'] === 'cashless') {
            $o['paid'] = !empty($r['paid_at']) || !array_key_exists('paid_at', $r);     // Cashless: paid or still waiting
            if (!empty($r['paid_at'])) $o['paidAt'] = to_ms($r['paid_at']);
            if (!empty($r['refunded_at'])) $o['refundedAt'] = to_ms($r['refunded_at']);
        }
        if ($viewer !== 'courier') {
            $o['email'] = $r['customer_email'];
            $o['history'] = isset($history[$r['id']]) ? $history[$r['id']] : [];
            if (isset($reviews[$r['id']])) $o['review'] = $reviews[$r['id']];
        }
        if ($r['phone'] !== '' && ($delivery || $viewer !== 'courier')) $o['phone'] = $r['phone'];
        if ($delivery) {
            $o['address']     = $r['address'];
            if (isset($r['lat']) && isset($r['lng']) && $r['lat'] !== null && $r['lng'] !== null) {
                $o['pin'] = ['lat' => (float) $r['lat'], 'lng' => (float) $r['lng']];     // exact spot picked on the map (optional)
            }
            $o['deliveryFee'] = cents_to_num(to_cents($r['delivery_fee']));
            $o['courier']     = $r['courier_username'];          // username, or null when nobody has it yet
            $o['courierName'] = $r['courier_name'] ? $r['courier_name'] : '';
            $o['pickedUpAt']  = !empty($r['picked_up_at']) ? to_ms($r['picked_up_at']) : null;
            if ($viewer === 'admin') $o['autoHold'] = !empty($r['auto_hold']);
            // the customer may call the rider only while the order is on the road
            if ($r['courier_id'] && isset($courierPhone[$r['courier_id']]) && $courierPhone[$r['courier_id']] !== '' && ($viewer === 'admin' || ($viewer === 'customer' && $r['status'] === 'Out for delivery'))) {
                $o['courierPhone'] = $courierPhone[$r['courier_id']];
            }
            if (isset($proofs[$r['id']])) { $o['proof'] = ['at' => to_ms($proofs[$r['id']]), 'ref' => 'POD-' . $r['number']]; }
            $o['tracking'] = $r['status'] === 'Out for delivery';           // the live map only runs while the order is on the road
        }
        $out[] = $o;
    }
    return $out;
}

function load_order_by_id($id, $viewer) {
    $rows = db_all(ORDER_SELECT . ' WHERE o.id = ?', [$id]);
    $list = shape_orders($rows, $viewer);
    return $list ? $list[0] : null;
}
