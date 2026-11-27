<?php

declare(strict_types=1);

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

set_error_handler(static function (int $severity, string $message, string $file, int $line): never {
    throw new ErrorException($message, 0, $severity, $file, $line);
});

function respond(int $status, array $body, array $headers = []): never
{
    http_response_code($status);
    foreach ($headers as $name => $value) {
        header($name . ': ' . $value);
    }
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}

function text_field(array $input, string $name, int $maxLength, bool $required = false): string
{
    $value = $input[$name] ?? '';
    if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || str_contains($value, "\0")) {
        respond(400, ['error' => $name . ' is invalid']);
    }

    $value = trim($value);
    if ($required && $value === '') {
        respond(400, ['error' => $name . ' is required']);
    }
    if (mb_strlen($value, 'UTF-8') > $maxLength) {
        respond(400, ['error' => $name . ' is too long']);
    }
    return $value;
}

function positive_id(mixed $value, string $name): ?int
{
    if ($value === null || $value === '') {
        return null;
    }
    if (!is_int($value) && !(is_string($value) && ctype_digit($value))) {
        respond(400, ['error' => $name . ' is invalid']);
    }
    $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) {
        respond(400, ['error' => $name . ' is invalid']);
    }
    return $id;
}

function public_comment(array $row): array
{
    return [
        'id' => (int) $row['id'],
        'path' => $row['path'],
        'url' => $row['url'],
        'title' => $row['title'],
        'nick' => $row['nick'],
        'mail_hash' => $row['mail_hash'],
        'link' => $row['link'],
        'comment' => $row['comment'],
        'parent_id' => $row['parent_id'] === null ? null : (int) $row['parent_id'],
        'created_at' => (new DateTimeImmutable($row['created_at']))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z'),
    ];
}

function load_config_file(): mixed
{
    $configuredPath = getenv('MLINE_CONFIG_FILE');
    $path = is_string($configuredPath) && $configuredPath !== ''
        ? $configuredPath
        : dirname(__DIR__, 2) . '/mline-private/config.php';
    $resolvedPath = realpath($path);
    if ($resolvedPath === false) {
        throw new RuntimeException('invalid_config');
    }
    $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if ($documentRoot !== false) {
        $normalizedConfig = str_replace('\\', '/', $resolvedPath);
        $normalizedRoot = rtrim(str_replace('\\', '/', $documentRoot), '/');
        if (DIRECTORY_SEPARATOR === '\\') {
            $normalizedConfig = strtolower($normalizedConfig);
            $normalizedRoot = strtolower($normalizedRoot);
        }
        if ($normalizedConfig === $normalizedRoot || str_starts_with($normalizedConfig, $normalizedRoot . '/')) {
            throw new RuntimeException('invalid_config');
        }
    }
    ob_start();
    try {
        return require $resolvedPath;
    } finally {
        ob_end_clean();
    }
}

function load_config(): array
{
    $json = getenv('MLINE_CONFIG_JSON');
    $config = is_string($json) && $json !== ''
        ? json_decode($json, true, 32, JSON_THROW_ON_ERROR)
        : load_config_file();

    if (!is_array($config) || !is_array($config['supabase'] ?? null)) {
        throw new RuntimeException('invalid_config');
    }

    foreach (['url', 'secret_key'] as $key) {
        if (!isset($config['supabase'][$key]) || !is_string($config['supabase'][$key]) || $config['supabase'][$key] === '') {
            throw new RuntimeException('invalid_config');
        }
    }
    $config['supabase']['url'] = rtrim($config['supabase']['url'], '/');
    if (!preg_match('#^https://[a-z0-9]{20}\.supabase\.co$#D', $config['supabase']['url'])
        || !preg_match('/^sb_secret_[A-Za-z0-9_-]+$/D', $config['supabase']['secret_key'])) {
        throw new RuntimeException('invalid_config');
    }
    if (!is_array($config['allowed_origins'] ?? [])) {
        throw new RuntimeException('invalid_config');
    }
    foreach ($config['allowed_origins'] ?? [] as $origin) {
        if (!is_string($origin) || $origin === '') {
            throw new RuntimeException('invalid_config');
        }
    }
    if (!is_string($config['ip_salt'] ?? null) || $config['ip_salt'] === '') {
        throw new RuntimeException('invalid_config');
    }

    $maxLength = filter_var(
        $config['max_comment_length'] ?? 2000,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1, 'max_range' => 65535]]
    );
    if ($maxLength === false) {
        throw new RuntimeException('invalid_config');
    }
    $config['max_comment_length'] = $maxLength;
    $config['moderation'] = ($config['moderation'] ?? true) === true;
    return $config;
}

