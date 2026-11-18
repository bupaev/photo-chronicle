<?php
declare(strict_types=1);

// The real time: the rate limiter's housekeeping compares it with the files' modification times.
define('NOW', time());

function post_login(array $gate, array $fields, array $extra = []): array
{
    return gate_handle($gate['config'], make_request('POST', '/login', $extra + ['origin' => TEST_ORIGIN, 'post' => $fields]), NOW);
}

function get(array $gate, string $uri, ?string $cookie = null, array $extra = []): array
{
    return gate_handle($gate['config'], make_request('GET', $uri, $extra + ['cookie' => $cookie]), NOW);
}

function signed_in(array $gate, string $login = 'alice', int|string $epoch = 1): string
{
    return token_for($gate['config'], $login, $epoch, NOW);
}

// ---- headers on every response ---------------------------------------------------------------

gate_test('handler: every response carries the protective headers', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    $responses = [
        get($gate, '/'), get($gate, '/', $cookie), get($gate, '/photo/secret-1/', $cookie), get($gate, '/nothing', $cookie),
        get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif', $cookie), get($gate, '/media/private/x.avif'),
        get($gate, '/_astro/full.111.js', $cookie), get($gate, '/..'), post_login($gate, ['login' => 'alice', 'password' => 'x']),
        gate_handle($gate['config'], make_request('POST', '/login'), NOW),
        gate_handle($gate['config'], make_request('DELETE', '/'), NOW),
    ];
    foreach ($responses as $i => $response) {
        $h = $response['headers'];
        assert_same('noindex, nofollow', $h['X-Robots-Tag'], "response $i");
        assert_same('no-referrer', $h['Referrer-Policy'], "response $i");
        assert_same('nosniff', $h['X-Content-Type-Options'], "response $i");
        assert_same('Cookie', $h['Vary'], "response $i");
        assert_true(isset($h['Cache-Control']), "response $i");
    }
});

gate_test('handler: cache headers by kind of content', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    // Pages and data: the browser may keep them but must ask again (so back and forward stay fast
    // with a 304); "private" keeps every shared cache out.
    assert_same('private, no-cache', get($gate, '/', $cookie)['headers']['Cache-Control']);
    assert_same('private, no-cache', get($gate, '/data/search.json', $cookie)['headers']['Cache-Control']);
    assert_same('private, no-cache', get($gate, '/photo/secret-1/', $cookie)['headers']['Cache-Control']);
    assert_same('private, max-age=31536000, immutable', get($gate, '/_astro/full.111.js', $cookie)['headers']['Cache-Control']);
    assert_same('private, max-age=31536000, immutable', get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif', $cookie)['headers']['Cache-Control']);
    assert_same('private, no-cache', get($gate, '/')['headers']['Cache-Control'], 'the public page served by the gate too');
    assert_same('text/html; charset=utf-8', get($gate, '/', $cookie)['headers']['Content-Type']);
    assert_same('application/json; charset=utf-8', get($gate, '/data/search.json', $cookie)['headers']['Content-Type']);
    assert_same('image/avif', get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif', $cookie)['headers']['Content-Type']);
});

gate_test('handler: every response tells the host cache not to store or serve it (LiteSpeed)', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    foreach ([get($gate, '/', $cookie), get($gate, '/'), get($gate, '/nope/', $cookie), get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif', $cookie),
              get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif'), get($gate, '/_astro/full.111.js', $cookie)] as $i => $response) {
        assert_same('no-cache', $response['headers']['X-LiteSpeed-Cache-Control'], "response $i");
        assert_same('Cookie', $response['headers']['Vary'], "response $i");
    }
});

gate_test('handler: pages carry an ETag and a matching If-None-Match gets a 304 without a body', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    $first = get($gate, '/', $cookie);
    $etag = $first['headers']['ETag'] ?? '';
    assert_true($etag !== '', 'an ETag');
    $again = get($gate, '/', $cookie, ['if_none_match' => $etag]);
    assert_same(304, $again['status']);
    assert_same('', body_of($again));
    assert_same('private, no-cache', $again['headers']['Cache-Control']);
    assert_same(200, get($gate, '/', $cookie, ['if_none_match' => '"other"'])['status']);
    assert_same(304, get($gate, '/', $cookie, ['if_none_match' => '"x", ' . $etag])['status']);
    // Never a 304 for a visitor without a session who sends a validator of a private page: the file is another one.
    assert_same(200, get($gate, '/', null, ['if_none_match' => $etag])['status']);
});

