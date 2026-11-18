<?php
declare(strict_types=1);

/*
 * The gate: decides what one request gets. Reached only for the requests .htaccess routes here
 * (gate/htaccess): POST /login, POST /logout, /media/private/..., and every request that carries
 * the session cookie except public media and the favicon.
 *
 * gate_handle() is pure over its inputs (the configuration, the request as an array, the time) and
 * returns a response array, so tests run it without a web server. gate_run() is the thin shell
 * around it that reads PHP's globals and sends the answer.
 */

/** Entry point, called by gate.php (or by the local dev router). */
function gate_run(string $privateDir, string $publicDir): void
{
    // Errors go to the log, never into a response; a stray warning would also break the headers.
    ini_set('display_errors', '0');
    error_reporting(E_ALL);
    $headOnly = ($_SERVER['REQUEST_METHOD'] ?? '') === 'HEAD';
    try {
        $config = gate_load_config($privateDir, $publicDir);
        $response = gate_handle($config, gate_request_from_globals($config), time());
    } catch (Throwable $error) {
        // Class and message only: none of them contains a password, the secret or a token.
        error_log('[chronicle-gate] ' . get_class($error) . ': ' . $error->getMessage());
        $response = gate_text(500, 'Server error');
    }
    try {
        gate_emit($response, $headOnly);
    } catch (Throwable $error) {
        error_log('[chronicle-gate] ' . get_class($error) . ': ' . $error->getMessage());
        if (!headers_sent()) {
            gate_emit(gate_text(500, 'Server error'), $headOnly);
        }
    }
}

/** The parts of the request the gate looks at. */
function gate_request_from_globals(array $config): array
{
    $cookie = $_COOKIE[$config['cookie_name']] ?? null;
    return [
        'method' => strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')),
        // REQUEST_URI is the URL the client asked for, not the rewritten one.
        'uri' => (string) ($_SERVER['REQUEST_URI'] ?? '/'),
        'query' => $_GET,
        'post' => $_POST,
        'origin' => isset($_SERVER['HTTP_ORIGIN']) ? (string) $_SERVER['HTTP_ORIGIN'] : null,
        'sec_fetch_site' => isset($_SERVER['HTTP_SEC_FETCH_SITE']) ? (string) $_SERVER['HTTP_SEC_FETCH_SITE'] : null,
        'cookie' => is_string($cookie) ? $cookie : null,
        'if_none_match' => isset($_SERVER['HTTP_IF_NONE_MATCH']) ? (string) $_SERVER['HTTP_IF_NONE_MATCH'] : null,
        'ip' => gate_client_ip($config, $_SERVER),
    ];
}

/**
 * The client's address: REMOTE_ADDR, which the visitor cannot choose. Only when the config names a
 * header (`client_ip_header`) AND REMOTE_ADDR is one of the configured `trusted_proxies` is that header
 * read instead, and then its LAST entry: the one the trusted proxy itself appended (earlier entries
 * are whatever the visitor sent). It must be a valid address, otherwise REMOTE_ADDR stays.
 */
function gate_client_ip(array $config, array $server): string
{
    $remote = (string) ($server['REMOTE_ADDR'] ?? '');
    $header = $config['client_ip_header'];
    if ($header !== null && isset($server[$header]) && is_string($server[$header]) && gate_ip_listed($remote, $config['trusted_proxies'])) {
        $parts = explode(',', $server[$header]);
        $candidate = trim($parts[count($parts) - 1]);
        if (filter_var($candidate, FILTER_VALIDATE_IP) !== false) {
            return $candidate;
        }
    }
    return $remote;
}

/** Whether `$ip` is one of `$list`, comparing the packed addresses (so '::1' and '0:0:0:0:0:0:0:1' are one). */
function gate_ip_listed(string $ip, array $list): bool
{
    $packed = @inet_pton($ip);
    if ($packed === false) {
        return false;
    }
    foreach ($list as $candidate) {
        if (@inet_pton((string) $candidate) === $packed) {
            return true;
        }
    }
    return false;
}