function supabase_request(array $config, string $method, string $resource, array $query = [], ?array $body = null): array
{
    $url = $config['supabase']['url'] . '/rest/v1/' . $resource;
    if ($query !== []) {
        $url .= '?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986);
    }
    $curl = curl_init($url);
    $options = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => [
            'apikey: ' . $config['supabase']['secret_key'],
            'Content-Type: application/json',
            'Prefer: return=representation',
        ],
    ];
    if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
        $options[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
    }
    if ($body !== null) {
        $options[CURLOPT_POSTFIELDS] = json_encode($body, JSON_THROW_ON_ERROR);
    }
    curl_setopt_array($curl, $options);
    $response = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_HTTP_CODE);
    if ($response === false || $status < 200 || $status >= 300) {
        throw new RuntimeException('backend_request_failed');
    }
    $data = json_decode($response, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($data)) {
        throw new RuntimeException('invalid_backend_response');
    }
    return $data;
}

function public_columns(): string
{
    return 'id,path,url,title,nick,mail_hash,link,comment,parent_id,created_at';
}

function equals_filter(string $value): string
{
    return 'eq.' . $value;
}

$requestId = bin2hex(random_bytes(8));
$routeValue = $_GET['route'] ?? '';
$route = is_string($routeValue) ? $routeValue : '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$allowedMethods = [
    'health' => ['GET'],
    'comments' => ['GET', 'POST'],
    'counts' => ['GET'],
];

if (!isset($allowedMethods[$route])) {
    respond(404, ['error' => 'not_found']);
}
if (!in_array($method, $allowedMethods[$route], true)) {
    respond(405, ['error' => 'method_not_allowed'], ['Allow' => implode(', ', $allowedMethods[$route])]);
}

