<?php
declare(strict_types=1);

ini_set('display_errors', '0');
header('Cache-Control: no-store');

function finish(int $status): never
{
    http_response_code($status);
    exit;
}

function field(array $data, string $key, int $limit, string $pattern = ''): string
{
    $value = $data[$key] ?? '';
    if (!is_string($value) || strlen($value) > $limit || preg_match('/[\x00-\x1f\x7f]/', $value)
        || ($pattern !== '' && !preg_match($pattern, $value))) {
        finish(400);
    }
    return $value;
}

function metric(array $data, string $key, int $max = 4294967295): int
{
    $value = $data[$key] ?? 0;
    if (!is_int($value) || $value < 0 || $value > $max) finish(400);
    return $value;
}

function databaseConfig(): array
{
    $encoded = getenv('ANALYTICS_MYSQL_B64');
    if ($encoded !== false && $encoded !== '') {
        return json_decode(base64_decode($encoded, true), true, 4, JSON_THROW_ON_ERROR);
    }
    $path = realpath(getenv('ANALYTICS_MYSQL_FILE') ?: dirname(__DIR__, 2) . '/analytics-private/MYSQL.txt');
    $root = realpath($_SERVER['DOCUMENT_ROOT']);
    if (!$path || !$root || str_starts_with(strtolower($path), strtolower($root . DIRECTORY_SEPARATOR))) finish(503);
    $config = [];
    foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        if (preg_match('/^(?:\xEF\xBB\xBF)?\s*([^:：]+?)\s*[:：]\s*(.+)$/u', $line, $m)) {
            $config[$m[1]] = trim($m[2]);
        }
    }
    return $config;
}

function database(): PDO
{
    $config = databaseConfig();
    $host = $config['URL'] ?? '';
    $port = $config['端口'] ?? '3306';
    $db = $config['数据库'] ?? '';
    if (!preg_match('/^[\w.-]+$/D', $host) || !preg_match('/^\w+$/D', $db)
        || !ctype_digit($port) || empty($config['用户名']) || empty($config['密码'])) finish(503);
    return new PDO("mysql:host=$host;port=$port;dbname=$db;charset=ascii", $config['用户名'], $config['密码'], [
        PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_TIMEOUT => 3
    ]);
}

$host = strtolower($_SERVER['HTTP_HOST'] ?? '');
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$local = PHP_SAPI === 'cli-server' && in_array($host, ['127.0.0.1:4400', 'localhost:4400'], true);
if ($host === 'mozheyang.top' && $origin === 'https://geonmoo.github.io') {
    header('Access-Control-Allow-Origin: https://geonmoo.github.io');
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: POST');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Max-Age: 600');
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') finish(204);
    $host = 'geonmoo.github.io';
} elseif ($_SERVER['REQUEST_METHOD'] === 'POST' && (
    (!$local && !in_array($host, ['mozheyang.top', 'www.mozheyang.top'], true))
    || $origin !== ($local ? 'http://' : 'https://') . $host)) {
    finish(403);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') finish(405);
if (($_SERVER['HTTP_DNT'] ?? '') === '1' || ($_SERVER['HTTP_SEC_GPC'] ?? '') === '1') finish(204);
if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') finish(415);
if (($_SERVER['CONTENT_LENGTH'] ?? 0) > 8192) finish(413);
$body = file_get_contents('php://input', false, null, 0, 8193);
if (strlen($body) > 8192) finish(413);
$d = json_decode($body, true, 4);
if (!is_array($d)) finish(400);
$name = field($d, 'name', 24);
if (!in_array($name, ['page_view', 'engagement', 'performance', 'resource_error', 'js_error',
    'internal_click', 'outbound_click', 'toc_click', 'download_click', 'site_search', 'search_result',
    'article_copy', 'comment_accepted', 'experiment_view', 'mascot_click'], true)) finish(400);
$uuid = '/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/D';
$target = match ($name) {
    'experiment_view' => field($d, 'target', 65, '/^[a-z][a-z0-9-]{0,62}\.[0-3]$/D'),
    'mascot_click' => field($d, 'target', 5, '/^(cat|sheep)$/D'),
    'page_view' => field($d, 'target', 36) === '' ? '' : field($d, 'target', 36, $uuid),
    default => field($d, 'target', 1024, '~^(?:/(?!/)[^?#]*|[a-z0-9.-]*)$~iD')
};
$path = '~^/(?!/)[^?#]*$~D';
$domain = '/^[a-z0-9.-]*$/iD';
$ua = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 512);
$os = match (true) {
    str_contains($ua, 'Android') => 'Android',
    (bool)preg_match('/iPhone|iPad|iPod/', $ua) => 'iOS',
    str_contains($ua, 'Windows') => 'Windows',
    str_contains($ua, 'Macintosh') => 'macOS',
    str_contains($ua, 'Linux') => 'Linux',
    default => 'other'
};
$browser = preg_match('~(Edg|OPR|Firefox|FxiOS|CriOS)/(\d{1,5})~', $ua, $m)
    || preg_match('~(Chrome|Version)/(\d{1,5})~', $ua, $m)
    ? ($m[1] === 'Version' ? 'Safari' : $m[1]) . '/' . $m[2] : 'other';
