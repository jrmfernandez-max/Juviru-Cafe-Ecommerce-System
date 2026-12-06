<?php
// =====================================
// JUVIRU CAFÉ - INPUT VALIDATION
// The browser also checks these, but ONLY the server's check can be trusted.
// =====================================
if (!defined('LV_API') && !defined('LV_SETUP')) { http_response_code(403); exit; }

// Remove invisible control characters, trim, and cut to a maximum length.
function clean_text($value, $max) {
    if (!is_scalar($value)) return '';          // a list/object from a hacked request is NOT text (it used to become the word "Array")
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', trim((string) $value));
    return mb_substr($s, 0, $max);
}

function v_name($value, $label = 'name') {
    $s = preg_replace('/\s+/', ' ', clean_text($value, 80));
    $len = mb_strlen($s);
    if ($len < 2 || $len > 60) fail("Please enter a valid $label (2 to 60 characters).", 422);
    return $s;
}

function v_email($value) {
    $s = strtolower(trim((string) $value));
    if (strlen($s) > 120 || !filter_var($s, FILTER_VALIDATE_EMAIL)) fail('Please enter a valid email address.', 422);
    return $s;
}

// $allowAdmin is true only in setup.php, where the very first admin picks their own username.
function v_username($value, $allowAdmin = false) {
    $s = strtolower(trim((string) $value));
    if (!preg_match('/^[a-z0-9._-]{3,20}$/', $s)) {
        fail('Username: 3-20 letters, numbers, dot, dash or underscore (no spaces or @).', 422);
    }
    if ($s === 'admin' && !$allowAdmin) fail('That username is reserved.', 422);
    return $s;
}

function v_password($value) {
    $min = (int) lv_config()['min_password'];
    $s = (string) $value;
    if (strlen($s) < $min) fail("Password needs at least $min characters.", 422);
    if (strlen($s) > 200) fail('Password is too long.', 422);
    return $s;
}

// Philippine mobile (09XX XXX XXXX, +63 9XX XXX XXXX) or landline with area code.
function v_phone($value, $required) {
    $s = clean_text($value, 20);
    if ($s === '') {
        if ($required) fail('Please enter a contact number your rider can call.', 422);
        return '';
    }
    $digits = preg_replace('/\D/', '', $s);
    $ok = preg_match('/^[0-9+()\-\s]+$/', $s)
        && (preg_match('/^(?:63|0)?9\d{9}$/', $digits) || preg_match('/^0\d{8,10}$/', $digits));
    if (!$ok) fail('Please enter a valid Philippine number, like 0917 123 4567.', 422);
    return $s;
}

function v_address($value) {
    $s = preg_replace('/\s+/', ' ', clean_text($value, 160));
    $words = preg_split('/[\s,]+/', $s, -1, PREG_SPLIT_NO_EMPTY);
    if (mb_strlen($s) < 10 || count($words) < 2 || !preg_match('/\p{L}/u', $s)) {
        fail('Please enter your full address (house no., street, barangay, city).', 422);
    }
    $areas = lv_config()['delivery_areas'];
    if ($areas) {
        $found = false;
        foreach ($areas as $area) {
            if (mb_stripos($s, $area) !== false) { $found = true; break; }
        }
        if (!$found) fail('Sorry, we only deliver around: ' . implode(', ', $areas) . '.', 422, 'out_of_area');
    }
    return $s;
}

// The optional map pin of a delivery order: both numbers, or none. Returns [lat, lng] as text with 6 decimals, or null.
function v_pin(array $in) {
    $lat = isset($in['lat']) ? $in['lat'] : null;
    $lng = isset($in['lng']) ? $in['lng'] : null;
    if (($lat === null || $lat === '') && ($lng === null || $lng === '')) return null;
    if (!is_numeric($lat) || !is_numeric($lng) || is_bool($lat) || is_bool($lng)
        || (float) $lat < -90 || (float) $lat > 90 || (float) $lng < -180 || (float) $lng > 180) {
        fail('That map pin does not look right. Please move the pin, or just type your address.', 422);
    }
    return [number_format((float) $lat, 6, '.', ''), number_format((float) $lng, 6, '.', '')];
}

// Menu prices are WHOLE pesos from 100 to 9,999 (3 or 4 digits). No decimals (not even ".00"), no negatives, no letters.
const PRICE_MIN = 100;
const PRICE_MAX = 9999;
function v_price($value) {
    $text = is_string($value) ? trim($value) : (is_int($value) ? (string) $value : (is_float($value) && floor($value) == $value ? (string) (int) $value : ''));
    if ($text === '' || !preg_match('/^[0-9]{3,4}$/', $text) || (int) $text < PRICE_MIN || (int) $text > PRICE_MAX) {
        fail('Price must be a whole number from ' . PRICE_MIN . ' to ' . number_format(PRICE_MAX) . ' pesos (no decimals, no negative numbers).', 422, 'bad_price');
    }
    return (int) $text * 100;               // the rest of the code counts in cents
}

function v_category($value) {
    $v = (string) $value;
    if (!in_array($v, ['coffee', 'noncoffee', 'pastry', 'meal'], true)) fail('Please choose a category.', 422);
    return $v;
}

// Image: empty, an https/http link, or a file inside the images folder.
function v_image($value) {
    $s = trim((string) $value);
    if ($s === '') return '';
    if (strlen($s) > 500) fail('That image link is too long.', 422);
    $isUrl = preg_match('#^https?://#i', $s) && filter_var($s, FILTER_VALIDATE_URL);
    $isLocal = preg_match('#^images/[A-Za-z0-9._/-]+$#', $s) && strpos($s, '..') === false;
    if (!$isUrl && !$isLocal) fail('Image must be a link that starts with http:// or https://.', 422);
    return $s;
}


// A whole number (a stock count). Rejects decimals, negatives, letters and numbers outside [min, max].
function v_whole_qty($value, $min, $max, $label) {
    $text = is_string($value) ? trim($value) : (is_int($value) ? (string) $value : (is_float($value) && floor($value) == $value ? (string) (int) $value : ''));
    if ($text === '' || !preg_match('/^-?[0-9]{1,7}$/', $text)) fail("$label must be a whole number.", 422, 'bad_qty');
    $n = (int) $text;
    if ($n < $min || $n > $max) fail("$label must be between $min and " . number_format($max) . '.', 422, 'bad_qty');
    return $n;
}