/**
 * @param array<string, mixed> $config from gate_load_config()
 * @param array<string, mixed> $request see gate_request_from_globals()
 * @return array<string, mixed> a response, see http.php
 */
function gate_handle(array $config, array $request, int $now): array
{
    $path = gate_raw_path($request['uri']);
    if ($path === '/login') {
        return gate_login($config, $request, $now);
    }
    if ($path === '/logout') {
        return gate_logout($config, $request);
    }
    return gate_site($config, $request, $now);
}

/**
 * Whether a state-changing request really comes from this site. The browser sets `Origin` on every
 * POST and a page cannot forge it; if it is there it must be exactly the configured origin.
 *
 * Two cases have no usable `Origin`, and then the browser's `Sec-Fetch-Site` decides, which only
 * the browser can set: the header is missing (some older browsers), or it is the string "null".
 * The second is not rare: a page served with `Referrer-Policy: no-referrer`, as every page of the
 * gate is, makes the browser send `Origin: null` with its own same-origin forms (found by the end-
 * to-end test of the Sign out button). The request is accepted only if `Sec-Fetch-Site` says
 * `same-origin`; a sandboxed frame or a page on another site, which also send `Origin: null`, are
 * `cross-site` and refused. This is what stops login CSRF: a page elsewhere that signs the visitor
 * in as someone else.
 */
function gate_origin_ok(array $config, array $request): bool
{
    $origin = $request['origin'];
    if ($origin !== null && $origin !== 'null') {
        return hash_equals($config['site_origin'], $origin);
    }
    return $request['sec_fetch_site'] === 'same-origin';
}

/** The login a valid session cookie belongs to, or null. */
function gate_session_login(array $config, array $users, ?string $cookie, int $now): ?string
{
    if ($cookie === null) {
        return null;
    }
    $payload = gate_token_verify($cookie, $config['secret'], $now);
    if ($payload === null) {
        return null;
    }
    $user = $users[$payload['login']] ?? null;
    // A removed user, or a token from before the last revocation (a different epoch), is no session.
    if ($user === null || !hash_equals($user['epoch'], $payload['epoch'])) {
        return null;
    }
    return $payload['login'];
}

function gate_login(array $config, array $request, int $now): array
{
    $method = $request['method'];
    if ($method === 'GET' || $method === 'HEAD') {
        return gate_redirect('/login/');
    }
    if ($method !== 'POST') {
        return gate_text(405, 'Method not allowed', ['Allow' => 'GET, HEAD, POST']);
    }
    if (!gate_origin_ok($config, $request)) {
        return gate_text(403, 'Forbidden');
    }

    $post = $request['post'];
    $rawLogin = is_string($post['login'] ?? null) ? $post['login'] : '';
    $password = is_string($post['password'] ?? null) ? $post['password'] : '';
    // Only ASCII logins exist, so lowercasing (and trimming) here is the whole normalisation.
    $login = strtolower(trim(substr($rawLogin, 0, 128)));
    $next = gate_safe_next($post['next'] ?? '/');

    $state = $config['state_dir'];
    $ipKey = gate_rl_ip_key($request['ip']);
    // The admission check is made BEFORE the password is looked at, and its locks are held until the
    // failure is recorded: a blocked source or login cannot be guessed at, a correct password does
    // not unlock it early, and two requests at once cannot both be admitted on the same count.
    try {
        $admission = gate_rl_begin($state, [['ip', $ipKey], ['login', $login]], $now, $config['max_failures'], $config['window_seconds'], $config['max_state_files']);
    } catch (GateUnavailable $unavailable) {
        return gate_unavailable($unavailable->retryAfter);
    }
    $guard = $admission['guard'];
    try {
        if ($admission['retry'] > 0) {
            return gate_too_many($admission['retry']);
        }

        $users = gate_load_users($config['users_file']);
        $user = preg_match(GATE_LOGIN_PATTERN, $login) === 1 ? ($users[$login] ?? null) : null;
        // Always one Argon2 verification, against the dummy hash for an unknown login, so that "no such
        // login" and "wrong password" take the same time. A password that is too long is not verified
        // at all (it cannot be right) but the work is still done, against the dummy.
        $tooLong = strlen($password) > GATE_PASSWORD_MAX_LENGTH;
        $verified = gate_verify_password($tooLong ? '' : $password, $user['hash'] ?? GATE_DUMMY_HASH);
        $ok = $user !== null && $verified && !$tooLong;

        if (!$ok) {
            gate_rl_fail($guard, $now, $config['window_seconds']);
            // The same answer for every kind of failure.
            $target = '/login/?error=1' . ($next !== '/' ? '&next=' . rawurlencode($next) : '');
            return gate_redirect($target);
        }

        // Only this login's counter is cleared, never the address's: someone with one valid account
        // must not be able to reset the count of their guesses at the others.
        gate_rl_succeed($guard, 'login');
    } finally {
        gate_rl_end($guard);
    }
    $token = gate_token_issue($login, $user['epoch'], $now + $config['session_seconds'], $config['secret']);
    return gate_redirect($next, [gate_cookie_set($config, $token)]);
}

