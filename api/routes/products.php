<?php
// =====================================
// JUVIRU CAFÉ - PRODUCTS
// Anyone can read the menu. Only the admin can change it.
// =====================================
if (!defined('LV_API')) { http_response_code(403); exit; }

function product_payload($r) {
    return [
        'id'        => $r['id'],
        'name'      => $r['name'],
        'price'     => cents_to_num(to_cents($r['price'])),
        'category'  => $r['category'],
        'desc'      => $r['description'],
        'image'     => $r['image'],
        'tag'       => $r['tag'],
        'available' => (int) $r['available'] === 1,
        'stock'     => array_key_exists('stock', $r) && $r['stock'] !== null ? (int) $r['stock'] : null,   // null = not counted
        'archived'  => !empty($r['archived']),
        'lowAt'     => LOW_STOCK_AT,
    ];
}

function route_products_list() {
    ensure_extras();
    juviru_upgrade_menu();     // one-time: an older database gets the Juviru latte + the new items (see upgrade.php)
    // Archived products are hidden from the website. Only the admin's Inventory page asks for them (?all=1).
    $user = current_user();
    $all = !empty($_GET['all']) && $user && $user['role'] === 'admin';
    $rows = db_all('SELECT * FROM products' . ($all ? '' : ' WHERE archived = 0') . ' ORDER BY sort_order, created_at, id');
    json_out(['ok' => true, 'products' => array_map('product_payload', $rows)]);
}

function product_fields($in, $existing = null) {
    $name = clean_text(isset($in['name']) ? $in['name'] : ($existing ? $existing['name'] : ''), 60);
    if (mb_strlen($name) < 2) fail('Please enter a product name (2 to 60 characters).', 422);

    return [
        'name'        => $name,
        // a changed price must be a whole peso amount (100-9,999); an untouched price of an older item is kept as it is
        'price'       => isset($in['price']) ? cents_to_str(v_price($in['price'])) : ($existing ? $existing['price'] : cents_to_str(v_price(0))),
        'category'    => v_category(isset($in['category']) ? $in['category'] : ($existing ? $existing['category'] : '')),
        'description' => clean_text(isset($in['desc']) ? $in['desc'] : ($existing ? $existing['description'] : ''), 70),
        'image'       => v_image(isset($in['image']) ? $in['image'] : ($existing ? $existing['image'] : '')),
        'tag'         => clean_text(isset($in['tag']) ? $in['tag'] : ($existing ? $existing['tag'] : ''), 20),
    ];
}

function route_products_create() {
    $admin = require_role('admin');
    ensure_extras();
    $in = read_json();
    $f = product_fields($in);
    $stock = null;
    if (isset($in['stock']) && $in['stock'] !== '') {
        $stock = v_whole_qty($in['stock'], 0, 100000, 'Starting stock');
    }

    $dup = db_one('SELECT id FROM products WHERE LOWER(name) = ?', [mb_strtolower($f['name'])]);
    if ($dup) fail('A product with that name already exists.', 409, 'duplicate');

    $id = 'p-' . bin2hex(random_bytes(5));
    db_tx(function () use ($id, $f, $stock, $admin) {
        $order = (int) db_val('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM products');
        db_exec(
            'INSERT INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at, stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$id, $f['name'], $f['price'], $f['category'], $f['description'], $f['image'], $f['tag'], ($stock === null || $stock > 0) ? 1 : 0, $order, now_utc(), $stock]
        );
        if ($stock !== null && $stock > 0) stock_after_change($id, $stock, 'Initial stock', null, $admin['id']);   // the first IN line of the history
    });
    rev_bump('products');
    json_out(['ok' => true, 'product' => product_payload(db_one('SELECT * FROM products WHERE id = ?', [$id]))], 201);
}

function route_products_update() {
    require_role('admin');
    $in = read_json();
    $id = (string) (isset($in['id']) ? $in['id'] : '');
    $existing = db_one('SELECT * FROM products WHERE id = ?', [$id]);
    if (!$existing) fail('Product not found.', 404);

    $f = product_fields($in, $existing);
    $dup = db_one('SELECT id FROM products WHERE LOWER(name) = ? AND id <> ?', [mb_strtolower($f['name']), $id]);
    if ($dup) fail('Another product already has that name.', 409, 'duplicate');

    db_exec(
        'UPDATE products SET name = ?, price = ?, category = ?, description = ?, image = ?, tag = ? WHERE id = ?',
        [$f['name'], $f['price'], $f['category'], $f['description'], $f['image'], $f['tag'], $id]
    );
    rev_bump('products');
    json_out(['ok' => true, 'product' => product_payload(db_one('SELECT * FROM products WHERE id = ?', [$id]))]);
}

