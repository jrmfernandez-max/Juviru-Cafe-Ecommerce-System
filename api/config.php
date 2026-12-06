<?php
// =====================================
// JUVIRU CAFÉ - SETTINGS
// Change the values here, not in the code.
// =====================================
if (!defined('LV_API') && !defined('LV_SETUP')) { http_response_code(403); exit; }

// Only the automated tests set this ('open' = ignore store hours, 'closed' = always closed). Leave it alone.
$testStore = getenv('LAVERJA_TEST_STORE');

return [
    // Database. These are the XAMPP defaults (user "root", no password).
    // If you set a MySQL password in XAMPP, put it in 'pass'.
    'db' => [
        'dsn'  => getenv('LAVERJA_DSN') ?: '',   // leave as is (only used by automated tests)
        'host' => '127.0.0.1',
        'port' => 3306,
        'name' => 'juviru',
        'user' => 'root',
        'pass' => '',
    ],

    'timezone'     => 'Asia/Manila',

    // Where the café is. The live delivery map starts the route here. CHANGE THIS to your café's real spot:
    // open Google Maps, right-click your café, and click the numbers at the top (latitude, longitude) to copy them.
    'store_location' => ['name' => 'Juviru Café', 'lat' => 13.8847, 'lng' => 120.9244],

    // Delivery speeds (only for Delivery, only while the café is open). Each has its own fee in pesos.
    // Keep each 'label' under 30 characters: it is saved in orders.when_text exactly as written here.
    // Pick up and Dine in are always free. While the café is closed these three are unavailable (only "Order for later" works).
    'delivery_options' => [
        ['label' => 'Priority • < 45 mins', 'fee' => 80, 'note' => 'Shortest waiting time to get your order.'],
        ['label' => 'Standard • 45 mins',   'fee' => 60, 'note' => 'Our usual delivery time.'],
        ['label' => 'Saver • 60 mins',      'fee' => 50, 'note' => 'Takes a little longer, costs less.'],
    ],
    'default_delivery' => 'Standard • 45 mins',   // the speed that is ticked first (must match one 'label' above)
    'later_fee'        => 0,                      // fee of a Delivery set to "Order for later". 0 = free, so the card and the summary show no price

    // Store hours. Orders are refused outside these times (24-hour clock, café time zone).
    'store' => ['enforce' => $testStore !== 'open', 'open' => '08:00', 'close' => $testStore === 'closed' ? '08:00' : '21:00'],

    // Delivery area. Leave empty to deliver anywhere. Example: ['silang', 'cavite']
    // means the address must mention at least one of these words.
    'delivery_areas' => [],

    // "When do you want it?" at checkout. Delivery picks one of the delivery_options above or "Order for later";
    // Pick up picks "As soon as possible" or "Order for later"; Dine in has no time to choose.
    // Keep each label under 30 characters (orders.when_text). "Order for later" also needs a time slot today (see later_* below).
    // While the café is CLOSED: "As soon as possible", the delivery speeds and Dine in are unavailable; "Order for later" (Delivery / Pick up) still works.
    'asap_option'              => 'As soon as possible',
    'later_option'             => 'Order for later',
    // ----- Online payments (Cashless) -----
    // mode 'demo'     = a practice wallet page: the QR / "Open GCash" button opens it and "pays" with one tap. NO real money.
    //                   Fine for school demos. Do not use it with real customers.
    // mode 'paymongo' = real payments through PayMongo (https://www.paymongo.com). The server asks PayMongo for the QR / app link
    //                   and checks by itself when the customer has paid, so there is no "I've paid" button.
    'payments' => [
        'mode'                => getenv('LAVERJA_PAY_MODE') ?: 'demo',
        // The address your PHONE can open, with the folder, no slash at the end. Example: 'http://192.168.1.5/juviru'
        // Leave '' and the site works it out from the address in your browser (when that is "localhost" it looks for this PC's Wi-Fi address).
        'public_base_url'     => '',
        'card'                => true,    // practice card form (demo mode only; in paymongo mode the Card choice is hidden)
        'paymongo_secret_key' => getenv('LAVERJA_PAYMONGO_KEY') ?: '',   // sk_test_... or sk_live_... from the PayMongo dashboard. Keep it secret.
        'paymongo_api'        => getenv('LAVERJA_PAYMONGO_API') ?: 'https://api.paymongo.com/v1',
        'ca_bundle'           => '',      // XAMPP on Windows only: full path to cacert.pem if PayMongo calls fail with an SSL certificate error
    ],
    'pay_window_minutes'       => 15,   // a Cashless order still unpaid after this long is cancelled by itself
    'collect_window_minutes'   => 30,   // a cash Pick up / Dine in order that is Ready but not collected after this long is cancelled (no-show)
    // The small text under "As soon as possible" for Pick up. This is an estimate: change it to what the café can really do.
    'eta_minutes'              => ['Pick up' => 15],
    'later_min_minutes'        => 30,   // a "later" time must be at least this far from now (server check)
    'courier_max_active'       => 3,    // deliveries one courier can hold at the same time (only the staff can give a busy courier another one)
    // The courier line (like a tricycle queue): earliest time-in goes first; after a delivery the courier joins the back of the line.
    'auto_assign'              => true, // true = a confirmed delivery is given to the next free courier in line by itself
    'later_assign_minutes'     => 45,   // an "Order for later" delivery is given out this many minutes before its time
    'customer_max_open_orders' => 5,    // unfinished orders one customer can have at once
    'staff_idle_minutes'       => 120,  // admin/courier are signed out after this much inactivity
    'min_password'             => 8,

    // Staff accounts that are created automatically the first time someone signs in with that email (nothing is ever overwritten:
    // if the account exists, its password stays whatever it is now). This one is for the practice run: the Staff page sign-in is
    // juviru@staff.cafe / 12345678. It is a weak password, so after the presentation change it (or delete this block).
    'seed_staff' => [
        ['name' => 'Juviru Staff', 'username' => 'juviru.staff', 'email' => 'juviru@staff.cafe', 'password' => '12345678'],
    ],

    // Courier accounts that exist from the start (created once, the first time the app runs; nothing is overwritten and a courier you
    // "Remove" on the Staff page does not come back). Phone, email and photo are left empty: each courier fills them in
    // under Settings the first time they sign in. Sign in with the username (any capital letters are fine) and the password below,
    // then change the password under Settings. These work details are practice data made up for the presentation.
    'seed_couriers' => getenv('LAVERJA_NO_SEED') ? [] : [
        ['name' => 'Vince Leonardo Midel', 'username' => 'vince',   'password' => 'Juviru2026',
         'employee_id' => 'JVC-001', 'vehicle_type' => 'Motorcycle', 'vehicle_model' => 'Honda ADV 160 (Matte Black)',
         'plate_no' => 'D 482 KV', 'license_no' => 'M04-26-003817'],
        ['name' => 'Justine Arciaga', 'username' => 'justine', 'password' => 'Juviru2026',
         'employee_id' => 'JVC-002', 'vehicle_type' => 'Motorcycle', 'vehicle_model' => 'Yamaha NMAX 155 (Pearl White)',
         'plate_no' => 'D 915 TM', 'license_no' => 'A04-26-005492'],
        ['name' => 'John Russel Fernandez', 'username' => 'russel', 'password' => 'Juviru2026',
         'employee_id' => 'JVC-003', 'vehicle_type' => 'Motorcycle', 'vehicle_model' => 'Yamaha Aerox 155 (Racing Blue)',
         'plate_no' => 'O 307 RX', 'license_no' => 'F04-26-001725'],
    ],

    // Login protection (server side): too many wrong tries -> wait.
    'login' => ['max_fails_per_account' => 5, 'max_fails_per_ip' => 25, 'window_minutes' => 15],

    // true = show technical error details in API replies (development only).
    'debug' => false,
];