// ---- what a visitor gets ---------------------------------------------------------------------

gate_test('handler: a signed-in visitor gets the full site at the same URLs', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    assert_same('FULL HOME', body_of(get($gate, '/', $cookie)));
    assert_same('FULL SECRET PHOTO', body_of(get($gate, '/photo/secret-1/', $cookie)));
    assert_same('["secret-1","public-1"]', body_of(get($gate, '/data/search.json', $cookie)));
    assert_same('FULL JS', body_of(get($gate, '/_astro/full.111.js', $cookie)));
    assert_same('PRIVATE AVIF', body_of(get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif', $cookie)));
    // /photo/secret-1 -> /photo/secret-1/
    $redirect = get($gate, '/photo/secret-1', $cookie);
    assert_same(301, $redirect['status']);
    assert_same('/photo/secret-1/', $redirect['headers']['Location']);
});

gate_test('handler: no cookie, the public site, and never the private files', function () {
    $gate = make_gate();
    assert_same('PUBLIC HOME', body_of(get($gate, '/')));
    assert_same('["public-1"]', body_of(get($gate, '/data/search.json')));
    assert_same(404, get($gate, '/photo/secret-1/')['status']);
    assert_same(404, get($gate, '/_astro/full.111.js')['status']);
    $private = get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif');
    assert_same(404, $private['status']);
    assert_same("Not found\n", body_of($private), 'a plain 404 that says nothing about the file');
    assert_same('PUBLIC LOGIN', body_of(get($gate, '/login/')));
});

gate_test('handler: 404s use the 404.html of the build the visitor is in', function () {
    $gate = make_gate();
    $full = get($gate, '/nothing/', signed_in($gate));
    assert_same(404, $full['status']);
    assert_same('FULL 404', body_of($full));
    $public = get($gate, '/nothing/');
    assert_same(404, $public['status']);
    assert_same('PUBLIC 404', body_of($public));
});

gate_test('handler: private media: only media files, only for a session, only from its own folder', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    foreach ([
        '/media/private/2026/notes.txt',            // not a media type
        '/media/private/', '/media/private', '/media/private/2026/', '/media/private/2026',
        '/media/private/../../config.php', '/media/private/%2e%2e/config.php', '/media/private/..%2f..%2fconfig.php',
        '/media/private/2026/../../users.json', '/media/private/%252e%252e/users.json',
        '/media/private/2026/secret-1.w400.abcd1234.avif%00.png', '/media/private/2026%5c..%5c..%5cusers.json',
        '/media/private/missing.avif',
    ] as $uri) {
        assert_same(404, get($gate, $uri, $cookie)['status'], $uri);
        assert_same(404, get($gate, $uri)['status'], $uri . ' without a session');
    }
});

gate_test('handler: the gate, its config and the users file are never served, through any root', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    foreach (['/gate.php', '/.htaccess', '/config.php', '/users.json', '/../config.php', '/../users.json', '/%2e%2e/config.php', '/state/', '/gate/lib/handler.php'] as $uri) {
        foreach ([$cookie, null] as $c) {
            $response = get($gate, $uri, $c);
            assert_same(404, $response['status'], $uri);
            assert_true(!str_contains(body_of($response), '<?php'), $uri);
            assert_true(!str_contains(body_of($response), 'RewriteEngine'), $uri);
        }
    }
});

gate_test('handler: only GET and HEAD read the site', function () {
    $gate = make_gate();
    foreach (['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE'] as $method) {
        $response = gate_handle($gate['config'], make_request($method, '/', ['cookie' => signed_in($gate)]), NOW);
        assert_same(405, $response['status'], $method);
        assert_same('GET, HEAD', $response['headers']['Allow']);
    }
    assert_same(200, gate_handle($gate['config'], make_request('HEAD', '/', ['cookie' => signed_in($gate)]), NOW)['status']);
});

// ---- sessions ---------------------------------------------------------------------------------