/** HTTP 429 with the time to wait in the header and in words. */
function gate_too_many(int $retryAfter): array
{
    $wait = $retryAfter >= 120 ? (int) ceil($retryAfter / 60) . ' minutes' : $retryAfter . ' second' . ($retryAfter === 1 ? '' : 's');
    $body = '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">'
        . '<title>Too many attempts</title><p>Too many failed attempts. Try again in ' . $wait . '.</p>';
    return gate_response(429, ['Content-Type' => 'text/html; charset=utf-8', 'Retry-After' => (string) $retryAfter], $body);
}

/** HTTP 503: the gate's state is busy or full; nothing was decided about the password. */
function gate_unavailable(int $retryAfter): array
{
    return gate_text(503, 'Try again shortly', ['Retry-After' => (string) $retryAfter]);
}

function gate_logout(array $config, array $request): array
{
    $method = $request['method'];
    // A GET must not sign anyone out (an <img> on another site could): it just goes home.
    if ($method === 'GET' || $method === 'HEAD') {
        return gate_redirect('/');
    }
    if ($method !== 'POST') {
        return gate_text(405, 'Method not allowed', ['Allow' => 'GET, HEAD, POST']);
    }
    if (!gate_origin_ok($config, $request)) {
        return gate_text(403, 'Forbidden');
    }
    // Clears the cookie in this browser. The token itself stays valid until it expires (it is
    // stateless); `pnpm users revoke` is what ends every session of a user.
    return gate_redirect('/', [gate_cookie_clear($config)]);
}

