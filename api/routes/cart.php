<?php
// =====================================
// JUVIRU CAFÉ - THE SHOPPING BAG (saved on the server, per account)
// A signed-in customer's bag is saved in the database table "carts" under THEIR account id. Another account on the same
// computer can never see it, and signing out leaves nothing on the screen. (A guest's bag stays only in that browser tab
// until they sign in; then it is merged into their own saved bag by the website.)
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

function cart_payload($userId) {
    ensure_extras();
    $rows = db_all('SELECT c.product_id, c.quantity FROM carts c JOIN products p ON p.id = c.product_id WHERE c.user_id = ? ORDER BY c.updated_at, c.product_id', [$userId]);
    $items = [];
    foreach ($rows as $r) $items[$r['product_id']] = (int) $r['quantity'];
    return $items;
}

function route_cart_get() {
    $user = require_role('customer');
    json_out(['ok' => true, 'items' => (object) cart_payload($user['id'])]);
}

// The page sends the WHOLE bag ({ "product-id": quantity, ... }); the server keeps only real products, 1 to 20 of each.
function route_cart_save() {
    $user = require_role('customer');
    ensure_extras();
    $in = read_json();
    $items = isset($in['items']) && is_array($in['items']) ? $in['items'] : [];
    if (count($items) > 30) fail('Too many different items in your bag.', 422);

    $clean = [];
    foreach ($items as $id => $qty) {
        $id = (string) $id;
        if ($id === '' || strlen($id) > 40 || !is_numeric($qty)) continue;
        $qty = (int) $qty;
        if ($qty >= 1) $clean[$id] = min(20, $qty);
    }
    if ($clean) {
        $found = [];
        foreach (db_all('SELECT id FROM products WHERE id IN (' . placeholders(count($clean)) . ')', array_keys($clean)) as $p) $found[$p['id']] = true;
        $clean = array_intersect_key($clean, $found);
    }
    $now = now_utc();
    db_tx(function () use ($user, $clean, $now) {
        db_exec('DELETE FROM carts WHERE user_id = ?', [$user['id']]);
        foreach ($clean as $id => $qty) db_exec('INSERT INTO carts (user_id, product_id, quantity, updated_at) VALUES (?, ?, ?, ?)', [$user['id'], $id, $qty, $now]);
    });
    json_out(['ok' => true, 'items' => (object) $clean]);
}

function route_cart_clear() {
    $user = require_role('customer');
    ensure_extras();
    db_exec('DELETE FROM carts WHERE user_id = ?', [$user['id']]);
    json_out(['ok' => true]);
}