gate_test('handler: a bad cookie is cleared and the visitor gets the public site', function () {
    $gate = make_gate();
    $good = signed_in($gate);
    [$payload, $signature] = explode('.', $good);
    $bad = [
        'tampered signature' => $payload . '.' . strrev($signature),
        'garbage' => 'not-a-token',
        'forged payload' => gate_b64url_encode(json_encode(['login' => 'alice', 'exp' => NOW + 9999, 'epoch' => ep(1)])) . '.' . $signature,
        'expired' => token_for($gate['config'], 'alice', 1, NOW, -10),
        'signed with another secret' => gate_token_issue('alice', ep(1), NOW + 100, str_repeat('k', 32)),
        'unknown user' => token_for($gate['config'], 'mallory', 1, NOW),
        'old epoch (revoked)' => token_for($gate['config'], 'alice', 0, NOW),
        'newer epoch than the user has' => token_for($gate['config'], 'alice', 2, NOW),
        'another user with the wrong epoch' => token_for($gate['config'], 'bob', 1, NOW),
    ];
    foreach ($bad as $why => $cookie) {
        $response = get($gate, '/', $cookie);
        assert_same('PUBLIC HOME', body_of($response), $why);
        assert_same(1, count($response['cookies']), $why);
        assert_true(str_starts_with($response['cookies'][0], '__Host-pc_session=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax; Secure'), $response['cookies'][0]);
        assert_same(404, get($gate, '/photo/secret-1/', $cookie)['status'], $why);
        assert_same(404, get($gate, '/media/private/2026/secret-1.w400.abcd1234.avif', $cookie)['status'], $why);
    }
    // And the control: the good one still works.
    assert_same('FULL HOME', body_of(get($gate, '/', $good)));
    assert_same([], get($gate, '/', $good)['cookies'], 'a valid session is left alone');
});

gate_test('handler: revoking (a new epoch in users.json) ends every session of that user at once', function () {
    $gate = make_gate();
    $cookie = signed_in($gate, 'alice', 1);
    assert_same('FULL HOME', body_of(get($gate, '/', $cookie)));
    $users = json_decode(file_get_contents($gate['config']['users_file']), true);
    $users['users']['alice']['epoch'] = ep(2);
    file_put_contents($gate['config']['users_file'], json_encode($users));
    assert_same('PUBLIC HOME', body_of(get($gate, '/', $cookie)));
    // Bob is unaffected, and a token under the new epoch works.
    assert_same('FULL HOME', body_of(get($gate, '/', signed_in($gate, 'bob', 4))));
    assert_same('FULL HOME', body_of(get($gate, '/', signed_in($gate, 'alice', 2))));
});

gate_test('handler: a removed user loses the session', function () {
    $gate = make_gate();
    $cookie = signed_in($gate, 'bob', 4);
    $users = json_decode(file_get_contents($gate['config']['users_file']), true);
    unset($users['users']['bob']);
    file_put_contents($gate['config']['users_file'], json_encode($users));
    assert_same('PUBLIC HOME', body_of(get($gate, '/', $cookie)));
});

gate_test('handler: stale public assets are still served to a signed-in visitor', function () {
    $gate = make_gate();
    assert_same('PUBLIC JS', body_of(get($gate, '/_astro/public.222.js', signed_in($gate))));
    // The fallback is for assets only: a public page is not a way round the full site.
    assert_same(404, get($gate, '/photo/public-1/', signed_in($gate))['status']);
});

gate_test('handler: a signed-in visitor at the login page is sent on, safely', function () {
    $gate = make_gate();
    $cookie = signed_in($gate);
    $cases = [[null, '/'], ['/albums/', '/albums/'], ['//evil.example', '/'], ['https://evil.example', '/'], ['/login/', '/'], [['x'], '/']];
    foreach ($cases as [$next, $expected]) {
        $response = get($gate, '/login/', $cookie, ['query' => $next === null ? [] : ['next' => $next]]);
        assert_same(303, $response['status']);
        assert_same($expected, $response['headers']['Location']);
    }
});

// ---- login ------------------------------------------------------------------------------------

gate_test('login: success sets the session cookie and redirects to next', function () {
    $gate = make_gate();
    $response = post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery', 'next' => '/albums/?x=1']);
    assert_same(303, $response['status']);
    assert_same('/albums/?x=1', $response['headers']['Location']);
    assert_same('private, no-store', $response['headers']['Cache-Control']);
    assert_same(1, count($response['cookies']));
    $cookie = $response['cookies'][0];
    $token = cookie_value($response);
    assert_same('__Host-pc_session=' . $token . '; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure', $cookie);
    assert_true(!str_contains($cookie, 'Domain'), 'no Domain: required by __Host-');
    $payload = gate_token_verify($token, $gate['config']['secret'], NOW);
    assert_same(['login' => 'alice', 'exp' => NOW + 30 * 86400, 'epoch' => ep(1)], $payload);
    // And it opens the full site.
    assert_same('FULL HOME', body_of(get($gate, '/', $token)));
});

