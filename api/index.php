<?php
// =====================================
// JUVIRU CAFÉ - API ENTRY POINT
// Every request from the website comes here:  api/index.php?r=<route>
// This file only (1) starts the session, (2) checks CSRF on POST, (3) finds the right function.
// =====================================
define('LV_API', true);

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/validate.php';
require __DIR__ . '/orders_lib.php';
require __DIR__ . '/pay_lib.php';
require __DIR__ . '/upgrade.php';
foreach (['auth', 'products', 'orders', 'pay', 'couriers', 'stats', 'extras', 'ops', 'cart'] as $file) require __DIR__ . '/routes/' . $file . '.php';

// "METHOD route" => function
$routes = [
    'GET session'            => 'route_session',
    'GET rev'                => 'route_rev',
    'POST auth/login'        => 'route_auth_login',
    'POST auth/register'     => 'route_auth_register',
    'POST auth/logout'       => 'route_auth_logout',
    'POST auth/password'     => 'route_auth_password',
    'POST auth/profile'      => 'route_auth_profile',
    'POST auth/photo'        => 'route_auth_photo',
    'GET auth/photo'         => 'route_auth_photo_view',

    'GET products'           => 'route_products_list',
    'POST products'          => 'route_products_create',
    'POST products/update'   => 'route_products_update',
    'POST products/available' => 'route_products_available',
    'POST products/archive'  => 'route_products_archive',
    'POST products/restore'  => 'route_products_restore',

    'GET orders'             => 'route_orders_list',
    'POST orders'            => 'route_orders_create',
    'POST orders/status'     => 'route_orders_status',
    'POST orders/pay'        => 'route_orders_pay',
    'POST pay/start'         => 'route_pay_start',
    'GET pay/status'         => 'route_pay_status',
    'GET pay/info'           => 'route_pay_info',
    'POST pay/demo-confirm'  => 'route_pay_demo_confirm',
    'POST orders/assign'     => 'route_orders_assign',
    'POST orders/pickup'     => 'route_orders_pickup',
    'POST orders/fail'       => 'route_orders_fail',
    'POST orders/refund'     => 'route_orders_refund',
    'POST orders/proof'      => 'route_orders_proof',
    'GET orders/proof'       => 'route_orders_proof_view',
    'GET orders/history'     => 'route_orders_history',
    'POST track/update'      => 'route_track_update',
    'GET track'              => 'route_track_get',

    'GET couriers'           => 'route_couriers_list',
    'GET couriers/eligible'  => 'route_couriers_eligible',
    'POST couriers'          => 'route_couriers_create',
    'POST couriers/password' => 'route_couriers_password',
    'POST couriers/delete'   => 'route_couriers_delete',

    'GET stats'              => 'route_stats',

    'GET notifications'      => 'route_notifications_list',
    'POST notifications/read' => 'route_notifications_read',
    'GET courier/profile'    => 'route_courier_profile',
    'POST courier/profile'   => 'route_courier_profile_save',
    'POST courier/photo'     => 'route_courier_photo',
    'GET courier/photo'      => 'route_courier_photo_view',
    'POST courier/timein'    => 'route_courier_timein',
    'POST courier/timeout'   => 'route_courier_timeout',
    'GET courier/history'    => 'route_courier_history',
    'GET staff'              => 'route_staff_list',
    'POST staff'             => 'route_staff_create',
    'POST staff/password'    => 'route_staff_password',
    'POST staff/delete'      => 'route_staff_delete',
    'GET cart'               => 'route_cart_get',
    'POST cart'              => 'route_cart_save',
    'POST cart/clear'        => 'route_cart_clear',
    'GET customers'          => 'route_customers_list',
    'GET customers/orders'   => 'route_customers_orders',
    'POST customers/active'  => 'route_customers_active',
    'POST products/stock'    => 'route_products_stock',
    'POST products/upload'   => 'route_products_upload',
    'GET products/stock-log' => 'route_products_stock_log',
    'POST reviews'           => 'route_reviews_create',
    'GET reviews'            => 'route_reviews_list',
    'GET reports'            => 'route_reports',
];

try {
    header_remove('X-Powered-By');
    start_session();

    $method = $_SERVER['REQUEST_METHOD'];
    $route = trim(isset($_GET['r']) ? (string) $_GET['r'] : '', '/');
    $key = $method . ' ' . $route;

    if (!isset($routes[$key])) {
        $known = false;
        foreach ($routes as $k => $fn) if (substr($k, strpos($k, ' ') + 1) === $route) $known = true;
        fail($known ? 'Method not allowed.' : 'Not found.', $known ? 405 : 404);
    }

    if ($method !== 'GET') require_csrf();

    call_user_func($routes[$key]);
    fail('No reply.', 500);

} catch (ApiException $e) {
    json_out(array_merge(['ok' => false, 'error' => $e->getMessage(), 'code' => $e->codeName], $e->extra), $e->status);

} catch (PDOException $e) {
    error_log('[Juviru] ' . $e->getMessage());
    $msg = $e->getMessage();
    if (preg_match('/Unknown database|no such table|doesn\'t exist|Base table or view not found/i', $msg)) {
        json_out(['ok' => false, 'code' => 'not_installed', 'error' => 'The database is not set up yet. Open setup.php first.'], 503);
    }
    if (preg_match('/Connection refused|actively refused|No connection|2002|Access denied|SQLSTATE\[HY000\] \[10\d\d\]/i', $msg)) {
        json_out(['ok' => false, 'code' => 'no_database', 'error' => 'Cannot connect to the database. Is MySQL running in XAMPP? Check api/config.php.'], 503);
    }
    json_out(['ok' => false, 'error' => lv_config()['debug'] ? $msg : 'Something went wrong on the server.'], 500);

} catch (Throwable $e) {
    error_log('[Juviru] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    json_out(['ok' => false, 'error' => lv_config()['debug'] ? $e->getMessage() : 'Something went wrong on the server.'], 500);
}
