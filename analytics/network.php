<?php
declare(strict_types=1);

// DB-IP Lite (CC BY 4.0), converted by build_geo.py. Each sorted boundary
// contains a packed address followed by a big-endian ASN or place offset.
function boundary(string $file, string $ip): int
{
    $in = @fopen($file, 'rb');
    if (!$in) return 0;
    try {
        $width = strlen($ip) + 4;
        $size = fstat($in)['size'];
        if ($size % $width) return 0;
        $left = 0;
        $right = intdiv($size, $width);
        $value = 0;
        while ($left < $right) {
            $mid = intdiv($left + $right, 2);
            if (fseek($in, $mid * $width) !== 0) return 0;
            $row = fread($in, $width);
            if (strlen($row) !== $width) return 0;
            if (strncmp($row, $ip, $width - 4) <= 0) {
                $left = $mid + 1;
                $value = unpack('N', substr($row, -4))[1];
            } else {
                $right = $mid;
            }
        }
        return $value;
    } finally {
        fclose($in);
    }
}

function locate(string $dir, string $ip): array
{
    $suffix = strlen($ip) === 4 ? '4.bin' : '6.bin';
    $asn = boundary("$dir/asn$suffix", $ip);
    $offset = boundary("$dir/city$suffix", $ip);
    $place = $offset ? @file_get_contents("$dir/places.bin", false, null, $offset, 1024) : false;
    [$country, $region, $city] = json_decode(explode("\n", $place ?: '')[0], true) ?: ['', '', ''];
    return [$asn, $country, $region, $city];
}

function networkKey(string $dir, string $week): string
{
    // The directory also denies HTTP access. Never copy keys into Hexo output.
    $path = "$dir/key-$week.php";
    $prefix = '<?php exit; ?>';
    if (!is_file($path)) {
        $out = @fopen($path, 'xb');
        if ($out) {
            fwrite($out, $prefix . bin2hex(random_bytes(32)));
            fclose($out);
            foreach (glob("$dir/key-????-??.php") ?: [] as $old) {
                if ($old < $path) @unlink($old);
            }
        }
    }
    $contents = file_get_contents($path);
    if (!str_starts_with($contents, $prefix) || strlen($contents) !== strlen($prefix) + 64) {
        throw new RuntimeException('Network key unavailable');
    }
    return hex2bin(substr($contents, strlen($prefix)));
}

function publicAddress(string $address): ?string
{
    $ip = @inet_pton($address);
    if (!$ip) return null;
    if (str_starts_with($ip, str_repeat("\0", 10) . "\xff\xff")) $ip = substr($ip, 12);
    return filter_var(inet_ntop($ip), FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE) ? $ip : null;
}

function networkTags(string $host, string $ip, string $key): array
{
    $subnet = substr($ip, 0, strlen($ip) === 4 ? 3 : 6);
    return [substr(hash_hmac('sha256', "$host/ip/" . $ip, $key), 0, 32),
            substr(hash_hmac('sha256', "$host/net/" . $subnet, $key), 0, 32)];
}

function sealAddress(string $publicKey, string $host, string $view, string $ip): string
{
    $message = $host . "\0" . $view . "\0" . $ip;
    if (!openssl_public_encrypt($message, $sealed, $publicKey, OPENSSL_PKCS1_OAEP_PADDING)
        || strlen($sealed) !== 384) {
        throw new RuntimeException('IP encryption failed');
    }
    return $sealed;
}

function recordNetwork(PDO $db, string $host, string $view): void
{
    $db->exec('DELETE FROM blog_network WHERE received_at < UTC_TIMESTAMP() - INTERVAL 30 DAY LIMIT 250');
    $ip = publicAddress($_SERVER['REMOTE_ADDR'] ?? '');
    if ($ip === null) return;
    $dir = __DIR__ . '/geo';
    $week = gmdate('o-W');
    [$address, $subnet] = networkTags($host, $ip, networkKey($dir, $week));
    [$asn, $country, $region, $city] = locate($dir, $ip);
    $columns = 'site_host,view_id,received_at,key_week,ip_tag,subnet_tag,asn,country,region,city';
    $values = '?,?,UTC_TIMESTAMP(),?,UNHEX(?),UNHEX(?),?,?,UNHEX(?),UNHEX(?)';
    $params = [$host, $view, $week, $address, $subnet, $asn, $country, bin2hex($region), bin2hex($city)];
    $keyFile = "$dir/ip-public.pem";
    if (is_file($keyFile)) {
        try {
            $sealed = sealAddress(file_get_contents($keyFile), $host, $view, $ip);
            $columns .= ',ip_sealed';
            $values .= ',UNHEX(?)';
            $params[] = bin2hex($sealed);
        } catch (Throwable $error) {
            error_log('Analytics IP encryption unavailable');
        }
    }
    $db->prepare("INSERT INTO blog_network ($columns) VALUES ($values)")->execute($params);
}
