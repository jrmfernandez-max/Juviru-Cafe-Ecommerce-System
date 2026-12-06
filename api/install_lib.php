<?php
// =====================================
// JUVIRU CAFÉ - INSTALLER LOGIC (used only by setup.php)
// Creates the database, the tables, the starting menu and the admin account.
// =====================================
if (!defined('LV_SETUP')) { http_response_code(403); exit; }

// The tables the schema creates. Used to tell "fresh", "installed" and "half-installed" apart.
const LV_TABLES = ['users', 'products', 'orders', 'order_items', 'order_events', 'login_attempts', 'meta'];

// The starting menu lives in menu_defaults.php (the dashboard's "Restore starter menu" button uses it too).
require_once __DIR__ . '/menu_defaults.php';

// Which tables exist right now? Works for MySQL and SQLite.
function existing_tables() {
    $found = [];
    foreach (LV_TABLES as $t) {
        try {
            lv_db()->query('SELECT 1 FROM ' . $t . ' LIMIT 1');
            $found[] = $t;
        } catch (PDOException $e) {
            // table is missing - that is fine here
        }
    }
    return $found;
}

// Where is the install right now?
//   no_server     MySQL is not running (or wrong host/port/password in config.php)
//   no_database   MySQL runs but the database does not exist yet (first run)
//   fresh         database exists, no tables
//   partial       some tables exist, but not all (an earlier install was interrupted)
//   needs_admin   all tables exist, no admin account yet
//   installed     everything is in place
function install_status() {
    try {
        lv_db();
    } catch (PDOException $e) {
        $code = (int) $e->getCode();
        if ($code === 1049) return 'no_database';       // MySQL: "Unknown database"
        return 'no_server';
    }
    $have = existing_tables();
    if (count($have) === 0) return 'fresh';
    if (count($have) < count(LV_TABLES)) return 'partial';
    return db_val("SELECT COUNT(*) FROM users WHERE role = 'admin'") > 0 ? 'installed' : 'needs_admin';
}

// Turn schema.sql into a list of single statements.
function schema_statements() {
    $sql = file_get_contents(__DIR__ . '/../database/schema.sql');
    if ($sql === false) throw new RuntimeException('Cannot read database/schema.sql');

    $sql = preg_replace('/--[^\r\n]*/', '', $sql);       // remove "-- comments"
    $out = [];
    foreach (explode(';', $sql) as $stmt) {
        $stmt = trim($stmt);
        if ($stmt !== '') $out[] = $stmt;
    }
    return $out;
}

// The automated tests run on SQLite (no MySQL in the test machine). This converts the few MySQL-only words.
// It does nothing when the real MySQL is used.
function adapt_statement($stmt) {
    if (db_driver() !== 'sqlite') return $stmt;
    $stmt = str_replace('INT AUTO_INCREMENT PRIMARY KEY', 'INTEGER PRIMARY KEY AUTOINCREMENT', $stmt);
    $stmt = preg_replace('/\)\s*ENGINE=InnoDB[^;]*$/', ')', $stmt);
    $stmt = preg_replace('/UNIQUE KEY \w+ \(/', 'UNIQUE (', $stmt);
    $stmt = preg_replace('/,\s*KEY \w+ \([^)]*\)/', '', $stmt);       // plain indexes are skipped in the test database
    $stmt = preg_replace('/^INSERT IGNORE INTO/i', 'INSERT OR IGNORE INTO', $stmt);
    $stmt = str_replace('TINYINT(1)', 'INTEGER', $stmt);
    return $stmt;
}

// Create the database (MySQL only). The name comes from config.php, but we still allow only safe characters.
function create_database_if_missing() {
    $cfg = lv_config()['db'];
    if ($cfg['dsn'] !== '') return;                     // test mode: the file is created on connect
    if (!preg_match('/^[A-Za-z0-9_]{1,64}$/', $cfg['name'])) {
        throw new RuntimeException('Database name in config.php may only contain letters, numbers and underscore.');
    }
    $root = lv_db(false);
    $root->exec('CREATE DATABASE IF NOT EXISTS `' . $cfg['name'] . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
}

// Run everything. Returns nothing; throws on any problem.
// $admin = ['name' => ..., 'username' => ..., 'password' => ...] (already validated by the caller)
function run_install(array $admin) {
    $status = install_status();
    if ($status === 'installed') throw new RuntimeException('Already installed.');
    if ($status === 'partial')   throw new RuntimeException('partial');

    if ($status === 'no_database') {
        create_database_if_missing();
    } elseif ($status === 'no_server') {
        throw new RuntimeException('no_server');
    }

    // Tables (only when none exist yet - the schema is not meant to run twice)
    if (count(existing_tables()) === 0) {
        foreach (schema_statements() as $stmt) {
            lv_db()->exec(adapt_statement($stmt));
        }
    }

    // Starting menu + admin account, saved together or not at all
    db_tx(function () use ($admin) {
        $now = now_utc();

        if ((int) db_val('SELECT COUNT(*) FROM products') === 0) {
            $order = 0;
            foreach (seed_menu() as $p) {
                db_exec(
                    'INSERT INTO products (id, name, price, category, description, image, tag, available, sort_order, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
                    [$p[0], $p[1], cents_to_str($p[2] * 100), $p[3], $p[4], $p[6], $p[5], $order++, $now]
                );
            }
        }

        db_exec(
            "INSERT INTO users (role, name, username, email, password_hash, active, created_at) VALUES ('admin', ?, ?, NULL, ?, 1, ?)",
            [$admin['name'], $admin['username'], password_hash($admin['password'], PASSWORD_DEFAULT), $now]
        );
    });
}
