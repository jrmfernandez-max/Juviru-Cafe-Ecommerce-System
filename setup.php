<?php
// =====================================
// JUVIRU CAFÉ - ONE-TIME SETUP
// OPTIONAL. The easy way is to import database/database.sql in phpMyAdmin (it already contains the
// tables, the menu and the admin + courier accounts) - then you do NOT need this page.
// Use this page only if you prefer to create your OWN admin account instead of the ones in database.sql:
//   Open  http://localhost/juviru/setup.php  once (on a database that has no admin yet).
// After the admin exists this page refuses to run again. You may delete this file afterwards.
// =====================================
define('LV_SETUP', true);
require __DIR__ . '/api/db.php';
require __DIR__ . '/api/bootstrap.php';
require __DIR__ . '/api/validate.php';
require __DIR__ . '/api/install_lib.php';

// Safety: only the computer running XAMPP may use this page.
$ip = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '';
$serverIp = isset($_SERVER['SERVER_ADDR']) ? $_SERVER['SERVER_ADDR'] : '';
if (!in_array($ip, ['127.0.0.1', '::1'], true) && $ip !== $serverIp) {
    http_response_code(403);
    exit('Setup can only be opened on the computer that runs the server.');
}

date_default_timezone_set(lv_config()['timezone']);
start_session();
header('X-Frame-Options: DENY');
header('Cache-Control: no-store');

function h($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }

$status = install_status();
$errors = [];
$done = false;
$old = ['name' => 'Administrator', 'username' => 'admin'];

if ($status === 'installed') {
    // nothing to do
} elseif ($_SERVER['REQUEST_METHOD'] === 'POST' && in_array($status, ['no_database', 'fresh', 'needs_admin'], true)) {
    $sent = isset($_POST['csrf']) ? (string) $_POST['csrf'] : '';
    if (!hash_equals($_SESSION['csrf'], $sent)) {
        $errors[] = 'This page expired. Please try again.';
    } else {
        $old['name'] = isset($_POST['name']) ? (string) $_POST['name'] : '';
        $old['username'] = isset($_POST['username']) ? (string) $_POST['username'] : '';
        $pw = isset($_POST['password']) ? (string) $_POST['password'] : '';
        $pw2 = isset($_POST['password2']) ? (string) $_POST['password2'] : '';

        // The validators call fail(), which throws an ApiException - we catch it and show the message on this page.
        $admin = ['name' => '', 'username' => '', 'password' => ''];
        try { $admin['name'] = v_name($old['name'], 'name'); }
        catch (ApiException $e) { $errors[] = $e->getMessage(); }
        try { $admin['username'] = v_username($old['username'], true); }   // true = "admin" is allowed here
        catch (ApiException $e) { $errors[] = $e->getMessage(); }
        try { $admin['password'] = v_password($pw); }
        catch (ApiException $e) { $errors[] = $e->getMessage(); }
        if ($pw !== $pw2) $errors[] = 'The two passwords are not the same.';

        if (!$errors) {
            try {
                run_install($admin);
                $done = true;
                $status = 'installed';
            } catch (Throwable $e) {
                $errors[] = 'Setup could not finish: ' . $e->getMessage();
                $status = install_status();
            }
        }
    }
}

