<?php
declare(strict_types=1);

/*
 * Responses: built as plain arrays by the handler (so they can be tested without a web server) and
 * sent by gate_emit(). Every response, whatever it is, carries the same protective headers.
 *
 * A response is ['status' => int, 'headers' => array<string, string>, 'cookies' => list<string>,
 * 'body' => string, 'file' => ?string], plus 'range' => [first, last] (both inclusive byte offsets)
 * on a 206, where only that part of the file is sent.
 */

/** Bytes per read when a part of a file is streamed: small enough to keep memory flat, large enough to be quick. */
const GATE_STREAM_CHUNK = 65536;

/** Pages and data: the same URL means something different to every visitor, so nothing is stored. */
const GATE_CACHE_NO_STORE = 'private, no-store';

/**
 * Pages and data: the browser may keep them (so back, forward and prefetch stay fast) but must ask
 * again, which the gate answers with a 304 when nothing changed. `private` keeps shared caches out.
 */
const GATE_CACHE_REVALIDATE = 'private, no-cache';

/** Hashed build assets and media: the name changes when the bytes do. Private: a shared cache must not keep them. */
const GATE_CACHE_IMMUTABLE = 'private, max-age=31536000, immutable';

/** Headers of every response of the gate (the reasons are in docs/access-control.md). */
function gate_base_headers(): array
{
    return [
        // This content is for the people who signed in, never for a search engine.
        'X-Robots-Tag' => 'noindex, nofollow',
        // A private page's address must not leak to another site through a link or an image.
        'Referrer-Policy' => 'no-referrer',
        'X-Content-Type-Options' => 'nosniff',
        // The answer for a URL depends on the cookie, so a cache must key on it.
        'Vary' => 'Cookie',
        'X-Frame-Options' => 'DENY',
        'Cache-Control' => GATE_CACHE_NO_STORE,
        // LiteSpeed's own cache control (https://docs.litespeedtech.com/lscache/devguide/controls/):
        // the response of the gate depends on the cookie and must never be stored or served by the
        // host's page cache, whatever its default or its rules for this URL. This header overrules
        // the cache settings of the rewrite rules in .htaccess.
        'X-LiteSpeed-Cache-Control' => 'no-cache',
    ];
}

/**
 * @param array<string, string> $headers
 * @param list<string> $cookies Set-Cookie values
 */
function gate_response(int $status, array $headers = [], string $body = '', ?string $file = null, array $cookies = []): array
{
    return [
        'status' => $status,
        'headers' => $headers + gate_base_headers(),
        'cookies' => $cookies,
        'body' => $body,
        'file' => $file,
    ];
}

/** A plain-text response (errors). Never contains a path or anything from the request. */
function gate_text(int $status, string $text, array $headers = [], array $cookies = []): array
{
    return gate_response($status, ['Content-Type' => 'text/plain; charset=utf-8'] + $headers, $text . "\n", null, $cookies);
}

/**
 * A redirect. The target must be a path on this site ("/..." and not "//" or "/\"): even a
 * programming error elsewhere cannot make the gate redirect to another host.
 */
function gate_redirect(string $location, array $cookies = [], int $status = 303): array
{
    if (preg_match('#\A/(?![/\\\\])[^\x00-\x20\x7f\\\\]*\z#', $location) !== 1) {
        throw new RuntimeException('refusing to redirect to a location that is not a local path');
    }
    return gate_response($status, ['Location' => $location], '', null, $cookies);
}

/** The Set-Cookie value that starts a session. */
function gate_cookie_set(array $config, string $token): string
{
    return gate_cookie($config, $token, ['Max-Age=' . $config['session_seconds']]);
}

/** The Set-Cookie value that ends it: same name and attributes, empty, already expired. */
function gate_cookie_clear(array $config): string
{
    return gate_cookie($config, '', ['Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT']);
}

/**
 * The Set-Cookie value that starts a share: the share's id, which lives exactly as long as the
 * share. `Expires` is the share's expiry; `Max-Age` says the same in seconds from now, so a guest
 * device with a wrong clock still drops it when the share ends (a browser prefers Max-Age).
 */
function gate_share_cookie_set(array $config, string $id, int $expires, int $now): string
{
    return gate_cookie($config, $id, ['Max-Age=' . max(0, $expires - $now), 'Expires=' . gmdate('D, d M Y H:i:s', $expires) . ' GMT'], 'share_cookie_name');
}

/** The Set-Cookie value that ends a share cookie: same name and attributes, empty, already expired. */
function gate_share_cookie_clear(array $config): string
{
    return gate_cookie($config, '', ['Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'], 'share_cookie_name');
}

function gate_cookie(array $config, string $value, array $lifetime, string $nameKey = 'cookie_name'): string
{
    // Path=/ and no Domain (required by the __Host- prefix): the cookie belongs to this host only.
    // HttpOnly: a script on the page cannot read it. SameSite=Lax: it is not sent with a POST from
    // another site (so no login or logout CSRF by cookie), only with a top-level GET navigation.
    $parts = [$config[$nameKey] . '=' . $value, 'Path=/', ...$lifetime, 'HttpOnly', 'SameSite=Lax'];
    if ($config['cookie_secure']) {
        $parts[] = 'Secure';
    }
    return implode('; ', $parts);
}