try {
    $config = load_config();
    if ($route === 'health') {
        supabase_request($config, 'GET', 'mline_comments', ['select' => 'id', 'limit' => 1]);
        respond(200, ['ok' => true]);
    }

    if ($route === 'comments' && $method === 'GET') {
        $path = text_field($_GET, 'path', 255, true);
        $limitValue = $_GET['limit'] ?? '100';
        if (!is_string($limitValue) || !preg_match('/^[1-9][0-9]{0,2}$/D', $limitValue)) {
            respond(400, ['error' => 'limit is invalid']);
        }
        $limit = (int) $limitValue;
        if ($limit > 200) {
            respond(400, ['error' => 'limit is invalid']);
        }

        $rows = supabase_request($config, 'GET', 'mline_comments', [
            'select' => public_columns(), 'path' => equals_filter($path),
            'status' => 'eq.approved', 'order' => 'created_at.desc,id.desc', 'limit' => $limit,
        ]);
        respond(200, ['comments' => array_map('public_comment', $rows)]);
    }

    if ($route === 'counts') {
        $paths = [];
        $pathValues = $_GET['path'] ?? [];
        foreach (is_array($pathValues) ? $pathValues : [$pathValues] as $path) {
            $paths[] = text_field(['path' => $path], 'path', 255);
        }
        $commaSeparated = $_GET['paths'] ?? '';
        if (!is_string($commaSeparated)) {
            respond(400, ['error' => 'paths is invalid']);
        }
        foreach ($commaSeparated === '' ? [] : explode(',', $commaSeparated) as $path) {
            $paths[] = text_field(['path' => $path], 'path', 255);
        }
        $paths = array_values(array_unique(array_filter($paths, static fn (string $path): bool => $path !== '')));
        if (count($paths) > 100) {
            respond(400, ['error' => 'too many paths']);
        }
        if ($paths === []) {
            respond(200, ['counts' => new stdClass()]);
        }

        $rows = supabase_request($config, 'POST', 'rpc/mline_counts', [], ['_paths' => $paths]);
        $counts = array_fill_keys($paths, 0);
        foreach ($rows as $row) {
            $counts[$row['path']] = (int) $row['count'];
        }
        respond(200, ['counts' => (object) $counts]);
    }

    $contentLength = filter_var($_SERVER['CONTENT_LENGTH'] ?? 0, FILTER_VALIDATE_INT);
    if ($contentLength === false || $contentLength > 65536) {
        respond(413, ['error' => 'payload_too_large']);
    }
    $rawBody = file_get_contents('php://input', false, null, 0, 65537);
    if ($rawBody === false || strlen($rawBody) > 65536) {
        respond(413, ['error' => 'payload_too_large']);
    }
    try {
        $decoded = json_decode($rawBody, false, 32, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        respond(400, ['error' => 'invalid_json']);
    }
    if (!is_object($decoded)) {
        respond(400, ['error' => 'invalid_json']);
    }
    $input = (array) $decoded;

    $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
    if ($origin !== null && (!is_string($origin) || !in_array($origin, $config['allowed_origins'] ?? [], true))) {
        respond(403, ['error' => 'origin_not_allowed']);
    }

    $path = text_field($input, 'path', 255, true);
    $url = text_field($input, 'url', 512);
    $title = text_field($input, 'title', 255);
    $nick = text_field($input, 'nick', 64, true);
    $mail = strtolower(text_field($input, 'mail', 128));
    $link = text_field($input, 'link', 255);
    $comment = text_field($input, 'comment', $config['max_comment_length'], true);
    $parentId = positive_id($input['parent_id'] ?? null, 'parent_id');

    if ($mail !== '' && filter_var($mail, FILTER_VALIDATE_EMAIL) === false) {
        respond(400, ['error' => 'mail is invalid']);
    }
    if ($link !== '' && !preg_match('#^https?://#i', $link)) {
        if (str_contains($link, ':') || str_starts_with($link, '/')) {
            respond(400, ['error' => 'link is invalid']);
        }
        $link = 'https://' . $link;
    }
    if ($link !== '' && (
        !preg_match('#^https?://#i', $link)
        || preg_match('/\\s/', $link)
        || filter_var($link, FILTER_VALIDATE_URL) === false
    )) {
        respond(400, ['error' => 'link is invalid']);
    }
    if ($parentId !== null) {
        $parents = supabase_request($config, 'GET', 'mline_comments', [
            'select' => 'id', 'id' => 'eq.' . $parentId, 'path' => equals_filter($path), 'status' => 'eq.approved', 'limit' => 1,
        ]);
        if ($parents === []) {
            respond(400, ['error' => 'parent_id is invalid']);
        }
    }

    $status = $config['moderation'] ? 'pending' : 'approved';
    $rows = supabase_request($config, 'POST', 'mline_comments', ['select' => public_columns()], [
        'path' => $path,
        'url' => $url,
        'title' => $title,
        'nick' => $nick,
        'mail_hash' => $mail === '' ? null : md5($mail),
        'link' => $link === '' ? null : $link,
        'comment' => $comment,
        'parent_id' => $parentId,
        'status' => $status,
        'ip_hash' => hash('sha256', $config['ip_salt'] . ':' . ($_SERVER['REMOTE_ADDR'] ?? '')),
        'user_agent' => mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255, 'UTF-8'),
    ]);
    if (count($rows) !== 1) {
        throw new RuntimeException('insert_read_failed');
    }
    respond($status === 'approved' ? 201 : 202, [
        'status' => $status,
        'comment' => public_comment($rows[0]),
    ]);
} catch (Throwable $error) {
    error_log(sprintf('MLine request=%s route=%s error=application_error', $requestId, $route));
    respond(500, ['error' => 'internal_server_error', 'message' => 'Internal server error']);
}
