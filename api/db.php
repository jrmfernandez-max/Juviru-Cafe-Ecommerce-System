<?php
// =====================================
// JUVIRU CAFÉ - DATABASE HELPERS (PDO)
// Every query uses prepared statements (?), so user input can never change the SQL.
// =====================================
if (!defined('LV_API') && !defined('LV_SETUP')) { http_response_code(403); exit; }

function lv_config() {
    static $cfg = null;
    if ($cfg === null) $cfg = require __DIR__ . '/config.php';
    return $cfg;
}

// Connect once per request. $withDatabase=false is only used by setup.php (to create the database).
function lv_db($withDatabase = true) {
    static $pdo = null;
    if ($withDatabase && $pdo !== null) return $pdo;

    $c = lv_config()['db'];
    $options = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ];

    if ($c['dsn'] !== '') {                        // automated tests (SQLite)
        $conn = new PDO($c['dsn'], null, null, $options);
    } else {
        if (defined('PDO::MYSQL_ATTR_FOUND_ROWS')) {
            $options[PDO::MYSQL_ATTR_FOUND_ROWS] = true;   // rowCount() = rows matched, not only changed
        }
        $dsn = 'mysql:host=' . $c['host'] . ';port=' . $c['port']
             . ($withDatabase ? ';dbname=' . $c['name'] : '') . ';charset=utf8mb4';
        $conn = new PDO($dsn, $c['user'], $c['pass'], $options);
    }

    if ($withDatabase) $pdo = $conn;
    return $conn;
}

function db_driver() { return lv_db()->getAttribute(PDO::ATTR_DRIVER_NAME); }

// " FOR UPDATE" locks the selected row until the transaction ends (MySQL only).
function for_update() { return db_driver() === 'mysql' ? ' FOR UPDATE' : ''; }

function db_all($sql, array $params = []) {
    $st = lv_db()->prepare($sql);
    $st->execute($params);
    return $st->fetchAll();
}

function db_one($sql, array $params = []) {
    $st = lv_db()->prepare($sql);
    $st->execute($params);
    $row = $st->fetch();
    return $row === false ? null : $row;
}

function db_val($sql, array $params = []) {
    $row = db_one($sql, $params);
    return $row === null ? null : array_values($row)[0];
}

// INSERT / UPDATE / DELETE. Returns how many rows matched.
function db_exec($sql, array $params = []) {
    $st = lv_db()->prepare($sql);
    $st->execute($params);
    return $st->rowCount();
}

function db_last_id() { return (int) lv_db()->lastInsertId(); }

// Run several queries as ONE unit: all succeed, or none are saved.
function db_tx($fn) {
    $pdo = lv_db();
    $pdo->beginTransaction();
    try {
        $result = $fn();
        $pdo->commit();
        return $result;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function placeholders($count) { return implode(',', array_fill(0, $count, '?')); }

// ---------- revision counters ----------
// Every change bumps a counter. The browser asks "did anything change?" every few seconds
// (one tiny query) and only reloads the lists whose counter moved.

function rev_bump($key) { db_exec('UPDATE meta SET v = v + 1 WHERE k = ?', [$key]); }

function rev_all() {
    $out = ['orders' => 0, 'products' => 0, 'couriers' => 0];
    foreach (db_all('SELECT k, v FROM meta') as $row) $out[$row['k']] = (int) $row['v'];
    return $out;
}
