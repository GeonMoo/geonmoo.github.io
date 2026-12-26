<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: https://geonmoo.github.io');
$payload = @file_get_contents(__DIR__ . '/blog-features.json');
if ($payload === false) {
    http_response_code(503);
    exit;
}
echo $payload;