/**
 * What a `Range` request header asks of a file of `$size` bytes: ['first' => int, 'last' => int] for one
 * satisfiable range, 'unsatisfiable' for a valid range outside the file (a 416), null to ignore the header and
 * send the whole file (which RFC 9110 allows for anything the server does not want to handle).
 *
 * Only `bytes=a-b`, `bytes=a-` and `bytes=-n` are understood. Several ranges, another unit, anything
 * malformed (including a first byte after the last) and any number too long to be a size are ignored.
 * `If-Range` is honoured by strong comparison with the response's ETag: when it is not exactly that ETag
 * (or the response has none, as private media has none) the whole file is sent.
 */
function gate_range(?string $range, ?string $ifRange, ?string $etag, int $size): array|string|null
{
    if ($range === null) {
        return null;
    }
    if ($ifRange !== null && ($etag === null || $ifRange !== $etag)) {
        return null;
    }
    if (preg_match('/\Abytes=([0-9]{0,15})-([0-9]{0,15})\z/i', trim($range, " \t"), $m) !== 1 || ($m[1] === '' && $m[2] === '')) {
        return null;
    }
    if ($m[1] === '') {
        // A suffix: the last n bytes (all of them when n is larger than the file).
        $suffix = (int) $m[2];
        if ($suffix === 0 || $size === 0) {
            return 'unsatisfiable';
        }
        return ['first' => max(0, $size - $suffix), 'last' => $size - 1];
    }
    $first = (int) $m[1];
    if ($m[2] !== '' && (int) $m[2] < $first) {
        return null;
    }
    if ($first >= $size) {
        return 'unsatisfiable';
    }
    return ['first' => $first, 'last' => $m[2] === '' ? $size - 1 : min((int) $m[2], $size - 1)];
}

/** Sends the bytes `$first` to `$last` (inclusive) of an open file, `GATE_STREAM_CHUNK` at a time, until done or the client leaves. */
function gate_stream_range($handle, int $first, int $last): void
{
    if (fseek($handle, $first) !== 0) {
        return;
    }
    $left = $last - $first + 1;
    while ($left > 0 && !feof($handle) && !connection_aborted()) {
        $chunk = fread($handle, min(GATE_STREAM_CHUNK, $left));
        if ($chunk === false || $chunk === '') {
            return;
        }
        $left -= strlen($chunk);
        echo $chunk;
        flush();
    }
}

/** Sends a response. `$headOnly`: the request was HEAD, so the headers (with the length) but no body. */
function gate_emit(array $response, bool $headOnly): void
{
    foreach ($response['headers'] as $name => $value) {
        gate_assert_header_safe((string) $name, (string) $value);
    }
    foreach ($response['cookies'] as $cookie) {
        gate_assert_header_safe('Set-Cookie', $cookie);
    }
    $file = $response['file'];
    $range = $response['range'] ?? null;
    $length = $file !== null ? filesize($file) : strlen($response['body']);
    if ($length === false) {
        throw new RuntimeException('file vanished');
    }
    $handle = null;
    if ($range !== null) {
        $length = $range[1] - $range[0] + 1;
        if (!$headOnly) {
            // Opened before any header is sent, so a file that vanished still becomes a clean 500.
            $handle = fopen((string) $file, 'rb');
            if ($handle === false) {
                throw new RuntimeException('file vanished');
            }
        }
    }
    $notModified = $response['status'] === 304;
    http_response_code($response['status']);
    foreach ($response['headers'] as $name => $value) {
        header($name . ': ' . $value, true);
    }
    foreach ($response['cookies'] as $cookie) {
        header('Set-Cookie: ' . $cookie, false);
    }
    if (!$notModified) {
        header('Content-Length: ' . $length, true);
    }
    if ($headOnly || $notModified) {
        return;
    }
    if ($file !== null) {
        // Nothing may sit between the file and the client (no buffer that holds a large photo in memory).
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        if ($handle !== null) {
            // A video can take longer than the default time limit on a slow connection.
            if (function_exists('set_time_limit')) {
                @set_time_limit(0);
            }
            ignore_user_abort(false);
            try {
                gate_stream_range($handle, $range[0], $range[1]);
            } finally {
                fclose($handle);
            }
            return;
        }
        readfile($file);
        return;
    }
    echo $response['body'];
}

/** A header with a line break in it would let a value become another header: never sent. */
function gate_assert_header_safe(string $name, string $value): void
{
    if (preg_match('/\A[A-Za-z0-9-]+\z/', $name) !== 1 || preg_match('/[\r\n\x00]/', $value) === 1) {
        throw new RuntimeException('unsafe header');
    }
}
