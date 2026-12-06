<?php
// =====================================
// JUVIRU CAFÉ - DAY-TO-DAY OPERATIONS
// Everything the Staff page and the Courier page need beyond the basic order routes:
//   - courier time-in / time-out (attendance) and the "who can get the next delivery" list
//   - assigning ONE courier to ONE order
//   - the proof-of-delivery photo (no photo = the order can never become Delivered)
//   - the live map: the courier's real GPS position, saved while the order is Out for delivery
//   - the courier's profile and photo, the courier's history
//   - the admin's Orders History
// The new tables are created by themselves (see ensure_extras() in extras.php): nothing has to be imported.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

// ---------- small helpers ----------

// The café's date today ("2026-11-25"), in the café's own time zone (not the server's UTC clock).
function lv_today() { return (new DateTime('now', new DateTimeZone(lv_config()['timezone'])))->format('Y-m-d'); }

// The start of the café's day, as a UTC text for the database ("deliveries today").
function day_start_utc() {
    return (new DateTime('today', new DateTimeZone(lv_config()['timezone'])))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
}

// A folder the web server never serves directly (see private/.htaccess). Photos are handed out only by the routes below, after a permission check.
function private_dir($sub) {
    $base = dirname(__DIR__, 2) . '/private';
    $dir = $base . '/' . $sub;
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) fail('The server cannot create the private/' . $sub . ' folder. Check that the juviru folder can be written to.', 500);
    $guard = $base . '/.htaccess';
    if (!file_exists($guard)) @file_put_contents($guard, "# photos are only given out by the PHP routes, after checking who is asking\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
    return $dir;
}

// Checks an uploaded picture (a real JPG / PNG / WebP, not too big). Returns [tmp path, getimagesize info].
function checked_upload($field, $maxBytes, $what) {
    if (empty($_FILES[$field]) || !is_array($_FILES[$field])) fail("Please choose $what.", 422);
    $f = $_FILES[$field];
    $mb = round($maxBytes / 1048576);
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) fail("That photo is too big. Please use one up to $mb MB.", 422);
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail('The upload did not work. Please try again.', 422);
    if ($f['size'] > $maxBytes) fail("That photo is too big. Please use one up to $mb MB.", 422);
    $info = @getimagesize($f['tmp_name']);              // reads the real file: a renamed .php file is not accepted
    $types = [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP];
    if (!$info || !in_array($info[2], $types, true)) fail('Please choose a JPG, PNG or WebP photo.', 422);
    if ($info[0] < 100 || $info[1] < 100) fail('That photo is too small to be useful. Please take it again.', 422);
    if ($info[0] > 9000 || $info[1] > 9000) fail('That photo is too large (more than 9000 pixels). Please use a smaller one.', 422);
    return [$f['tmp_name'], $info];
}

// Saves the picture as a fresh JPEG (this also throws away anything hidden inside the file and fixes phone-camera rotation).
// $maxSide: the longest side in pixels. $square: crop the middle into a square (profile photos).
function save_clean_jpeg($tmp, $info, $dest, $maxSide, $square = false) {
    if (!function_exists('imagecreatetruecolor')) {                      // no GD on this PHP: keep the (already checked) file as it is
        if (!@move_uploaded_file($tmp, $dest)) fail('The server could not save the photo.', 500);
        return;
    }
    $src = false;
    if ($info[2] === IMAGETYPE_JPEG) $src = @imagecreatefromjpeg($tmp);
    elseif ($info[2] === IMAGETYPE_PNG) $src = @imagecreatefrompng($tmp);
    elseif (function_exists('imagecreatefromwebp')) $src = @imagecreatefromwebp($tmp);
    if (!$src) fail('That photo could not be read. Please try another one.', 422);

    if ($info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data') && function_exists('imagerotate')) {
        $exif = @exif_read_data($tmp);
        $o = is_array($exif) && isset($exif['Orientation']) ? (int) $exif['Orientation'] : 1;
        $angle = [3 => 180, 6 => -90, 8 => 90];
        if (isset($angle[$o])) { $rot = @imagerotate($src, $angle[$o], 0); if ($rot) { imagedestroy($src); $src = $rot; } }
    }
    $w = imagesx($src); $h = imagesy($src);
    if ($square) {
        $side = min($w, $h);
        $sx = (int) (($w - $side) / 2); $sy = (int) (($h - $side) / 2);
        $dst = imagecreatetruecolor($maxSide, $maxSide);
        imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));
        imagecopyresampled($dst, $src, 0, 0, $sx, $sy, $maxSide, $maxSide, $side, $side);
    } else {
        $scale = min(1, $maxSide / max($w, $h));
        $nw = max(1, (int) round($w * $scale)); $nh = max(1, (int) round($h * $scale));
        $dst = imagecreatetruecolor($nw, $nh);
        imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
    }
    $ok = @imagejpeg($dst, $dest, 85);
    imagedestroy($src); imagedestroy($dst);
    if (!$ok) fail('The server could not save the photo. Check that the juviru folder can be written to.', 500);
}

function stream_private_image($path) {
    if (!is_file($path)) fail('Photo not found.', 404);
    header('Content-Type: image/jpeg');
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: private, max-age=120');
    header('X-Content-Type-Options: nosniff');
    readfile($path);
    exit;
}

// ---------- couriers: who is on duty (time-in) ----------

