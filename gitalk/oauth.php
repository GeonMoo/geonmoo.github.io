<?php

declare(strict_types=1);

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function respond(int $status, array $body): never
{
    http_response_code($status);
    echo json_encode($body, JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, ['error' => 'method_not_allowed']);
}
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (!in_array($origin, ['https://mozheyang.top', 'https://www.mozheyang.top'], true)) {
    respond(403, ['error' => 'origin_not_allowed']);
}
if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') {
    respond(415, ['error' => 'content_type_must_be_json']);
}

$clientId = getenv('GITALK_CLIENT_ID');
$clientSecret = getenv('GITALK_CLIENT_SECRET');
if (!$clientId || !$clientSecret) {
    respond(503, ['error' => 'oauth_unavailable']);
}

$body = file_get_contents('php://input', false, null, 0, 2049);
if ($body === false || strlen($body) > 2048) {
    respond(413, ['error' => 'invalid_request_size']);
}
$input = json_decode($body, true, 8);
$code = is_array($input) ? ($input['code'] ?? null) : null;
if (!is_string($code) || !preg_match('/^[A-Za-z0-9_-]{1,256}$/D', $code)
    || ($input['client_id'] ?? null) !== $clientId) {
    respond(400, ['error' => 'invalid_oauth_request']);
}

$curl = curl_init('https://github.com/login/oauth/access_token');
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query([
        'client_id' => $clientId,
        'client_secret' => $clientSecret,
        'code' => $code,
        'redirect_uri' => $origin . '/gitalk/callback.html',
    ]),
    CURLOPT_HTTPHEADER => ['Accept: application/json', 'Content-Type: application/x-www-form-urlencoded'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 12,
]);
if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
    curl_setopt($curl, CURLOPT_SSL_OPTIONS, CURLSSLOPT_NATIVE_CA);
}
$response = curl_exec($curl);
$status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);
$data = is_string($response) ? json_decode($response, true, 8) : null;
if ($status !== 200 || !is_array($data)) {
    respond(502, ['error' => 'oauth_unavailable']);
}
if (!is_string($data['access_token'] ?? null)) {
    if (($data['error'] ?? null) === 'bad_verification_code') {
        respond(400, ['error' => 'oauth_code_rejected']);
    }
    respond(502, ['error' => 'oauth_unavailable']);
}
respond(200, ['access_token' => $data['access_token']]);