$cfg = lv_config()['db'];
$minPw = lv_config()['min_password'];
?>
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Juviru Café · Setup</title>
<style>
  :root { --paper:#FFFDF7; --cream:#F5E6CA; --brown:#6F4E37; --dark:#4B3832; --muted:#7D6753; --line:#E6D6BA; --green:#2F7A4D; --red:#B3382C; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:24px; background:var(--cream);
         font-family:"Segoe UI", Arial, sans-serif; color:var(--dark); }
  main { width:100%; max-width:480px; background:var(--paper); border:1px solid var(--line); border-radius:16px; padding:28px; }
  h1 { margin:0 0 4px; font-size:1.4rem; }
  p { line-height:1.5; margin:8px 0; }
  .muted { color:var(--muted); font-size:.92rem; }
  label { display:block; margin-top:14px; font-weight:600; font-size:.92rem; }
  input { width:100%; margin-top:6px; padding:11px 12px; border:1px solid var(--line); border-radius:10px; font-size:1rem; background:#fff; }
  input:focus { outline:2px solid var(--brown); outline-offset:1px; }
  button, .btn { display:inline-block; margin-top:20px; padding:12px 18px; border:0; border-radius:10px; background:var(--brown);
         color:#fff; font-size:1rem; font-weight:600; cursor:pointer; text-decoration:none; }
  .box { margin-top:14px; padding:12px 14px; border-radius:10px; font-size:.94rem; }
  .err { background:#FBE9E6; color:var(--red); border:1px solid #F0C6C0; }
  .ok { background:#E5F4EA; color:var(--green); border:1px solid #BFE3CB; }
  .info { background:#fff; border:1px solid var(--line); }
  ul { margin:6px 0 0 18px; padding:0; }
  code { background:#F3EBDB; padding:1px 5px; border-radius:4px; }
</style>
</head>
<body>
<main>
  <h1>☕ Juviru Café · Setup</h1>

<?php if ($done): ?>
  <div class="box ok"><strong>All done!</strong> The database, the menu and your admin account are ready.</div>
  <p>Sign in with the username <code><?= h($old['username']) ?></code> and the password you just chose.</p>
  <a class="btn" href="login.html">Go to the sign-in page</a>
  <p class="muted">Tip: you can now delete <code>setup.php</code>. It will not run again anyway, because an admin already exists.</p>

<?php elseif ($status === 'installed'): ?>
  <div class="box info"><strong>Already set up.</strong> An admin account exists, so this page is locked.</div>
  <a class="btn" href="login.html">Go to the sign-in page</a>
  <p class="muted">Forgot the admin password? Reset it in phpMyAdmin by deleting the admin row from the <code>users</code> table, then open this page again.</p>

<?php elseif ($status === 'no_server'): ?>
  <div class="box err"><strong>Cannot reach MySQL.</strong></div>
  <ul>
    <li>Open the <strong>XAMPP Control Panel</strong> and press <strong>Start</strong> next to <strong>MySQL</strong>.</li>
    <li>Then reload this page.</li>
    <li>Still not working? Check the host, port, user and password in <code>api/config.php</code> (XAMPP default: <code><?= h($cfg['user']) ?></code> with an empty password).</li>
  </ul>
  <a class="btn" href="setup.php">Try again</a>

<?php elseif ($status === 'partial'): ?>
  <div class="box err"><strong>The database is only half-installed.</strong> A previous setup was interrupted.</div>
  <ul>
    <li>Open <strong>phpMyAdmin</strong> (<code>http://localhost/phpmyadmin</code>).</li>
    <li>Delete the database <code><?= h($cfg['name']) ?></code> (Operations → Drop the database).</li>
    <li>Reload this page and run setup again.</li>
  </ul>

<?php else: ?>
  <p class="muted">Create the admin account. This is the only account that can open the admin dashboard and add couriers.</p>

  <?php foreach ($errors as $e): ?><div class="box err"><?= h($e) ?></div><?php endforeach; ?>

  <form method="post" autocomplete="off">
    <input type="hidden" name="csrf" value="<?= h($_SESSION['csrf']) ?>">

    <label for="name">Your name</label>
    <input id="name" name="name" value="<?= h($old['name']) ?>" maxlength="80" required>

    <label for="username">Admin username</label>
    <input id="username" name="username" value="<?= h($old['username']) ?>" maxlength="20" required>

    <label for="password">Password (at least <?= (int) $minPw ?> characters)</label>
    <input id="password" name="password" type="password" minlength="<?= (int) $minPw ?>" required>

    <label for="password2">Type the password again</label>
    <input id="password2" name="password2" type="password" minlength="<?= (int) $minPw ?>" required>

    <button type="submit">Install</button>
  </form>
  <p class="muted">This will create the database <code><?= h($cfg['dsn'] !== '' ? '(test database)' : $cfg['name']) ?></code>, the tables, and the 8 starting menu items.</p>
<?php endif; ?>
</main>
</body>
</html>