// All active couriers with today's attendance, sorted like a line (a tricycle queue):
//   - free couriers first, the one waiting the longest on top. A courier starts waiting at time-in, and goes to the
//     BACK of the line again after finishing a delivery (timing out and in again also means starting at the back);
//   - then the couriers who are out on a delivery, then the ones who are off duty.
// "eligible" = timed in and still on duty, switched on, and holding fewer deliveries than courier_max_active.
// "queue"    = place in the line (1 = next to get an order), or null when not waiting in it.
function courier_rows() {
    ensure_extras();
    $today = lv_today();
    $max = (int) lv_config()['courier_max_active'];
    $rows = db_all(
        "SELECT u.id, u.name, u.username, u.created_at, u.available,
                (SELECT MIN(a.time_in) FROM courier_attendance a WHERE a.courier_id = u.id AND a.day = ?) AS first_in,
                (SELECT COUNT(*) FROM courier_attendance a WHERE a.courier_id = u.id AND a.day = ? AND a.time_out IS NULL) AS open_n,
                (SELECT MAX(a.time_in) FROM courier_attendance a WHERE a.courier_id = u.id AND a.day = ? AND a.time_out IS NULL) AS open_in,
                (SELECT MAX(o.completed_at) FROM orders o WHERE o.courier_id = u.id AND o.status = 'Delivered' AND o.completed_at >= ?) AS last_done,
                (SELECT MAX(e.created_at) FROM order_events e WHERE e.actor_id = u.id AND e.actor_role = 'courier' AND e.note LIKE 'Failed delivery%' AND e.created_at >= ?) AS last_failed,
                (SELECT COUNT(*) FROM orders o WHERE o.courier_id = u.id AND o.status IN ('Processing', 'Out for delivery')) AS active_orders,
                (SELECT COUNT(*) FROM orders o WHERE o.courier_id = u.id AND o.status IN ('Completed', 'Delivered')) AS delivered,
                (SELECT COUNT(*) FROM orders o WHERE o.courier_id = u.id AND o.status = 'Delivered' AND o.completed_at >= ?) AS delivered_today,
                p.phone, p.photo, p.vehicle_type, p.vehicle_model, p.email
           FROM users u LEFT JOIN courier_profiles p ON p.user_id = u.id
          WHERE u.role = 'courier' AND u.active = 1",
        [$today, $today, $today, day_start_utc(), day_start_utc(), day_start_utc()]
    );
    $out = [];
    foreach ($rows as $r) {
        $timedIn = (int) $r['open_n'] > 0;
        $active = (int) $r['active_orders'];
        $complete = $r['phone'] !== null && trim((string) $r['phone']) !== '' && trim((string) $r['email']) !== ''
            && trim((string) $r['vehicle_type']) !== '';
        $out[] = [
            'id' => (int) $r['id'], 'name' => $r['name'], 'username' => $r['username'], 'createdAt' => to_ms($r['created_at']),
            'timedIn' => $timedIn, 'timeIn' => $r['first_in'] ? to_ms($r['first_in']) : null,
            'available' => (int) $r['available'] === 1,
            'activeOrders' => $active, 'delivered' => (int) $r['delivered'], 'deliveredToday' => (int) $r['delivered_today'],
            'eligible' => $timedIn && (int) $r['available'] === 1 && $active < $max,
            // waiting in line since: time-in, or the moment the last delivery ended, whichever is later (database times sort as text)
            'lineSince' => $timedIn ? max((string) $r['open_in'], (string) $r['last_done'], (string) $r['last_failed']) : '',
            'queue' => null,
            'phone' => (string) $r['phone'], 'vehicle' => (string) $r['vehicle_type'], 'vehicleModel' => (string) $r['vehicle_model'], 'hasPhoto' => trim((string) $r['photo']) !== '',
            'profileComplete' => $complete,
        ];
    }
    usort($out, function ($a, $b) {
        if ($a['timedIn'] !== $b['timedIn']) return $a['timedIn'] ? -1 : 1;                 // on duty first
        if (($a['activeOrders'] > 0) !== ($b['activeOrders'] > 0)) return $a['activeOrders'] > 0 ? 1 : -1;   // free before busy
        return [$a['lineSince'], $a['id']] <=> [$b['lineSince'], $b['id']];                  // waiting the longest first
    });
    $place = 0;
    foreach ($out as &$c) if ($c['eligible'] && $c['activeOrders'] === 0) $c['queue'] = ++$place;
    unset($c);
    return $out;
}

