<?php
// =====================================
// JUVIRU CAFÉ - ONE-TIME MENU UPGRADE
// A database that was made before the rename still has the product "la-verja-latte" and only 8 items.
// The first time the menu is read, this turns that product into "juviru-latte" (orders keep pointing at it)
// and adds the new starter items - so you do NOT have to re-import database.sql, and no order is lost.
// It runs only when "la-verja-latte" exists and "juviru-latte" does not, so after the first time it does nothing
// (and it never brings back an item the admin deleted on purpose).
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

function juviru_upgrade_menu() {
    try {
        if (!db_one('SELECT id FROM products WHERE id = ?', ['la-verja-latte'])) return;     // nothing old here (cheap check)
        if (db_one('SELECT id FROM products WHERE id = ?', ['juviru-latte'])) return;

        require_once __DIR__ . '/menu_defaults.php';
        $seed = seed_menu();
        $newIds = array_flip(seed_new_ids());

        db_tx(function () use ($seed, $newIds) {
            // 1. the old latte becomes the Juviru latte (keep a name the admin typed themselves)
            db_exec("UPDATE products SET id = 'juviru-latte' WHERE id = 'la-verja-latte'");
            db_exec("UPDATE products SET name = 'Juviru Latte' WHERE id = 'juviru-latte' AND name = 'La Verja Latte'");
            db_exec("UPDATE order_items SET product_id = 'juviru-latte' WHERE product_id = 'la-verja-latte'");
            db_exec("UPDATE order_items SET name = 'Juviru Latte' WHERE product_id = 'juviru-latte' AND name = 'La Verja Latte'");

            // 2. add the new starter items (skip a name that already exists on the menu)
            foreach ($seed as $p) {
                if (!isset($newIds[$p[0]])) continue;
                if (db_one('SELECT id FROM products WHERE id = ?', [$p[0]])) continue;
                if (db_one('SELECT id FROM products WHERE LOWER(name) = ?', [mb_strtolower($p[1])])) continue;
                db_exec(
                    'INSERT INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?)',
                    [$p[0], $p[1], cents_to_str($p[2] * 100), $p[3], $p[4], $p[6], $p[5], now_utc()]
                );
            }

            // 3. menu order: starter items in the starter order, anything the admin created after them
            $rank = [];
            foreach ($seed as $i => $p) $rank[$p[0]] = $i;
            $rows = db_all('SELECT id FROM products ORDER BY sort_order, created_at, id');
            foreach ($rows as $i => $r) {                       // remember the old position so ties keep their order (usort is not stable on PHP 7)
                $rows[$i]['rank'] = isset($rank[$r['id']]) ? $rank[$r['id']] : 1000;
                $rows[$i]['pos'] = $i;
            }
            usort($rows, function ($a, $b) {
                return $a['rank'] === $b['rank'] ? $a['pos'] - $b['pos'] : $a['rank'] - $b['rank'];
            });
            $n = 0;
            foreach ($rows as $r) db_exec('UPDATE products SET sort_order = ? WHERE id = ?', [$n++, $r['id']]);
        });
        rev_bump('products');
    } catch (Throwable $e) {
        error_log('[Juviru] menu upgrade skipped: ' . $e->getMessage());     // never break the menu because of this
    }
}