gate_test('login: the login is case- and space-insensitive, the password is not', function () {
    $gate = make_gate();
    assert_true(cookie_value(post_login($gate, ['login' => '  Alice ', 'password' => 'correct horse battery'])) !== null);
    assert_true(cookie_value(post_login($gate, ['login' => 'alice', 'password' => 'Correct horse battery'])) === null);
    assert_true(cookie_value(post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery '])) === null);
});

gate_test('login: failure redirects to the form with an error, keeps next, sets no cookie', function () {
    $gate = make_gate();
    $response = post_login($gate, ['login' => 'alice', 'password' => 'wrong', 'next' => '/albums/']);
    assert_same(303, $response['status']);
    assert_same('/login/?error=1&next=%2Falbums%2F', $response['headers']['Location']);
    assert_same([], $response['cookies']);
    assert_same('/login/?error=1', post_login($gate, ['login' => 'alice', 'password' => 'wrong'])['headers']['Location']);
});

gate_test('login: a wrong password, an unknown login and a malformed one look exactly alike', function () {
    $gate = make_gate();
    $wrong = post_login($gate, ['login' => 'alice', 'password' => 'nope nope nope'], ['ip' => '198.51.100.1']);
    foreach ([
        ['login' => 'nobody', 'password' => 'nope nope nope'],
        ['login' => '', 'password' => ''],
        ['login' => 'a b/../c', 'password' => 'x'],
        ['login' => ['alice'], 'password' => ['x']],
        ['login' => 'alice', 'password' => str_repeat('p', 5000)],
        ['login' => str_repeat('a', 500), 'password' => 'x'],
        ['password' => 'x'],
        [],
    ] as $i => $fields) {
        // Empty logins share one counter; start each case from a clean state so only the answer is compared.
        array_map('unlink', glob($gate['config']['state_dir'] . '/rl-*') ?: []);
        $response = post_login($gate, $fields, ['ip' => '198.51.100.' . (10 + $i)]);
        assert_same($wrong['status'], $response['status'], json_encode($fields));
        assert_same($wrong['headers'], $response['headers'], json_encode($fields));
        assert_same([], $response['cookies']);
    }
});

gate_test('login: an overlong password is never accepted, even if its prefix is right', function () {
    $gate = make_gate();
    $response = post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery' . str_repeat(' ', 2000)]);
    assert_same([], $response['cookies']);
});

gate_test('login: next is validated on success (open redirects land on /)', function () {
    $gate = make_gate();
    foreach (['//evil.example', '/\\evil.example', 'https://evil.example', '/%2F%2Fevil.example', 'javascript:alert(1)', "/x\r\nSet-Cookie: a=b", '/login/', '', null] as $i => $next) {
        $response = post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery', 'next' => $next], ['ip' => '198.51.100.' . $i]);
        assert_same('/', $response['headers']['Location'], json_encode($next));
        assert_same(303, $response['status']);
    }
});

gate_test('login: needs the right Origin (login CSRF)', function () {
    $gate = make_gate();
    $fields = ['login' => 'alice', 'password' => 'correct horse battery'];
    $refused = [
        'no origin, no fetch metadata' => [],
        'foreign origin' => ['origin' => 'https://evil.example'],
        'null origin' => ['origin' => 'null'],
        'http instead of https' => ['origin' => 'http://photo.example.test'],
        'trailing slash' => ['origin' => TEST_ORIGIN . '/'],
        'longer host' => ['origin' => TEST_ORIGIN . '.evil.example'],
        'subdomain' => ['origin' => 'https://x.photo.example.test'],
        'other case' => ['origin' => 'https://PHOTO.example.test'],
        'empty origin' => ['origin' => ''],
        'cross-site without origin' => ['origin' => null, 'sec_fetch_site' => 'cross-site'],
        'same-site without origin' => ['origin' => null, 'sec_fetch_site' => 'same-site'],
        'none without origin' => ['origin' => null, 'sec_fetch_site' => 'none'],
        'foreign origin, claims same-origin' => ['origin' => 'https://evil.example', 'sec_fetch_site' => 'same-origin'],
    ];
    foreach ($refused as $why => $extra) {
        $response = gate_handle($gate['config'], make_request('POST', '/login', ['post' => $fields] + $extra), NOW);
        assert_same(403, $response['status'], $why);
        assert_same([], $response['cookies'], $why);
    }
    // Origin "null" is what the browser sends from our own no-referrer pages: only with same-origin.
    foreach (['same-site', 'cross-site', 'none', null] as $site) {
        $response = gate_handle($gate['config'], make_request('POST', '/login', ['post' => $fields, 'origin' => 'null', 'sec_fetch_site' => $site]), NOW);
        assert_same(403, $response['status'], 'Origin null, Sec-Fetch-Site ' . json_encode($site));
    }
    $fromOwnPage = gate_handle($gate['config'], make_request('POST', '/login', ['post' => $fields, 'origin' => 'null', 'sec_fetch_site' => 'same-origin']), NOW);
    assert_same(303, $fromOwnPage['status'], 'a same-origin form of a no-referrer page');
    assert_true(cookie_value($fromOwnPage) !== null);
    // Accepted: the configured origin, or no Origin but the browser says same-origin.
    assert_same(303, gate_handle($gate['config'], make_request('POST', '/login', ['post' => $fields, 'origin' => TEST_ORIGIN]), NOW)['status']);
    $viaFetch = gate_handle($gate['config'], make_request('POST', '/login', ['post' => $fields, 'origin' => null, 'sec_fetch_site' => 'same-origin']), NOW);
    assert_true(cookie_value($viaFetch) !== null);
});

gate_test('login: a refused Origin is not counted as a failed login and does not reach the password', function () {
    $gate = make_gate();
    for ($i = 0; $i < 10; $i++) {
        gate_handle($gate['config'], make_request('POST', '/login', ['post' => ['login' => 'alice', 'password' => 'x'], 'origin' => 'https://evil.example']), NOW);
    }
    assert_same([], glob($gate['config']['state_dir'] . '/*') ?: [], 'a foreign page cannot lock the owner out');
});

gate_test('login: GET and HEAD go to the form, other methods are refused', function () {
    $gate = make_gate();
    foreach (['GET', 'HEAD'] as $method) {
        $response = gate_handle($gate['config'], make_request($method, '/login'), NOW);
        assert_same(303, $response['status']);
        assert_same('/login/', $response['headers']['Location']);
    }
    foreach (['PUT', 'DELETE', 'PATCH'] as $method) {
        assert_same(405, gate_handle($gate['config'], make_request($method, '/login', ['origin' => TEST_ORIGIN]), NOW)['status']);
    }
});

// ---- rate limit -------------------------------------------------------------------------------

function login_at(array $gate, string $login, string $password, int $now, string $ip = '203.0.113.7'): array
{
    return gate_handle($gate['config'], make_request('POST', '/login', ['origin' => TEST_ORIGIN, 'ip' => $ip, 'post' => ['login' => $login, 'password' => $password]]), $now);
}

gate_test('login: a login that keeps failing waits between attempts, even for the right password, and is never locked out', function () {
    $gate = make_gate();
    $right = 'correct horse battery';
    for ($i = 0; $i < 3; $i++) {
        // A different address each time: this is the per-login delay, not the address limit.
        assert_same(303, login_at($gate, 'alice', 'wrong wrong', NOW + $i, '198.51.100.' . $i)['status'], "attempt $i");
    }
    $waiting = login_at($gate, 'alice', $right, NOW + 2, '198.51.100.99');
    assert_same(429, $waiting['status']);
    assert_same('2', $waiting['headers']['Retry-After']);
    assert_same([], $waiting['cookies']);
    assert_true(str_contains($waiting['body'], '2 seconds'));
    // Another login is not affected.
    assert_true(cookie_value(login_at($gate, 'bob', 'another long password', NOW + 2, '198.51.100.98')) !== null);
    // After the wait the right password works: no absolute lock.
    assert_true(cookie_value(login_at($gate, 'alice', $right, NOW + 4, '198.51.100.97')) !== null);
});

gate_test('login: however many failures, the owner gets in after at most 30 seconds from his own address', function () {
    $gate = make_gate();
    $now = NOW;
    // An attacker from many addresses keeps the login failing.
    for ($i = 0; $i < 40; $i++) {
        login_at($gate, 'alice', 'x', $now, '198.51.100.' . ($i % 200));
        $now += 30;
    }
    $ok = login_at($gate, 'alice', 'correct horse battery', $now + 30, '192.0.2.55');
    assert_same(303, $ok['status']);
    assert_true(cookie_value($ok) !== null, 'the owner is in');
});

gate_test('login: five failures throttle the address, whatever logins it tries', function () {
    $gate = make_gate();
    for ($i = 0; $i < 5; $i++) {
        assert_same(303, post_login($gate, ['login' => 'user' . $i, 'password' => 'x'])['status'], "attempt $i");
    }
    $locked = post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery']);
    assert_same(429, $locked['status']);
    assert_true((int) $locked['headers']['Retry-After'] > 0);
    // Another address is fine.
    assert_true(cookie_value(post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery'], ['ip' => '198.51.100.50'])) !== null);
});

gate_test('login: the address throttle ends when the window has passed', function () {
    $gate = make_gate();
    for ($i = 0; $i < 5; $i++) {
        login_at($gate, 'user' . $i, 'x', NOW + $i);
    }
    assert_same(429, login_at($gate, 'alice', 'correct horse battery', NOW + 10)['status']);
    $later = login_at($gate, 'alice', 'correct horse battery', NOW + 900);
    assert_same(303, $later['status']);
    assert_true(cookie_value($later) !== null, 'the first failure left the window');
});

gate_test('login: a success clears the login counter but not the address counter', function () {
    $gate = make_gate();
    $ok = ['login' => 'alice', 'password' => 'correct horse battery'];
    for ($i = 0; $i < 2; $i++) {
        post_login($gate, ['login' => 'alice', 'password' => 'x'], ['ip' => '198.51.100.' . $i]);
    }
    assert_true(cookie_value(post_login($gate, $ok, ['ip' => '198.51.100.70'])) !== null);
    for ($i = 0; $i < 2; $i++) {
        assert_same(303, post_login($gate, ['login' => 'alice', 'password' => 'x'], ['ip' => '198.51.100.' . (10 + $i)])['status']);
    }
    assert_true(cookie_value(post_login($gate, $ok, ['ip' => '198.51.100.80'])) !== null, 'the login is clean again');

    // The address counter survives a success of its own: 4 failures, a success, then one more is the 5th.
    $gate = make_gate();
    for ($i = 0; $i < 4; $i++) {
        post_login($gate, ['login' => 'guess' . $i, 'password' => 'x']);
    }
    assert_true(cookie_value(post_login($gate, $ok)) !== null, 'the fifth attempt is a success');
    post_login($gate, ['login' => 'guess9', 'password' => 'x']);
    assert_same(429, post_login($gate, $ok)['status'], 'the success did not reset the address');
});

gate_test('login: a refused attempt is not counted again and never sets a cookie', function () {
    $gate = make_gate();
    for ($i = 0; $i < 3; $i++) {
        login_at($gate, 'alice', 'x', NOW, '198.51.100.' . $i);
    }
    foreach (['correct horse battery', 'x'] as $password) {
        $response = login_at($gate, 'alice', $password, NOW, '198.51.100.60');
        assert_same(429, $response['status']);
        assert_same([], $response['cookies']);
    }
    $times = json_decode((string) file_get_contents(gate_rl_file($gate['config']['state_dir'], 'login', 'alice')), true);
    assert_same(3, count($times));
});

gate_test('login: a full state folder answers 503 with Retry-After instead of guessing', function () {
    $gate = make_gate(['max_state_files' => 100]);
    @mkdir($gate['config']['state_dir'], 0700, true);
    for ($i = 0; $i < 100; $i++) {
        touch($gate['config']['state_dir'] . '/rl-login-' . hash('sha256', "x$i") . '.json');
    }
    $response = post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery']);
    assert_same(503, $response['status']);
    assert_same('60', $response['headers']['Retry-After']);
    assert_same([], $response['cookies']);
});

gate_test('login: an unusable state folder is an error, not an open door', function () {
    $gate = make_gate(['state_dir' => '/proc/definitely/not/writable']);
    $threw = false;
    try {
        post_login($gate, ['login' => 'alice', 'password' => 'correct horse battery']);
    } catch (RuntimeException $e) {
        $threw = true;
    }
    assert_true($threw);
});

gate_test('login: the client address is REMOTE_ADDR unless a trusted proxy sets the configured header (its last entry)', function () {
    $plain = make_gate()['config'];
    $server = ['REMOTE_ADDR' => '203.0.113.9', 'HTTP_X_FORWARDED_FOR' => '198.51.100.1'];
    assert_same('203.0.113.9', gate_client_ip($plain, $server), 'a spoofable header is ignored by default');
    $proxied = ['client_ip_header' => 'HTTP_X_FORWARDED_FOR', 'trusted_proxies' => ['203.0.113.9', '::1']] + $plain;
    assert_same('198.51.100.1', gate_client_ip($proxied, $server));
    // The entries before the last are what the visitor sent: only the one the proxy appended counts.
    assert_same('10.0.0.1', gate_client_ip($proxied, ['HTTP_X_FORWARDED_FOR' => '198.51.100.1, 10.0.0.1', 'REMOTE_ADDR' => '203.0.113.9']));
    assert_same('203.0.113.9', gate_client_ip($proxied, ['HTTP_X_FORWARDED_FOR' => 'garbage', 'REMOTE_ADDR' => '203.0.113.9']));
    assert_same('203.0.113.9', gate_client_ip($proxied, ['REMOTE_ADDR' => '203.0.113.9']));
    // Not from a trusted proxy: the header is just something the visitor sent.
    assert_same('203.0.113.77', gate_client_ip($proxied, ['HTTP_X_FORWARDED_FOR' => '198.51.100.1', 'REMOTE_ADDR' => '203.0.113.77']));
    assert_same('198.51.100.5', gate_client_ip($proxied, ['HTTP_X_FORWARDED_FOR' => '198.51.100.5', 'REMOTE_ADDR' => '0:0:0:0:0:0:0:1']));
});

// ---- logout -----------------------------------------------------------------------------------

gate_test('logout: POST with the right Origin clears the cookie and goes home', function () {
    $gate = make_gate();
    $response = gate_handle($gate['config'], make_request('POST', '/logout', ['origin' => TEST_ORIGIN, 'cookie' => signed_in($gate)]), NOW);
    assert_same(303, $response['status']);
    assert_same('/', $response['headers']['Location']);
    assert_same(['__Host-pc_session=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax; Secure'], $response['cookies']);
});

gate_test('logout: a foreign Origin is refused and a GET does not sign anyone out', function () {
    $gate = make_gate();
    foreach ([[], ['origin' => 'https://evil.example'], ['origin' => 'null']] as $extra) {
        $response = gate_handle($gate['config'], make_request('POST', '/logout', $extra + ['cookie' => signed_in($gate)]), NOW);
        assert_same(403, $response['status']);
        assert_same([], $response['cookies']);
    }
    $get = gate_handle($gate['config'], make_request('GET', '/logout', ['cookie' => signed_in($gate)]), NOW);
    assert_same(303, $get['status']);
    assert_same([], $get['cookies']);
});

// ---- the response layer -----------------------------------------------------------------------

gate_test('http: a redirect can only point to a local path', function () {
    foreach (['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:x', '', "/a\r\nX: y", "/a b", "/a\0"] as $location) {
        $threw = false;
        try {
            gate_redirect($location);
        } catch (RuntimeException $e) {
            $threw = true;
        }
        assert_true($threw, json_encode($location));
    }
    assert_same('/a/b/?x=1', gate_redirect('/a/b/?x=1')['headers']['Location']);
});

gate_test('http: a header value with a line break is never emitted', function () {
    foreach ([["X-A", "v\r\nSet-Cookie: x=1"], ["X-A", "v\nw"], ["X A", 'v'], ["X-A\r\nB", 'v'], ["", 'v']] as [$name, $value]) {
        $threw = false;
        try {
            gate_assert_header_safe($name, $value);
        } catch (RuntimeException $e) {
            $threw = true;
        }
        assert_true($threw, json_encode([$name, $value]));
    }
    gate_assert_header_safe('Cache-Control', 'private, no-store');
});

gate_test('http: SVG files get a sandboxing CSP', function () {
    $gate = make_gate();
    file_put_contents($gate['public'] . '/favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    $response = get($gate, '/favicon.svg');
    assert_same(200, $response['status']);
    assert_true(str_contains($response['headers']['Content-Security-Policy'], 'sandbox'));
});
