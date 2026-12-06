<?php
// =====================================
// JUVIRU CAFÉ - DASHBOARD NUMBERS (admin only)
// Revenue counts COMPLETED orders only (the old dashboard counted unfinished and unpaid ones too).
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

function route_stats() {
    require_role('admin');
    $tz = new DateTimeZone(lv_config()['timezone']);

    $visible = cafe_visible_sql('o');       // numbers only count orders the café can see (unpaid Cashless ones are left out)
    $counts = array_fill_keys(ALL_STATUSES, 0);
    foreach (db_all("SELECT o.status, COUNT(*) AS n FROM orders o WHERE $visible GROUP BY o.status") as $r) $counts[$r['status']] = (int) $r['n'];

    $revenueCents = to_cents(db_val("SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.status IN ('Completed', 'Delivered') AND $visible"));
    $pendingValue = to_cents(db_val("SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.status NOT IN ('Completed', 'Delivered', 'Cancelled') AND $visible"));

    // last 7 days, grouped by the café's local date
    $days = [];
    for ($i = 6; $i >= 0; $i--) {
        $d = (new DateTime("today -$i days", $tz))->format('Y-m-d');
        $days[$d] = ['date' => $d, 'orders' => 0, 'revenue' => 0];
    }
    $since = (new DateTime('today -6 days', $tz))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    foreach (db_all("SELECT o.created_at, o.completed_at, o.status, o.total FROM orders o WHERE (o.created_at >= ? OR o.completed_at >= ?) AND $visible", [$since, $since]) as $r) {
        $placed = (new DateTime($r['created_at'], new DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d');
        if (isset($days[$placed])) $days[$placed]['orders']++;
        if (is_done($r['status']) && $r['completed_at']) {
            $done = (new DateTime($r['completed_at'], new DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d');
            if (isset($days[$done])) $days[$done]['revenue'] += to_cents($r['total']);
        }
    }
    foreach ($days as $k => $v) $days[$k]['revenue'] = cents_to_num($v['revenue']);

    $top = db_all(
        "SELECT oi.name, SUM(oi.quantity) AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE o.status IN ('Completed', 'Delivered') AND $visible GROUP BY oi.name ORDER BY qty DESC LIMIT 5"
    );

    json_out(['ok' => true, 'stats' => [
        'revenue'      => cents_to_num($revenueCents),       // completed orders only
        'pendingValue' => cents_to_num($pendingValue),       // orders still in progress
        'totalOrders'  => array_sum($counts),
        'counts'       => $counts,
        'couriers'     => (int) db_val("SELECT COUNT(*) FROM users WHERE role = 'courier' AND active = 1"),
        'products'     => (int) db_val('SELECT COUNT(*) FROM products WHERE archived = 0'),
        'last7days'    => array_values($days),
        'topProducts'  => array_map(function ($r) { return ['name' => $r['name'], 'quantity' => (int) $r['qty']]; }, $top),
    ]]);
}