/** Pages, data, assets and private media: GET and HEAD only. */
function gate_site(array $config, array $request, int $now): array
{
    if ($request['method'] !== 'GET' && $request['method'] !== 'HEAD') {
        return gate_text(405, 'Method not allowed', ['Allow' => 'GET, HEAD']);
    }

    $cookie = $request['cookie'];
    $login = null;
    if ($cookie !== null) {
        $login = gate_session_login($config, gate_load_users($config['users_file']), $cookie, $now);
    }
    // A cookie that is not a valid session (forged, expired, revoked, user removed) is cleared and
    // the visitor gets the PUBLIC site: the same as having none. Never the full one.
    $cookies = ($cookie !== null && $login === null) ? [gate_cookie_clear($config)] : [];

    $parsed = gate_parse_path($request['uri']);
    if ($parsed === null) {
        return gate_text(404, 'Not found', [], $cookies);
    }
    $segments = $parsed['segments'];

    if (count($segments) >= 2 && $segments[0] === 'media' && $segments[1] === 'private') {
        if ($login === null) {
            // 404, not 401 or 403: nothing says that such a file exists.
            return gate_text(404, 'Not found', [], $cookies);
        }
        $rest = ['segments' => array_slice($segments, 2), 'trailing' => $parsed['trailing']];
        $found = gate_resolve_file($config['private_media_dir'], $rest, GATE_MEDIA_TYPES, false);
        return $found['kind'] === 'file'
            ? gate_file($found, true, $cookies)
            : gate_text(404, 'Not found', [], $cookies);
    }

    // A signed-in visitor has no use for the login page: back to where they were going.
    if ($login !== null && $segments === ['login'] && $parsed['trailing']) {
        return gate_redirect(gate_safe_next($request['query']['next'] ?? '/'));
    }

    $root = $login !== null ? $config['site_dir'] : $config['public_dir'];
    $found = gate_resolve_file($root, $parsed, GATE_SITE_TYPES, true);
    if ($found['kind'] === 'notfound' && $login !== null && $segments !== [] && $segments[0] === '_astro') {
        // A page of the public site that was cached before signing in names the public build's
        // assets; they are public, so serve them rather than leave that page broken.
        $found = gate_resolve_file($config['public_dir'], $parsed, GATE_SITE_TYPES, true);
        $root = $config['public_dir'];
    }
    if ($found['kind'] === 'redirect') {
        return gate_redirect($found['location'], $cookies, 301);
    }
    if ($found['kind'] === 'file') {
        $immutable = $segments !== [] && ($segments[0] === '_astro' || $segments[0] === 'media');
        return gate_file($found, $immutable, $cookies, $request['if_none_match'] ?? null);
    }
    return gate_not_found_page($root, $cookies);
}

/**
 * A 200 for a file found by gate_resolve_file(), or a 304 when the browser's validator still matches.
 * Hashed assets and media are immutable; pages and data revalidate (see GATE_CACHE_REVALIDATE).
 */
function gate_file(array $found, bool $immutable, array $cookies, ?string $ifNoneMatch = null): array
{
    $headers = [
        'Content-Type' => $found['type'],
        'Cache-Control' => $immutable ? GATE_CACHE_IMMUTABLE : GATE_CACHE_REVALIDATE,
    ];
    if (!$immutable) {
        // A weak validator from the real path, the size and the time: another file (the public copy
        // of the same URL) never has the same one.
        $etag = gate_etag($found['file']);
        if ($etag !== null) {
            $headers['ETag'] = $etag;
            if ($ifNoneMatch !== null && gate_etag_matches($ifNoneMatch, $etag)) {
                return gate_response(304, ['Cache-Control' => $headers['Cache-Control'], 'ETag' => $etag], '', null, $cookies);
            }
        }
    }
    if ($found['extension'] === 'svg') {
        // An SVG opened directly is a document that may run script: allow none.
        $headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    }
    return gate_response(200, $headers, '', $found['file'], $cookies);
}

function gate_etag(string $file): ?string
{
    $size = @filesize($file);
    $time = @filemtime($file);
    if ($size === false || $time === false) {
        return null;
    }
    return 'W/"' . substr(sha1($file), 0, 8) . '-' . dechex($time) . '-' . dechex($size) . '"';
}

/** Whether an If-None-Match header (a list of validators, or `*`) names `$etag` (weak comparison). */
function gate_etag_matches(string $header, string $etag): bool
{
    foreach (explode(',', $header) as $candidate) {
        $candidate = trim($candidate);
        if ($candidate === '*' || $candidate === $etag || 'W/' . $candidate === $etag) {
            return true;
        }
    }
    return false;
}

/** The build's own 404.html (with status 404) if it has one, plain text otherwise. */
function gate_not_found_page(string $root, array $cookies): array
{
    $rootReal = realpath($root);
    $page = $rootReal === false ? null : gate_confine($rootReal, '404.html', GATE_SITE_TYPES);
    if ($page === null) {
        return gate_text(404, 'Not found', [], $cookies);
    }
    return gate_response(404, ['Content-Type' => $page['type']], '', $page['file'], $cookies);
}