function route_products_available() {
    require_role('admin');
    $in = read_json();
    $id = (string) (isset($in['id']) ? $in['id'] : '');
    if (!db_one('SELECT id FROM products WHERE id = ?', [$id])) fail('Product not found.', 404);

    db_exec('UPDATE products SET available = ? WHERE id = ?', [!empty($in['available']) ? 1 : 0, $id]);
    rev_bump('products');
    json_out(['ok' => true]);
}

// Products are never deleted: "Archive" hides one from the website and from ordering, "Restore" brings it back.
// Old orders keep their own copy of the name and price, and the stock history of the product stays complete.
function route_products_archive() {
    require_role('admin');
    ensure_extras();
    $in = read_json();
    $id = (string) (isset($in['id']) ? $in['id'] : '');
    $p = db_one('SELECT id, stock FROM products WHERE id = ?', [$id]);
    if (!$p) fail('Product not found.', 404);
    $archive = !empty($in['archived']);
    if ($archive) {
        db_exec('UPDATE products SET archived = 1, archived_at = ?, available = 0 WHERE id = ?', [now_utc(), $id]);
    } else {
        // back on the menu only if there is something to sell (a counted product with 0 left stays "Out of stock")
        $sellable = $p['stock'] === null || (int) $p['stock'] > 0;
        db_exec('UPDATE products SET archived = 0, archived_at = NULL, available = ? WHERE id = ?', [$sellable ? 1 : 0, $id]);
    }
    rev_bump('products');
    json_out(['ok' => true, 'product' => product_payload(db_one('SELECT * FROM products WHERE id = ?', [$id]))]);
}

// "Restore starter menu": puts back any of the 8 starting items that are missing (matched by id) and gives
// a picture to starter items that lost theirs. It never changes the price, name or availability of an item
// that still exists, and never touches items the admin created.
function route_products_restore() {
    require_role('admin');
    require_once __DIR__ . '/../menu_defaults.php';

    $added = 0;
    $fixed = 0;
    db_tx(function () use (&$added, &$fixed) {
        $order = (int) db_val('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM products');
        foreach (seed_menu() as $p) {
            $row = db_one('SELECT id, image FROM products WHERE id = ?', [$p[0]]);
            if (!$row) {
                // a name that already exists (renamed/created by the admin) would clash, so skip it
                if (db_one('SELECT id FROM products WHERE LOWER(name) = ?', [mb_strtolower($p[1])])) continue;
                db_exec(
                    'INSERT INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
                    [$p[0], $p[1], cents_to_str($p[2] * 100), $p[3], $p[4], $p[6], $p[5], $order++, now_utc()]
                );
                $added++;
            } elseif (trim((string) $row['image']) === '') {
                db_exec('UPDATE products SET image = ? WHERE id = ?', [$p[6], $p[0]]);
                $fixed++;
            }
        }
    });

    if ($added || $fixed) rev_bump('products');
    json_out(['ok' => true, 'added' => $added, 'fixed' => $fixed]);
}

// Admin uploads a product picture. Only real JPG / PNG / WebP pictures up to 2 MB are kept. The file name is made up
// by the server (the name the admin's computer sent is never used), and the saved path is what goes into products.image.
function route_products_upload() {
    require_role('admin');
    if (empty($_FILES['image']) || !is_array($_FILES['image'])) fail('Please choose a picture.', 422);
    $f = $_FILES['image'];
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) fail('That picture is too big. Please use one up to 2 MB.', 422);
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail('The upload did not work. Please try again.', 422);
    if ($f['size'] > 2 * 1024 * 1024) fail('That picture is too big. Please use one up to 2 MB.', 422);

    $info = @getimagesize($f['tmp_name']);       // reads the real file, so a renamed .php file is not accepted
    $types = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];
    if (!$info || !isset($types[$info[2]])) fail('Please choose a JPG, PNG or WebP picture.', 422);
    if ($info[0] > 4000 || $info[1] > 4000) fail('That picture is too large (more than 4000 pixels). Please use a smaller one.', 422);

    $dir = dirname(__DIR__, 2) . '/images/products';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) fail('The server cannot create the images/products folder.', 500);
    $guard = $dir . '/.htaccess';                // pictures only: never run scripts from this folder
    if (!file_exists($guard)) @file_put_contents($guard, "<FilesMatch \"\\.(php|phtml|phar)$\">\n  Require all denied\n</FilesMatch>\n");

    $name = 'up-' . bin2hex(random_bytes(8)) . '.' . $types[$info[2]];
    if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) fail('The server could not save the picture. Check that the images/products folder can be written to.', 500);
    json_out(['ok' => true, 'path' => 'images/products/' . $name], 201);
}
