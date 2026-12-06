<?php
// =====================================
// JUVIRU CAFÉ - THE STARTING MENU
// Used by setup.php (first install) and by the dashboard's "Restore starter menu" button.
// =====================================
if (!defined('LV_API') && !defined('LV_SETUP')) { http_response_code(403); exit; }

// The starting menu: the 8 items the old website had + 6 more drinks and a dessert inspired by what Cafe Roo (Taal, Batangas)
// sells (Caramel Macchiato, Vanilla Latte, Hazelnut Latte, Cafe Mocha, Mango Shake). Cheesecake is our own pick.
// Prices are our own starting prices (a little under the old menu's range) - edit them in the dashboard.
// Each item keeps its realistic photo.
// After install, the admin edits the menu in the dashboard. [id, name, price in pesos, category, description, tag, photo]
function seed_menu() {
    $w = 'https://wallpapers.com/images/';
    return [
        ['juviru-latte',  'Juviru Latte',  145, 'coffee',    'Espresso · Fresh milk · House blend', 'Bestseller', $w . 'hd/iced-coffee-with-cinnamon-png-jtj-0wb9hgwdfvoaur7c.png'],
        ['spanish-latte',   'Spanish Latte',   150, 'coffee',    'Espresso · Milk · Condensed milk',    '',           $w . 'featured/latte-png-png-zb9gnxafat0tth6w.png'],
        ['cold-brew',       'Brown Sugar Cold Brew', 160, 'coffee', 'Cold brew · Brown sugar · Cream',    '',           $w . 'hd/iced-espresso-coffee-png-25-v9oexs8cl4efm7rp.png'],
        ['sea-salt-mocha',  'Sea Salt Mocha',  155, 'coffee',    'Espresso · Chocolate · Sea salt foam', '',           $w . 'hd/coffee-cup-with-cream-png-ufp-hf1qjqij6ijpw1o9.png'],
        ['caramel-macchiato','Caramel Macchiato',160,'coffee',   'Espresso · Fresh milk · Caramel drizzle', '',         $w . 'hd/salted-caramel-latte-png-fch47-7mlgcy534t99jccv.png'],
        ['vanilla-latte',   'Vanilla Latte',   150, 'coffee',    'Espresso · Fresh milk · Vanilla syrup', '',          $w . 'hd/vanilla-latte-png-52-2s101oq4halqm07x.png'],
        ['hazelnut-latte',  'Hazelnut Latte',  155, 'coffee',    'Espresso · Fresh milk · Hazelnut syrup', 'New',      $w . 'hd/vanilla-latte-png-jbk-n41sbjf6aeopdjly.png'],
        ['cafe-mocha',      'Café Mocha',      155, 'coffee',    'Espresso · Chocolate · Whipped cream',  '',           $w . 'hd/mocha-latte-indulgence-png-gof57-c6l3bcetzwfdlssu.png'],
        ['matcha-cloud',    'Matcha Cloud',    165, 'noncoffee', 'Japanese matcha · Fresh milk',        'Fresh pick', $w . 'hd/matcha-latte-art-top-view-oxjlfh8j8gm5xfv6-2.png'],
        ['strawberry-milk', 'Strawberry Milk', 145, 'noncoffee', 'Strawberry · Fresh milk',               '',           $w . 'hd/strawberry-milk-smoothie-png-06252024-2abxvletuaf5i1z7.png'],
        ['mango-shake',     'Mango Shake',     140, 'noncoffee', 'Ripe mango · Fresh milk · Ice',         'New',        $w . 'hd/tropical-mango-smoothie-png-71-d98zso3u3xi66vxd.png'],
        ['butter-croissant','Butter Croissant',110, 'pastry',    'Flaky layers · Freshly baked',          '',           $w . 'hd/fresh-baked-croissant-isolated-igbh9ub8l2errl20.png'],
        ['cinnamon-roll',   'Cinnamon Roll',   125, 'pastry',    'Cinnamon · Soft dough · Cream cheese',  '',           $w . 'hd/freshly-baked-cinnamon-roll-png-06122024-fw7suckqiorpznww.png'],
        ['cheesecake-slice','Cheesecake Slice',165, 'pastry',    'Creamy cheesecake · Graham crust · Strawberry', '', $w . 'hd/cheesecake-slice-png-xrl-1l8tmgmoeugm18fp.png'],
    ];
}

// The items that were added in the Juviru update (api/upgrade.php adds exactly these to an older database).
function seed_new_ids() {
    return ['caramel-macchiato', 'vanilla-latte', 'hazelnut-latte', 'cafe-mocha', 'mango-shake', 'cheesecake-slice'];
}