$values = [
    field($d, 'id', 36, $uuid), field($d, 'view', 36, $uuid),
    field($d, 'visitor', 36, $uuid), field($d, 'session', 36, $uuid),
    $name, $host, bin2hex(field($d, 'path', 1024, $path)),
    field($d, 'type', 16, '/^(home|article|tags|categories|archives|page|other)$/D'),
    bin2hex(field($d, 'title', 512)), bin2hex(field($d, 'category', 256)),
    field($d, 'ref_host', 253, $domain), bin2hex(field($d, 'ref_path', 1024, '~^(?:/(?!/)[^?#]*)?$~D')),
    bin2hex(field($d, 'source', 128)), bin2hex(field($d, 'medium', 128)), bin2hex(field($d, 'campaign', 128)),
    preg_match('/Mobile|iPhone|Android/i', $ua) ? 'mobile' : 'desktop', $browser, $os,
    (int)preg_match('/bot|spider|crawler|headless|slurp/i', $ua),
    field($d, 'language', 35, '/^[a-z0-9-]*$/iD'), metric($d, 'width', 65535), metric($d, 'height', 65535),
    bin2hex($target),
    metric($d, 'visible_ms'), metric($d, 'depth', 100), metric($d, 'max_scroll'), metric($d, 'scroll'),
    metric($d, 'load_ms'), metric($d, 'ttfb_ms'), metric($d, 'resource_count'), metric($d, 'transfer_bytes', PHP_INT_MAX)
];

try {
    // ASCII on the wire, including for hosts that force a GBK connection.
    $sql = 'INSERT INTO blog_events
        (received_at,event_id,view_id,visitor_id,session_id,event_name,site_host,page_path,page_type,title,category,
         ref_host,ref_path,utm_source,utm_medium,utm_campaign,device,browser,os,is_bot,language,viewport_width,
         viewport_height,target,visible_ms,depth_pct,max_scroll_px,scroll_px,load_ms,ttfb_ms,resource_count,transfer_bytes)
        VALUES (UTC_TIMESTAMP(),?,?,?,?,?,?,UNHEX(?),?,UNHEX(?),UNHEX(?),?,UNHEX(?),UNHEX(?),UNHEX(?),UNHEX(?),
                ?,?,?,?,?,?,?,UNHEX(?),?,?,?,?,?,?,?,?)';
    $db = database();
    $db->prepare($sql)->execute($values);
} catch (Throwable $error) {
    if (!($error instanceof PDOException && ($error->errorInfo[1] ?? null) === 1062)) finish(503);
    finish(204);
}
if ($name === 'page_view') {
    try {
        require __DIR__ . '/network.php';
        recordNetwork($db, $host, $values[1]);
    } catch (Throwable $error) {
        // Network enrichment must never block a validated event or log the address.
        if (!($error instanceof PDOException && ($error->errorInfo[1] ?? null) === 1062)) {
            error_log('Analytics network enrichment unavailable');
        }
    }
}
finish(204);
