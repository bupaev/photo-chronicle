<?php
declare(strict_types=1);

/*
 * The gate's configuration: ~/chronicle-private/config.php, outside the docroot, written by
 * `pnpm gate:config` from .env. It `return`s an array; this validates it and adds the defaults.
 * A missing or weak secret stops the gate (HTTP 500) instead of running with it.
 *
 * Required: 'session_secret' (hex, at least 64 digits = 32 random bytes) and 'site_origin'
 * (e.g. 'https://photos.paulbu.com': scheme and host, no path). Optional: 'cookie_secure'
 * (default true; false only for the local http test server), 'session_days' (30),
 * 'max_failures' (5) and 'window_seconds' (900) of the rate limit per address, 'max_state_files'
 * (5000), 'client_ip_header' (a $_SERVER key; used only together with 'trusted_proxies', the
 * addresses of the proxies that set it: its last entry is then the client) and the places
 * 'site_dir', 'private_media_dir', 'users_file', 'state_dir', 'shares_file' and 'shares_dir'
 * (default: next to config.php; `shares_file` is shares.json, `shares_dir` holds shares/<id>/).
 */

/**
 * @return array<string, mixed> the validated configuration
 * @throws RuntimeException on anything wrong, with a message that never contains the secret
 */
function gate_load_config(string $privateDir, string $publicDir): array
{
    $file = $privateDir . '/config.php';
    if (!is_file($file)) {
        throw new RuntimeException('config.php is missing');
    }
    $raw = (static function (string $file) {
        return require $file;
    })($file);
    if (!is_array($raw)) {
        throw new RuntimeException('config.php must return an array');
    }

    $secretHex = $raw['session_secret'] ?? null;
    // A real secret is 32 random bytes as hex. The distinct-digit count only catches a placeholder
    // such as '0000...' or 'abababab...'; it is not a randomness test.
    if (
        !is_string($secretHex)
        || strlen($secretHex) < 64
        || strlen($secretHex) % 2 !== 0
        || !ctype_xdigit($secretHex)
        || count(array_unique(str_split(strtolower($secretHex)))) < 8
    ) {
        throw new RuntimeException('session_secret is missing or too weak (hex, at least 64 digits)');
    }
    $secret = hex2bin($secretHex);
    if ($secret === false) {
        throw new RuntimeException('session_secret is not hex');
    }

    $origin = $raw['site_origin'] ?? null;
    if (!is_string($origin) || preg_match('#\Ahttps?://[a-z0-9.-]+(?::[0-9]{1,5})?\z#', $origin) !== 1) {
        throw new RuntimeException('site_origin must be scheme://host[:port] in lowercase, without a path');
    }
    $secure = $raw['cookie_secure'] ?? true;
    if (!is_bool($secure)) {
        throw new RuntimeException('cookie_secure must be true or false');
    }
    // A Secure cookie over http would never be sent back: refuse the combination that cannot work
    // (and, the other way round, an insecure cookie on an https site is allowed only if asked for).
    if ($secure && !str_starts_with($origin, 'https://') && !str_starts_with($origin, 'http://127.0.0.1')
        && !str_starts_with($origin, 'http://localhost')) {
        throw new RuntimeException('site_origin must be https when cookies are Secure');
    }

    $days = $raw['session_days'] ?? 30;
    $maxFailures = $raw['max_failures'] ?? 5;
    $window = $raw['window_seconds'] ?? 900;
    if (!is_int($days) || $days < 1 || $days > 90
        || !is_int($maxFailures) || $maxFailures < 1 || $maxFailures > 100
        || !is_int($window) || $window < 60 || $window > 86400) {
        throw new RuntimeException('session_days, max_failures or window_seconds is out of range');
    }
    $ipHeader = $raw['client_ip_header'] ?? null;
    if ($ipHeader !== null && (!is_string($ipHeader) || preg_match('/\A[A-Z0-9_]{1,64}\z/', $ipHeader) !== 1)) {
        throw new RuntimeException('client_ip_header must be a $_SERVER key such as HTTP_X_FORWARDED_FOR');
    }

    $maxFiles = $raw['max_state_files'] ?? 5000;
    if (!is_int($maxFiles) || $maxFiles < 100 || $maxFiles > 1000000) {
        throw new RuntimeException('max_state_files is out of range');
    }
    $proxies = $raw['trusted_proxies'] ?? [];
    if (!is_array($proxies) || count($proxies) > 32) {
        throw new RuntimeException('trusted_proxies must be a short list of addresses');
    }
    foreach ($proxies as $proxy) {
        if (!is_string($proxy) || filter_var($proxy, FILTER_VALIDATE_IP) === false) {
            throw new RuntimeException('trusted_proxies must hold valid IP addresses');
        }
    }
    // The header of a proxy is believed only from that proxy: a header name alone, which a visitor
    // can send himself, would let him pick the address that is counted.
    if ($ipHeader !== null && $proxies === []) {
        throw new RuntimeException('client_ip_header needs trusted_proxies (the addresses that set it)');
    }

    $paths = [];
    foreach (['site_dir' => 'site', 'private_media_dir' => 'media-private', 'users_file' => 'users.json', 'state_dir' => 'state', 'shares_file' => 'shares.json', 'shares_dir' => 'shares'] as $key => $default) {
        $value = $raw[$key] ?? $privateDir . '/' . $default;
        if (!is_string($value) || $value === '' || $value[0] !== '/' || str_contains($value, "\0")) {
            throw new RuntimeException($key . ' must be an absolute path');
        }
        $paths[$key] = $value;
    }

    return $paths + [
        'public_dir' => $publicDir,
        'secret' => $secret,
        'site_origin' => $origin,
        'cookie_secure' => $secure,
        // The `__Host-` prefix makes a browser accept the cookie only if it is Secure, has no
        // Domain and Path=/: no sibling subdomain can set or overwrite it. It cannot be used on
        // the plain-http local test server, which gets a plain name.
        'cookie_name' => $secure ? '__Host-pc_session' : 'pc_session',
        // The share cookie holds a share's id; it follows the same rules (and the same prefix) as the session's.
        'share_cookie_name' => $secure ? '__Host-pc_share' : 'pc_share',
        'session_seconds' => $days * 86400,
        'max_failures' => $maxFailures,
        'window_seconds' => $window,
        'client_ip_header' => $ipHeader,
        'trusted_proxies' => array_values($proxies),
        'max_state_files' => $maxFiles,
    ];
}