// An "Order for later" is given out only shortly before its time, so it does not keep a courier out of the line for hours.
function delivery_is_due($order) {
    $cfg = lv_config();
    $when = (string) $order['when_text'];
    if (strpos($when, $cfg['later_option']) !== 0 || !preg_match('/(\d{1,2}:\d{2}\s*[AP]M)\s*$/i', $when, $m)) return true;
    $tz = new DateTimeZone($cfg['timezone']);
    $day = (new DateTime($order['created_at'], new DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d');
    $slot = DateTime::createFromFormat('Y-m-d g:i A', $day . ' ' . strtoupper($m[1]), $tz);
    return !$slot || time() >= $slot->getTimestamp() - 60 * (int) $cfg['later_assign_minutes'];
}

// Gives every waiting delivery (confirmed, no courier) to the next FREE courier in line, oldest order first.
// Called whenever something may have changed that; it does nothing when there is nothing to give out.
function auto_assign_deliveries() {
    if (empty(lv_config()['auto_assign'])) return;
    try {
        ensure_extras();
        $waitingSql = "SELECT id, when_text, created_at FROM orders WHERE type = 'Delivery' AND status = 'Processing' AND courier_id IS NULL AND auto_hold = 0 ORDER BY status_at, id";
        if (!array_filter(db_all($waitingSql), 'delivery_is_due')) return;
        $ids = array_map(function ($r) { return (int) $r['id']; }, db_all("SELECT id FROM users WHERE role = 'courier' AND active = 1"));
        if (!$ids) return;

        $given = db_tx(function () use ($ids, $waitingSql) {
            db_all('SELECT id FROM users WHERE id IN (' . placeholders(count($ids)) . ')' . for_update(), $ids);   // one assigner at a time
            $line = array_values(array_filter(courier_rows(), function ($c) { return $c['queue'] !== null; }));
            $given = 0;
            foreach (array_filter(db_all($waitingSql . for_update()), 'delivery_is_due') as $order) {
                if (!$line) break;
                $next = $line[0];
                $took = db_exec("UPDATE orders SET courier_id = ?, picked_up_at = NULL WHERE id = ? AND status = 'Processing' AND courier_id IS NULL AND auto_hold = 0", [$next['id'], $order['id']]);
                if ($took !== 1) continue;
                array_shift($line);
                add_event($order['id'], 'Processing', 'Processing', null, 'Assigned to ' . $next['name']);
                $given++;
            }
            return $given;
        });
        if ($given) rev_bump('orders');
    } catch (Throwable $e) {
        error_log('[Juviru] auto assign skipped: ' . $e->getMessage());     // never breaks the page that triggered it
    }
}

function route_couriers_list() {
    require_role(OPS_ROLES);
    json_out(['ok' => true, 'couriers' => courier_rows(), 'max' => (int) lv_config()['courier_max_active']]);
}

// The list the Staff page shows when assigning: ONLY couriers who can take another delivery right now, earliest time-in first.
function route_couriers_eligible() {
    require_role(OPS_ROLES);
    $list = array_values(array_filter(courier_rows(), function ($c) { return $c['eligible']; }));
    json_out(['ok' => true, 'couriers' => $list]);
}

function courier_duty_state($userId) {
    ensure_extras();
    $today = lv_today();
    $first = db_val('SELECT MIN(time_in) FROM courier_attendance WHERE courier_id = ? AND day = ?', [$userId, $today]);
    $open = db_one('SELECT time_in FROM courier_attendance WHERE courier_id = ? AND day = ? AND time_out IS NULL ORDER BY id DESC LIMIT 1', [$userId, $today]);
    $place = null;
    if ($open) foreach (courier_rows() as $c) if ($c['id'] === (int) $userId) $place = $c['queue'];
    return ['timedIn' => (bool) $open, 'timeIn' => $first ? to_ms($first) : null, 'sessionIn' => $open ? to_ms($open['time_in']) : null, 'queue' => $place];
}

function route_courier_timein() {
    $me = require_role('courier');
    ensure_extras();
    $today = lv_today();
    db_tx(function () use ($me, $today) {
        db_exec('UPDATE courier_attendance SET time_out = time_in WHERE courier_id = ? AND day <> ? AND time_out IS NULL', [$me['id'], $today]);   // a session left open yesterday
        if (db_one('SELECT id FROM courier_attendance WHERE courier_id = ? AND day = ? AND time_out IS NULL', [$me['id'], $today])) return;          // already on duty
        db_exec('INSERT INTO courier_attendance (courier_id, day, time_in) VALUES (?, ?, ?)', [$me['id'], $today, now_utc()]);
        db_exec('UPDATE users SET available = 1 WHERE id = ?', [$me['id']]);
    });
    rev_bump('couriers');
    auto_assign_deliveries();                     // an order may have been waiting for a courier
    json_out(['ok' => true] + courier_duty_state($me['id']));
}

function route_courier_timeout() {
    $me = require_role('courier');
    ensure_extras();
    db_tx(function () use ($me) {
        $busy = (int) db_val("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status IN ('Processing', 'Out for delivery')", [$me['id']]);
        if ($busy > 0) fail("You still have $busy " . ($busy === 1 ? 'delivery' : 'deliveries') . ' on your list. Finish them before you time out.', 409, 'busy');
        db_exec('UPDATE courier_attendance SET time_out = ? WHERE courier_id = ? AND time_out IS NULL', [now_utc(), $me['id']]);
        db_exec('UPDATE users SET available = 0 WHERE id = ?', [$me['id']]);
    });
    rev_bump('couriers');
    json_out(['ok' => true] + courier_duty_state($me['id']));
}

// ---------- assigning a courier to an order ----------

// Staff picks ONE courier for ONE confirmed delivery. The courier must be on the eligible list at this very moment. To change the
// courier of an order, "replacing" must name the courier it has now (so two people can never overwrite each other without seeing it).
// Empty "courier" = take the courier off; that order then waits for the staff and is not given out by itself.
function route_orders_assign() {
    $user = require_role(OPS_ROLES);
    ensure_extras();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $username = strtolower(trim((string) (isset($in['courier']) ? $in['courier'] : '')));
    $replacing = strtolower(trim((string) (isset($in['replacing']) ? $in['replacing'] : '')));

    $orderId = db_tx(function () use ($user, $number, $username, $replacing) {
        $row = find_order_for_update($number);
        if ($row['type'] !== 'Delivery') fail('Only delivery orders have a courier.', 409);
        if (is_final($row['status'])) fail('This order is already ' . strtolower($row['status']) . '.', 409);
        if ($row['status'] === 'Pending') fail('Confirm the order first, then assign a courier.', 409, 'not_confirmed');
        if ($row['status'] === 'Out for delivery') fail('This order is already on the road with its courier.', 409, 'on_the_road');

        $current = $row['courier_id'] ? db_one('SELECT id, name, username FROM users WHERE id = ?', [$row['courier_id']]) : null;

        if ($username === '') {                                                    // take the courier off
            db_exec("UPDATE orders SET auto_hold = 1 WHERE id = ? AND status = 'Processing'", [$row['id']]);
            if (!$current) return $row['id'];
            db_exec("UPDATE orders SET courier_id = NULL, picked_up_at = NULL WHERE id = ? AND status = 'Processing'", [$row['id']]);
            add_event($row['id'], $row['status'], $row['status'], $user, 'Courier removed: ' . $current['name']);
            notify('courier', (int) $current['id'], $row['number'], 'Order #' . $row['number'] . ' was taken off your list.');
            return $row['id'];
        }

        if ($current && $current['username'] === $username) return $row['id'];
        if ($current && $current['username'] !== $replacing) fail('This order is already assigned to ' . $current['name'] . '. Please refresh and try again.', 409, 'already_assigned');

        $pick = null;
        foreach (courier_rows() as $c) if ($c['eligible'] && $c['username'] === $username) $pick = $c;
        if (!$pick) fail('That courier cannot take another delivery right now (not timed in, switched off, or at the delivery limit). Please pick someone from the list.', 409, 'not_eligible');

        // one atomic step: only works while the order is STILL Processing and STILL has the same courier (or none)
        $same = $current ? 'courier_id = ' . (int) $current['id'] : 'courier_id IS NULL';
        $took = db_exec("UPDATE orders SET courier_id = ?, picked_up_at = NULL, auto_hold = 0 WHERE id = ? AND type = 'Delivery' AND status = 'Processing' AND $same", [$pick['id'], $row['id']]);
        if ($took !== 1) fail('Someone just changed this order. Please refresh and try again.', 409, 'conflict');
        if ($current) notify('courier', (int) $current['id'], $row['number'], 'Order #' . $row['number'] . ' was taken off your list.');
        add_event($row['id'], $row['status'], $row['status'], $user, 'Assigned to ' . $pick['name']);
        return $row['id'];
    });

    rev_bump('orders');
    auto_assign_deliveries();                     // a courier who was just freed may take another waiting order
    json_out(['ok' => true, 'order' => load_order_by_id($orderId, 'admin')]);
}

// The courier got the order from the counter. Only after this can the delivery be started.
function route_orders_pickup() {
    $me = require_role('courier');
    ensure_extras();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';

    $orderId = db_tx(function () use ($me, $number) {
        $row = find_order_for_update($number);
        if ($row['type'] !== 'Delivery' || (int) $row['courier_id'] !== (int) $me['id']) fail('That order is not on your list.', 403);
        if ($row['status'] !== 'Processing' || !empty($row['picked_up_at'])) fail('This order was already picked up.', 409, 'bad_status');
        db_exec('UPDATE orders SET picked_up_at = ? WHERE id = ? AND picked_up_at IS NULL', [now_utc(), $row['id']]);
        add_event($row['id'], 'Processing', 'Processing', $me, 'Picked up by courier');
        return $row['id'];
    });

    rev_bump('orders');
    json_out(['ok' => true, 'order' => load_order_by_id($orderId, 'courier')]);
}

// The courier could not hand the order over (nobody home, wrong address...). It goes back to Processing with no courier, so the
// staff can assign someone again or cancel it. Why / who / when is saved in the order history.
function route_orders_fail() {
    $user = require_role('courier');
    ensure_extras();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $reason = clean_text(isset($in['reason']) ? $in['reason'] : '', 160);
    if (mb_strlen($reason) < 3) fail('Please choose or write why the delivery failed.', 422, 'reason_required');

    db_tx(function () use ($user, $number, $reason) {
        $row = find_order_for_update($number);
        $back = db_exec(
            "UPDATE orders SET status = 'Processing', status_at = ?, courier_id = NULL, picked_up_at = NULL, auto_hold = 1
              WHERE id = ? AND type = 'Delivery' AND status = 'Out for delivery' AND courier_id = ?",
            [now_utc(), $row['id'], $user['id']]
        );
        if ($back !== 1) fail('Only your own order that is out for delivery can be reported as failed.', 409);
        stop_tracking($row['id']);
        remove_proof($row['id']);                                            // the next attempt needs its own photo
        add_event($row['id'], 'Out for delivery', 'Processing', $user, 'Failed delivery: ' . $reason);
    });

    rev_bump('orders');
    json_out(['ok' => true]);
}

// ---------- proof of delivery ----------

function delivery_proof_exists($orderId) {
    ensure_extras();
    $p = db_one('SELECT file FROM delivery_proofs WHERE order_id = ?', [$orderId]);
    return $p && is_file(private_dir('proofs') . '/' . $p['file']);
}

function remove_proof($orderId) {
    $p = db_one('SELECT file FROM delivery_proofs WHERE order_id = ?', [$orderId]);
    if (!$p) return;
    db_exec('DELETE FROM delivery_proofs WHERE order_id = ?', [$orderId]);
    @unlink(private_dir('proofs') . '/' . $p['file']);
}

// The courier saves the photo of the handover. Only the assigned courier, only while the order is Out for delivery.
function route_orders_proof() {
    $me = require_role('courier');
    ensure_extras();
    $number = isset($_POST['number']) ? (string) $_POST['number'] : '';
    [$tmp, $info] = checked_upload('photo', 10 * 1024 * 1024, 'a photo of the delivery');

    db_tx(function () use ($me, $number, $tmp, $info) {
        $row = find_order_for_update($number);
        if ($row['type'] !== 'Delivery' || (int) $row['courier_id'] !== (int) $me['id']) fail('That order is not on your list.', 403);
        if ($row['status'] !== 'Out for delivery') fail('You can upload the proof photo while the order is Out for delivery.', 409, 'bad_status');

        $dir = private_dir('proofs');
        $name = 'pod-' . (int) $row['id'] . '-' . bin2hex(random_bytes(6)) . '.jpg';
        save_clean_jpeg($tmp, $info, $dir . '/' . $name, 1600);
        $old = db_one('SELECT file FROM delivery_proofs WHERE order_id = ?', [$row['id']]);
        if ($old) { db_exec('DELETE FROM delivery_proofs WHERE order_id = ?', [$row['id']]); @unlink($dir . '/' . $old['file']); }
        db_exec('INSERT INTO delivery_proofs (order_id, courier_id, file, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [$row['id'], $me['id'], $name, 'image/jpeg', (int) @filesize($dir . '/' . $name), now_utc()]);
        add_event($row['id'], $row['status'], $row['status'], $me, 'Proof photo uploaded');
    });

    rev_bump('orders');
    $row = db_one('SELECT id FROM orders WHERE number = ?', [$number]);
    json_out(['ok' => true, 'order' => load_order_by_id($row['id'], 'courier')], 201);
}

// Who may look at an order's photo / map: its customer, the café's staff and admin, and the courier it is assigned to.
function order_for_viewer($number, $user) {
    $row = db_one(ORDER_SELECT . ' WHERE o.number = ?', [$number]);
    if (!$row) fail('Order not found.', 404);
    $ok = in_array($user['role'], OPS_ROLES, true)
        || ($user['role'] === 'customer' && (int) $row['customer_id'] === (int) $user['id'])
        || ($user['role'] === 'courier' && (int) $row['courier_id'] === (int) $user['id']);
    if (!$ok) fail('That order is not yours.', 403);
    return $row;
}

function route_orders_proof_view() {
    $user = require_login();
    ensure_extras();
    $row = order_for_viewer(isset($_GET['number']) ? (string) $_GET['number'] : '', $user);
    $p = db_one('SELECT file FROM delivery_proofs WHERE order_id = ?', [$row['id']]);
    if (!$p) fail('There is no proof photo for this order yet.', 404);
    stream_private_image(private_dir('proofs') . '/' . $p['file']);
}

// ---------- the live map: the courier's real GPS position ----------

function stop_tracking($orderId) {
    try { db_exec('DELETE FROM courier_locations WHERE order_id = ?', [$orderId]); } catch (Throwable $e) { /* table not there yet: nothing to stop */ }
}

// The courier's phone sends its position every few seconds while the order is Out for delivery. Anything else is refused,
// so tracking stops by itself the moment the order is delivered, failed or cancelled.
function route_track_update() {
    $me = require_role('courier');
    ensure_extras();
    $in = read_json();
    $number = isset($in['number']) ? (string) $in['number'] : '';
    $lat = isset($in['lat']) ? $in['lat'] : null;
    $lng = isset($in['lng']) ? $in['lng'] : null;
    if (!is_numeric($lat) || !is_numeric($lng) || is_bool($lat) || is_bool($lng)
        || (float) $lat < -90 || (float) $lat > 90 || (float) $lng < -180 || (float) $lng > 180
        || ((float) $lat === 0.0 && (float) $lng === 0.0)) {
        fail('That location does not look right.', 422, 'bad_location');
    }
    $acc = isset($in['accuracy']) && is_numeric($in['accuracy']) ? max(0, min(100000, (int) round($in['accuracy']))) : null;

    $row = db_one('SELECT id, courier_id, type, status FROM orders WHERE number = ?', [$number]);
    if (!$row || (int) $row['courier_id'] !== (int) $me['id']) fail('That order is not on your list.', 403);
    if ($row['type'] !== 'Delivery' || $row['status'] !== 'Out for delivery') {
        stop_tracking($row['id']);
        fail('Tracking is only on while the order is Out for delivery.', 409, 'not_tracking');
    }

    $latS = number_format((float) $lat, 6, '.', ''); $lngS = number_format((float) $lng, 6, '.', '');
    $n = db_exec('UPDATE courier_locations SET courier_id = ?, lat = ?, lng = ?, accuracy = ?, updated_at = ? WHERE order_id = ?', [$me['id'], $latS, $lngS, $acc, now_utc(), $row['id']]);
    if ($n < 1) {
        try { db_exec('INSERT INTO courier_locations (order_id, courier_id, lat, lng, accuracy, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [$row['id'], $me['id'], $latS, $lngS, $acc, now_utc()]); }
        catch (PDOException $e) { db_exec('UPDATE courier_locations SET lat = ?, lng = ?, accuracy = ?, updated_at = ? WHERE order_id = ?', [$latS, $lngS, $acc, now_utc(), $row['id']]); }
    }
    json_out(['ok' => true]);
}

// What the map needs: the café, the customer's spot, and the courier's latest real position (only while the order is on the road).
function route_track_get() {
    $user = require_login();
    ensure_extras();
    $row = order_for_viewer(isset($_GET['number']) ? (string) $_GET['number'] : '', $user);
    if ($row['type'] !== 'Delivery') fail('Only delivery orders have a live map.', 409);

    $store = lv_config()['store_location'];
    $active = $row['status'] === 'Out for delivery';
    $dest = null;
    if (isset($row['lat']) && isset($row['lng']) && $row['lat'] !== null && $row['lng'] !== null) {
        $dest = ['lat' => (float) $row['lat'], 'lng' => (float) $row['lng'], 'exact' => true];
    }
    $courier = null;
    if ($active) {
        $loc = db_one('SELECT lat, lng, accuracy, updated_at FROM courier_locations WHERE order_id = ?', [$row['id']]);
        $courier = [
            'name' => $row['courier_name'] ? $row['courier_name'] : '',
            'lat' => $loc ? (float) $loc['lat'] : null, 'lng' => $loc ? (float) $loc['lng'] : null,
            'accuracy' => $loc && $loc['accuracy'] !== null ? (int) $loc['accuracy'] : null,
            'updatedAt' => $loc ? to_ms($loc['updated_at']) : null,
        ];
    }
    json_out(['ok' => true, 'number' => $row['number'], 'status' => $row['status'], 'active' => $active,
        'store' => ['name' => $store['name'], 'lat' => (float) $store['lat'], 'lng' => (float) $store['lng']],
        'destination' => $dest, 'address' => $row['address'], 'courier' => $courier, 'serverTime' => time() * 1000]);
}

// ---------- the courier's profile ----------

const VEHICLE_TYPES = ['Motorcycle', 'Bicycle', 'E-bike', 'Scooter', 'Car', 'On foot'];

function profile_payload($userRow) {
    ensure_extras();
    $p = db_one('SELECT * FROM courier_profiles WHERE user_id = ?', [$userRow['id']]);
    $f = function ($k) use ($p) { return $p ? (string) $p[$k] : ''; };
    $out = [
        'id' => (int) $userRow['id'], 'fullName' => $userRow['name'], 'username' => $userRow['username'], 'since' => to_ms($userRow['created_at']),
        'phone' => $f('phone'), 'email' => $f('email'),
        'emergencyName' => $f('emergency_name'), 'emergencyRelation' => $f('emergency_relation'), 'emergencyPhone' => $f('emergency_phone'),
        'employeeId' => $f('employee_id'), 'vehicleType' => $f('vehicle_type'), 'vehicleModel' => $f('vehicle_model'), 'plateNo' => $f('plate_no'), 'licenseNo' => $f('license_no'),
        'hasPhoto' => $f('photo') !== '', 'updatedAt' => $p && $p['updated_at'] ? to_ms($p['updated_at']) : null,
    ];
    $missing = [];
    foreach (['phone' => 'contact number', 'email' => 'email address', 'vehicleType' => 'vehicle'] as $k => $label) if ($out[$k] === '') $missing[] = $label;
    if (!$out['hasPhoto']) $missing[] = 'profile photo';
    $out['missing'] = $missing;
    $out['complete'] = !$missing;
    return $out;
}

// Courier: my own profile + my numbers. Staff/admin: any courier's profile (?id=). No "failed attempts" total is ever sent.
function route_courier_profile() {
    $user = require_login();
    ensure_extras();
    if ($user['role'] === 'courier') $c = $user;
    elseif (in_array($user['role'], OPS_ROLES, true)) {
        $c = db_one("SELECT * FROM users WHERE id = ? AND role = 'courier'", [(int) (isset($_GET['id']) ? $_GET['id'] : 0)]);
        if (!$c) fail('Courier not found.', 404);
    } else fail('You do not have access to this.', 403, 'forbidden');

    $delivered = (int) db_val("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status IN ('Completed', 'Delivered')", [$c['id']]);
    $today = (int) db_val("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status = 'Delivered' AND completed_at >= ?", [$c['id'], day_start_utc()]);
    $active = (int) db_val("SELECT COUNT(*) FROM orders WHERE courier_id = ? AND status IN ('Processing', 'Out for delivery')", [$c['id']]);
    json_out(['ok' => true, 'profile' => profile_payload($c), 'duty' => courier_duty_state($c['id']),
        'stats' => ['delivered' => $delivered, 'deliveredToday' => $today, 'active' => $active], 'vehicles' => VEHICLE_TYPES]);
}

function v_plain($value, $max, $label, $required = false, $pattern = null) {
    $s = preg_replace('/\s+/', ' ', clean_text($value, $max));
    if ($s === '') { if ($required) fail("Please fill in your $label.", 422); return ''; }
    if ($pattern && !preg_match($pattern, $s)) fail("Please check your $label.", 422);
    return $s;
}

function route_courier_profile_save() {
    $me = require_role('courier');
    ensure_extras();
    $in = read_json();
    $g = function ($k) use ($in) { return isset($in[$k]) ? $in[$k] : ''; };

    $name = v_name($g('fullName'), 'full name');
    $phone = v_phone($g('phone'), true);
    $email = v_email($g('email'));
    $vehicle = (string) $g('vehicleType');
    if (!in_array($vehicle, VEHICLE_TYPES, true)) fail('Please choose your vehicle.', 422);
    $model = v_plain($g('vehicleModel'), 40, 'vehicle make and model');
    $plate = strtoupper(v_plain($g('plateNo'), 12, 'plate number', false, '/^[A-Za-z0-9 -]{3,12}$/'));
    if ($plate === '' && in_array($vehicle, ['Motorcycle', 'Scooter', 'Car'], true)) fail('Please enter your vehicle plate number.', 422);
    $licence = strtoupper(v_plain($g('licenseNo'), 30, 'driver license number', false, '/^[A-Za-z0-9 -]{5,30}$/'));
    $emp = strtoupper(v_plain($g('employeeId'), 30, 'employee ID', false, '/^[A-Za-z0-9 -]{2,30}$/'));

    db_tx(function () use ($me, $name, $phone, $email, $vehicle, $model, $plate, $licence, $emp) {
        db_exec('UPDATE users SET name = ? WHERE id = ?', [$name, $me['id']]);
        $vals = [$phone, $email, $emp, $vehicle, $model, $plate, $licence, now_utc()];
        if (db_one('SELECT user_id FROM courier_profiles WHERE user_id = ?', [$me['id']])) {
            db_exec('UPDATE courier_profiles SET phone = ?, email = ?,
                     employee_id = ?, vehicle_type = ?, vehicle_model = ?, plate_no = ?, license_no = ?, updated_at = ? WHERE user_id = ?', array_merge($vals, [$me['id']]));
        } else {
            db_exec('INSERT INTO courier_profiles (phone, email,
                     employee_id, vehicle_type, vehicle_model, plate_no, license_no, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', array_merge($vals, [$me['id']]));
        }
    });
    rev_bump('couriers');
    $fresh = db_one('SELECT * FROM users WHERE id = ?', [$me['id']]);
    json_out(['ok' => true, 'profile' => profile_payload($fresh)]);
}

// The courier's profile photo: a square 400 px JPEG, kept in the private folder.
function route_courier_photo() {
    $me = require_role('courier');
    ensure_extras();
    [$tmp, $info] = checked_upload('photo', 5 * 1024 * 1024, 'a profile photo');
    $dir = private_dir('avatars');
    $name = 'c' . (int) $me['id'] . '-' . bin2hex(random_bytes(5)) . '.jpg';
    save_clean_jpeg($tmp, $info, $dir . '/' . $name, 400, true);
    $old = db_one('SELECT photo FROM courier_profiles WHERE user_id = ?', [$me['id']]);
    if ($old) {
        if ($old['photo'] !== '') @unlink($dir . '/' . $old['photo']);
        db_exec('UPDATE courier_profiles SET photo = ?, updated_at = ? WHERE user_id = ?', [$name, now_utc(), $me['id']]);
    } else {
        db_exec('INSERT INTO courier_profiles (user_id, photo, updated_at) VALUES (?, ?, ?)', [$me['id'], $name, now_utc()]);
    }
    rev_bump('couriers');
    json_out(['ok' => true, 'hasPhoto' => true], 201);
}

// A customer's profile picture: a square 400 px JPEG in the private folder.
// (Couriers keep theirs with their work profile: route_courier_photo. The café accounts have no picture.)
function route_auth_photo() {
    $me = require_role('customer');
    ensure_extras();
    [$tmp, $info] = checked_upload('photo', 5 * 1024 * 1024, 'a profile photo');
    $dir = private_dir('avatars');
    $name = 'u' . (int) $me['id'] . '-' . bin2hex(random_bytes(5)) . '.jpg';
    save_clean_jpeg($tmp, $info, $dir . '/' . $name, 400, true);
    $old = (string) db_val('SELECT photo FROM users WHERE id = ?', [$me['id']]);
    db_exec('UPDATE users SET photo = ? WHERE id = ?', [$name, $me['id']]);
    if ($old !== '') @unlink($dir . '/' . basename($old));
    json_out(['ok' => true, 'photo' => $name], 201);
}

// Only your own picture.
function route_auth_photo_view() {
    $me = require_login();
    ensure_extras();
    $photo = (string) db_val('SELECT photo FROM users WHERE id = ?', [$me['id']]);
    if ($photo === '') fail('No photo.', 404);
    stream_private_image(private_dir('avatars') . '/' . basename($photo));
}

// Who may see a courier's photo: the courier, the café's staff/admin, and a customer whose order that courier is delivering.
function route_courier_photo_view() {
    $user = require_login();
    ensure_extras();
    $id = (int) (isset($_GET['id']) ? $_GET['id'] : 0);
    $ok = in_array($user['role'], OPS_ROLES, true) || ($user['role'] === 'courier' && (int) $user['id'] === $id);
    if (!$ok && $user['role'] === 'customer') {
        $ok = (bool) db_one("SELECT id FROM orders WHERE customer_id = ? AND courier_id = ? AND status IN ('Processing', 'Out for delivery')", [$user['id'], $id]);
    }
    if (!$ok) fail('You do not have access to this.', 403, 'forbidden');
    $p = db_one('SELECT photo FROM courier_profiles WHERE user_id = ?', [$id]);
    if (!$p || $p['photo'] === '') fail('No photo.', 404);
    stream_private_image(private_dir('avatars') . '/' . $p['photo']);
}

// The courier's finished deliveries (search + paging), plus single failed attempts (a list of events, never a total).
function route_courier_history() {
    $me = require_role('courier');
    ensure_extras();
    $q = trim((string) (isset($_GET['q']) ? $_GET['q'] : ''));
    $offset = max(0, (int) (isset($_GET['offset']) ? $_GET['offset'] : 0));
    $where = "o.courier_id = ? AND o.status IN ('Completed', 'Delivered')";
    $params = [$me['id']];
    if ($q !== '') {
        $like = '%' . str_replace(['%', '_'], ['', ''], $q) . '%';
        $where .= ' AND (o.number LIKE ? OR o.customer_name LIKE ? OR o.address LIKE ?)';
        array_push($params, $like, $like, $like);
    }
    // "from" / "to" are café dates; "to" includes the whole day
    $tz = new DateTimeZone(lv_config()['timezone']);
    foreach (['from' => '>=', 'to' => '<'] as $k => $op) {
        $d = isset($_GET[$k]) ? (string) $_GET[$k] : '';
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)) continue;
        $day = new DateTime($d . ' 00:00:00', $tz);
        if ($k === 'to') $day->modify('+1 day');
        $where .= " AND o.completed_at $op ?";
        $params[] = $day->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
    $total = (int) db_val("SELECT COUNT(*) FROM orders o WHERE $where", $params);
    $rows = db_all(ORDER_SELECT . " WHERE $where ORDER BY o.completed_at DESC LIMIT 20 OFFSET $offset", $params);
    $all = db_all("SELECT completed_at FROM orders WHERE courier_id = ? AND status IN ('Completed', 'Delivered')", [$me['id']]);
    json_out(['ok' => true, 'total' => $total, 'orders' => shape_orders($rows, 'courier'), 'days' => days_of(array_column($all, 'completed_at'))]);
}

// How many entries each café day has, for the "When" dropdown: [{date, count}], newest first.
function days_of(array $utcTimes) {
    $tz = new DateTimeZone(lv_config()['timezone']);
    $utc = new DateTimeZone('UTC');
    $count = [];
    foreach ($utcTimes as $t) {
        if (!$t) continue;
        $day = (new DateTime($t, $utc))->setTimezone($tz)->format('Y-m-d');
        $count[$day] = (isset($count[$day]) ? $count[$day] : 0) + 1;
    }
    krsort($count);
    $list = [];
    foreach (array_slice($count, 0, 60, true) as $day => $n) $list[] = ['date' => (string) $day, 'count' => $n];
    return $list;
}

// ---------- the admin's Orders History ----------

// Every order ever placed (the admin cannot lose a record), with search, filters, dates and sorting.
function route_orders_history() {
    require_role('admin');
    ensure_extras();
    ensure_paid_column();
    ensure_refund_column();
    $tz = new DateTimeZone(lv_config()['timezone']);
    $utc = new DateTimeZone('UTC');
    $where = [cafe_visible_sql('o')];
    $params = [];

    $q = trim((string) (isset($_GET['q']) ? $_GET['q'] : ''));
    if ($q !== '') {
        $like = '%' . str_replace(['%', '_'], ['', ''], $q) . '%';
        $where[] = '(o.number LIKE ? OR o.customer_name LIKE ? OR o.customer_email LIKE ? OR o.address LIKE ? OR c.name LIKE ?)';
        array_push($params, $like, $like, $like, $like, $like);
    }
    $status = isset($_GET['status']) ? (string) $_GET['status'] : '';
    if (in_array($status, ALL_STATUSES, true)) { $where[] = 'o.status = ?'; $params[] = $status; }
    $type = isset($_GET['type']) ? (string) $_GET['type'] : '';
    if (in_array($type, ORDER_TYPES, true)) { $where[] = 'o.type = ?'; $params[] = $type; }
    $pay = isset($_GET['payment']) ? (string) $_GET['payment'] : '';
    $paid = "((o.payment_method = 'cashless' AND o.paid_at IS NOT NULL AND o.refunded_at IS NULL) OR (o.payment_method <> 'cashless' AND o.status IN ('Completed', 'Delivered')))";
    if ($pay === 'paid') $where[] = $paid;
    elseif ($pay === 'refunded') $where[] = 'o.refunded_at IS NOT NULL';
    elseif ($pay === 'unpaid') $where[] = "(NOT $paid AND o.refunded_at IS NULL)";
    foreach (['from' => ['>=', '00:00:00'], 'to' => ['<', '00:00:00']] as $k => $spec) {
        $d = isset($_GET[$k]) ? (string) $_GET[$k] : '';
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d)) continue;
        $day = new DateTime($d . ' 00:00:00', $tz);
        if ($k === 'to') $day->modify('+1 day');                      // "to" includes the whole last day
        $where[] = 'o.created_at ' . $spec[0] . ' ?';
        $params[] = $day->setTimezone($utc)->format('Y-m-d H:i:s');
    }
    $sorts = ['new' => 'o.created_at DESC, o.id DESC', 'old' => 'o.created_at ASC, o.id ASC', 'high' => 'o.total DESC, o.id DESC', 'low' => 'o.total ASC, o.id DESC'];
    $sort = $sorts[isset($_GET['sort']) && isset($sorts[$_GET['sort']]) ? $_GET['sort'] : 'new'];
    $limit = max(1, min(100, (int) (isset($_GET['limit']) ? $_GET['limit'] : 25)));
    $offset = max(0, (int) (isset($_GET['offset']) ? $_GET['offset'] : 0));
    $w = implode(' AND ', $where);

    $total = (int) db_val("SELECT COUNT(*) FROM orders o LEFT JOIN users c ON c.id = o.courier_id WHERE $w", $params);
    $rows = db_all(ORDER_SELECT . " WHERE $w ORDER BY $sort LIMIT $limit OFFSET $offset", $params);
    $all = db_all('SELECT o.created_at FROM orders o WHERE ' . cafe_visible_sql('o'));
    json_out(['ok' => true, 'total' => $total, 'orders' => shape_orders($rows, 'admin'), 'days' => days_of(array_column($all, 'created_at'))]);
}
