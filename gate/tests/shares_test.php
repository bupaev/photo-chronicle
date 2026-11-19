<?php
declare(strict_types=1);

/*
 * Share links: GET /s/<id> and the share cookie. Every hostile case of the design is a row in a table
 * here (docs/access-control.md, "Share links"). The fixtures are the make_gate() folders with a few
 * shares added: SHARE_A (valid for the whole run), SHARE_B (another one), SHARE_OLD (expired).
 */

const SHARE_A = 'sA1B2c3D4e5F6g7H8i9J0A';
const SHARE_B = 'tB1C2d3E4f5G6h7I8j9K0Q';
const SHARE_OLD = 'uC1D2e3F4g5H6i7J8k9L0g';
const SHARE_ALLOWED_MEDIA = '2026/shared-1.w400.abcd1234.avif';
const SHARE_OTHER_MEDIA = '2026/other-1.w400.abcd1234.avif';

/** One record as the CLI writes it. */
function share_record(string $id, int $expires, string $path = '/album/shared/'): array
{
    return ['id' => $id, 'kind' => 'album', 'target' => 'shared', 'path' => $path, 'created' => NOW - 100, 'expires' => $expires];
}

/** Writes a share's build (a site and media.json) under the gate's shares folder. */
function make_share_build(array $gate, string $id, string $marker, array $media = [SHARE_ALLOWED_MEDIA]): void
{
    $dir = $gate['config']['shares_dir'] . '/' . $id;
    foreach (['/site/album/shared', '/site/_astro', '/site/login', '/site/data'] as $sub) {
        mkdir($dir . $sub, 0700, true);
    }
    file_put_contents($dir . '/site/index.html', "SHARE $marker HOME");
    file_put_contents($dir . '/site/album/shared/index.html', "SHARE $marker ALBUM");
    file_put_contents($dir . '/site/_astro/share.333.js', "SHARE $marker JS");
    file_put_contents($dir . '/site/login/index.html', "SHARE $marker LOGIN");
    file_put_contents($dir . '/site/data/search.json', '["shared-1","public-1"]');
    file_put_contents($dir . '/media.json', json_encode(['version' => 1, 'files' => $media]));
}

/** A gate with SHARE_A and SHARE_B active and SHARE_OLD expired, and private media of three kinds. */
function make_share_gate(array $overrides = []): array
{
    $gate = make_gate($overrides);
    foreach ([SHARE_A => 'A', SHARE_B => 'B', SHARE_OLD => 'OLD'] as $id => $marker) {
        make_share_build($gate, $id, $marker, $id === SHARE_B ? [SHARE_OTHER_MEDIA] : [SHARE_ALLOWED_MEDIA]);
    }
    file_put_contents($gate['private'] . '/media-private/' . SHARE_ALLOWED_MEDIA, 'SHARED AVIF');
    file_put_contents($gate['private'] . '/media-private/' . SHARE_OTHER_MEDIA, 'OTHER AVIF');
    set_shares($gate, [share_record(SHARE_A, NOW + 3600), share_record(SHARE_B, NOW + 7200, '/story/other/'), share_record(SHARE_OLD, NOW - 5)]);
    return $gate;
}

function set_shares(array $gate, array $records): void
{
    file_put_contents($gate['config']['shares_file'], json_encode(['version' => 1, 'shares' => $records]));
}

function with_share(array $gate, string $uri, ?string $shareCookie, ?string $session = null, array $extra = [], int $now = NOW, string $method = 'GET'): array
{
    return gate_handle($gate['config'], make_request($method, $uri, $extra + ['cookie' => $session, 'share_cookie' => $shareCookie]), $now);
}

/** Runs `$body` with PHP's error log going to a file, and returns what was logged. */
function logged_during(callable $body): string
{
    $file = temp_dir() . '/error.log';
    $before = ini_set('error_log', $file);
    try {
        $body();
    } finally {
        ini_set('error_log', $before === false ? '' : $before);
    }
    return is_file($file) ? (string) file_get_contents($file) : '';
}

/** The Set-Cookie value of a response for one cookie name, or null. */
function set_cookie_line(array $response, string $name): ?string
{
    foreach ($response['cookies'] as $cookie) {
        if (str_starts_with($cookie, $name . '=')) {
            return $cookie;
        }
    }
    return null;
}

const SHARE_CLEARED = '__Host-pc_share=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax; Secure';

// ---- the link -----------------------------------------------------------------------------------

gate_test('shares: the share id pattern runs the table shared with the TypeScript mirror', function () {
    $table = json_decode((string) file_get_contents(__DIR__ . '/share-id-cases.json'), true);
    foreach ($table['valid'] as $id) {
        assert_true(gate_share_id_valid($id), json_encode($id));
    }
    foreach ($table['invalid'] as $id) {
        assert_true(!gate_share_id_valid($id), json_encode($id));
    }
});

gate_test('shares: a valid link sets the share cookie for the whole host and goes to the shared item', function () {
    $gate = make_share_gate();
    $response = get($gate, '/s/' . SHARE_A);
    assert_same(303, $response['status']);
    assert_same('/album/shared/', $response['headers']['Location']);
    assert_same(1, count($response['cookies']));
    // Every attribute: Path=/ and no Domain (the __Host- prefix), Max-Age and Expires both say the share's end,
    // HttpOnly (no script reads it), SameSite=Lax (not sent with a POST from another site), Secure.
    $expires = gmdate('D, d M Y H:i:s', NOW + 3600) . ' GMT';
    assert_same('__Host-pc_share=' . SHARE_A . '; Path=/; Max-Age=3600; Expires=' . $expires . '; HttpOnly; SameSite=Lax; Secure', $response['cookies'][0]);
    assert_true(!str_contains($response['cookies'][0], 'Domain'));
    // The headers of every gate response.
    $h = $response['headers'];
    assert_same('noindex, nofollow', $h['X-Robots-Tag']);
    assert_same('no-referrer', $h['Referrer-Policy']);
    assert_same('Cookie', $h['Vary']);
    assert_same('no-cache', $h['X-LiteSpeed-Cache-Control']);
    assert_same('private, no-store', $h['Cache-Control']);
    assert_same('nosniff', $h['X-Content-Type-Options']);
});

gate_test('shares: the cookie of the plain-http local server has a plain name and no Secure', function () {
    $gate = make_share_gate(['cookie_secure' => false, 'site_origin' => 'http://127.0.0.1:4401']);
    $response = get($gate, '/s/' . SHARE_A);
    assert_same('pc_share=' . SHARE_A . '; Path=/; Max-Age=3600; Expires=' . gmdate('D, d M Y H:i:s', NOW + 3600) . ' GMT; HttpOnly; SameSite=Lax', $response['cookies'][0]);
});

gate_test('shares: the cookie lasts as long as the share, never longer', function () {
    $gate = make_share_gate();
    foreach ([1, 60, 14 * 86400, 90 * 86400] as $seconds) {
        set_shares($gate, [share_record(SHARE_A, NOW + $seconds)]);
        $cookie = get($gate, '/s/' . SHARE_A)['cookies'][0];
        assert_true(str_contains($cookie, 'Max-Age=' . $seconds . ';'), $cookie);
        assert_true(str_contains($cookie, 'Expires=' . gmdate('D, d M Y H:i:s', NOW + $seconds) . ' GMT'), $cookie);
    }
});

gate_test('shares: a HEAD gets the same answer as a GET, any other method is refused', function () {
    $gate = make_share_gate();
    $get = get($gate, '/s/' . SHARE_A);
    $head = with_share($gate, '/s/' . SHARE_A, null, null, [], NOW, 'HEAD');
    assert_same($get['status'], $head['status']);
    assert_same($get['headers'], $head['headers']);
    assert_same($get['cookies'], $head['cookies']);
    foreach (['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE'] as $method) {
        $response = with_share($gate, '/s/' . SHARE_A, null, null, ['origin' => TEST_ORIGIN], NOW, $method);
        assert_same(405, $response['status'], $method);
        assert_same('GET, HEAD', $response['headers']['Allow'], $method);
        assert_same([], $response['cookies'], $method . ' sets nothing');
    }
});

gate_test('shares: the boundary second counts as expired', function () {
    $gate = make_share_gate();
    set_shares($gate, [share_record(SHARE_A, NOW + 10)]);
    assert_same(303, with_share($gate, '/s/' . SHARE_A, null, null, [], NOW + 9)['status'], 'one second before');
    foreach ([NOW + 10, NOW + 11, NOW + 100000] as $now) {
        assert_same(404, with_share($gate, '/s/' . SHARE_A, null, null, [], $now)['status'], "at $now");
    }
    // The same for the cookie: at the second it ends the visitor has the public site.
    assert_same('SHARE A HOME', body_of(with_share($gate, '/', SHARE_A, null, [], NOW + 9)));
    assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A, null, [], NOW + 10)));
});

gate_test('shares: an expired, unknown or malformed link is one small noindex 404 page that clears the share cookie', function () {
    $gate = make_share_gate();
    $malformed = [
        'expired' => '/s/' . SHARE_OLD,
        'unknown' => '/s/AAAAAAAAAAAAAAAAAAAAAA',
        'nothing after /s/' => '/s/',
        'too short' => '/s/' . substr(SHARE_A, 0, 21),
        'too long' => '/s/' . SHARE_A . 'A',
        'with padding' => '/s/' . SHARE_A . '==',
        'non-canonical last character (the same bytes spelled another way)' => '/s/' . substr(SHARE_A, 0, 21) . 'B',
        'lower case of an upper case id' => '/s/' . strtolower(SHARE_A),
        'trailing slash' => '/s/' . SHARE_A . '/',
        'another segment after the id' => '/s/' . SHARE_A . '/x',
        'two slashes' => '/s//' . SHARE_A,
        'percent-encoded character' => '/s/' . substr(SHARE_A, 0, 21) . '%41',
        'percent-encoded id' => '/s/' . rawurlencode(SHARE_A) . '%00',
        'a newline' => '/s/' . SHARE_A . '%0a',
        'a traversal' => '/s/../' . SHARE_A,
        'a traversal as id' => '/s/..%2f..%2fusers.json',
        'a space' => '/s/' . SHARE_A . '%20',
        'the other site\'s path' => '/s/photo/x',
    ];
    foreach ($malformed as $why => $uri) {
        $response = with_share($gate, $uri, SHARE_A);
        assert_same(404, $response['status'], $why);
        assert_same('text/html; charset=utf-8', $response['headers']['Content-Type'], $why);
        assert_true(str_contains($response['body'], 'This link is not valid or has expired.'), $why);
        assert_true(str_contains($response['body'], '<meta name="robots" content="noindex, nofollow">'), $why);
        assert_true(str_contains($response['body'], '<a href="/">'), $why . ': a link home');
        assert_same([SHARE_CLEARED], $response['cookies'], $why);
        assert_same('noindex, nofollow', $response['headers']['X-Robots-Tag'], $why);
        assert_same('Cookie', $response['headers']['Vary'], $why);
        assert_true(!str_contains($response['body'], SHARE_A), $why . ': the page never says an id');
    }
    // An expired link and an unknown one are the same answer, to the byte.
    assert_same(get($gate, '/s/' . SHARE_OLD)['body'], get($gate, '/s/AAAAAAAAAAAAAAAAAAAAAA')['body']);
});

gate_test('shares: a query string on a valid link does not change it', function () {
    $gate = make_share_gate();
    $response = get($gate, '/s/' . SHARE_A . '?utm=x');
    assert_same(303, $response['status']);
});

gate_test('shares: a signed-in visitor is sent to the item without a share cookie, and an invalid link is invalid for them too', function () {
    $gate = make_share_gate();
    $session = signed_in($gate);
    $response = get($gate, '/s/' . SHARE_A, $session);
    assert_same(303, $response['status']);
    assert_same('/album/shared/', $response['headers']['Location']);
    assert_same([], $response['cookies'], 'no cookie: a share never shadows a session');
    $dead = get($gate, '/s/' . SHARE_OLD, $session);
    assert_same(404, $dead['status']);
    // A session cookie that is not valid is no session: the visitor is a guest and gets the share.
    $bad = get($gate, '/s/' . SHARE_A, 'garbage');
    assert_same(303, $bad['status']);
    assert_same(SHARE_A, cookie_value($bad, '__Host-pc_share'));
});

gate_test('shares: the record\'s path is checked again before it is a redirect', function () {
    $gate = make_share_gate();
    foreach (['//evil.example', 'https://evil.example/', '/\\evil.example', '/login/', '/logout', "/x\r\nSet-Cookie: a=b", '', 'album/x/'] as $path) {
        set_shares($gate, [share_record(SHARE_A, NOW + 3600, $path)]);
        $response = get($gate, '/s/' . SHARE_A);
        assert_same(303, $response['status'], json_encode($path));
        assert_same('/', $response['headers']['Location'], json_encode($path));
    }
});

// ---- the share cookie ----------------------------------------------------------------------------

gate_test('shares: a valid share cookie serves the share\'s site: pages, data and assets, at the same URLs', function () {
    $gate = make_share_gate();
    assert_same('SHARE A HOME', body_of(with_share($gate, '/', SHARE_A)));
    assert_same('SHARE A ALBUM', body_of(with_share($gate, '/album/shared/', SHARE_A)));
    assert_same('["shared-1","public-1"]', body_of(with_share($gate, '/data/search.json', SHARE_A)));
    assert_same('SHARE A JS', body_of(with_share($gate, '/_astro/share.333.js', SHARE_A)));
    assert_same('SHARE A LOGIN', body_of(with_share($gate, '/login/', SHARE_A)));
    $redirect = with_share($gate, '/album/shared', SHARE_A);
    assert_same(301, $redirect['status']);
    assert_same('/album/shared/', $redirect['headers']['Location']);
    // Not what is not in the share's build, and never another share's, the full site's or the public site's pages.
    assert_same(404, with_share($gate, '/photo/secret-1/', SHARE_A)['status'], 'the full site\'s page');
    assert_same(404, with_share($gate, '/photo/public-1/', SHARE_A)['status'], 'a public page is not in the share\'s build');
    assert_same('SHARE B HOME', body_of(with_share($gate, '/', SHARE_B)), 'each cookie its own share');
    assert_same(404, with_share($gate, '/_astro/full.111.js', SHARE_A)['status'], 'the full build\'s asset');
    // Pages and data revalidate, hashed assets are immutable, like the full site.
    assert_same('private, no-cache', with_share($gate, '/', SHARE_A)['headers']['Cache-Control']);
    assert_same('private, max-age=31536000, immutable', with_share($gate, '/_astro/share.333.js', SHARE_A)['headers']['Cache-Control']);
    assert_same([], with_share($gate, '/', SHARE_A)['cookies'], 'a valid cookie is left alone');
});

gate_test('shares: stale public assets are still served to a guest with a share cookie, pages are not', function () {
    $gate = make_share_gate();
    assert_same('PUBLIC JS', body_of(with_share($gate, '/_astro/public.222.js', SHARE_A)));
    assert_same(404, with_share($gate, '/photo/public-1/', SHARE_A)['status']);
});

gate_test('shares: an unlisted section is served from the public build to a guest with a share cookie', function () {
    $gate = make_share_gate();
    $slug = 'AAAAAAAAAAAAAAAAAAAAAA';
    mkdir($gate['config']['public_dir'] . '/u/' . $slug . '/photo/x', 0700, true);
    file_put_contents($gate['config']['public_dir'] . '/u/' . $slug . '/index.html', 'UNLISTED HOME');
    file_put_contents($gate['config']['public_dir'] . '/u/' . $slug . '/photo/x/index.html', 'UNLISTED PHOTO');
    assert_same('UNLISTED HOME', body_of(with_share($gate, '/u/' . $slug . '/', SHARE_A)));
    assert_same('UNLISTED PHOTO', body_of(with_share($gate, '/u/' . $slug . '/photo/x/', SHARE_A)));
    assert_same(404, with_share($gate, '/u/' . $slug . '/photo/missing/', SHARE_A)['status'], 'a page the public build does not have');
    assert_same(404, with_share($gate, '/u/', SHARE_A)['status']);
    // Not other public pages: only assets and unlisted sections fall back.
    assert_same(404, with_share($gate, '/photo/public-1/', SHARE_A)['status']);
    // The same for the signed-in visitor's full site: a missing section falls back to the public one.
    assert_same('UNLISTED HOME', body_of(with_share($gate, '/u/' . $slug . '/', null, signed_in($gate))));
});

gate_test('shares: a share\'s 404s use the share build\'s own 404.html when it has one', function () {
    $gate = make_share_gate();
    assert_same("Not found\n", body_of(with_share($gate, '/nothing/', SHARE_A)));
    file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/site/404.html', 'SHARE A 404');
    assert_same('SHARE A 404', body_of(with_share($gate, '/nothing/', SHARE_A)));
});

gate_test('shares: a valid session wins, and the share cookie is ignored and left alone', function () {
    $gate = make_share_gate();
    $session = signed_in($gate);
    $response = with_share($gate, '/', SHARE_A, $session);
    assert_same('FULL HOME', body_of($response));
    assert_same([], $response['cookies'], 'the share cookie is not cleared');
    assert_same('FULL SECRET PHOTO', body_of(with_share($gate, '/photo/secret-1/', SHARE_A, $session)));
    // Even a share cookie that is not valid is ignored for a signed-in visitor, and not touched.
    assert_same([], with_share($gate, '/', SHARE_OLD, $session)['cookies']);
    assert_same([], with_share($gate, '/', 'garbage', $session)['cookies']);
    // Private media: the whole folder for the session, not only the share's files.
    assert_same('OTHER AVIF', body_of(with_share($gate, '/media/private/' . SHARE_OTHER_MEDIA, SHARE_A, $session)));
});

gate_test('shares: an invalid session cookie is cleared and the share still applies', function () {
    $gate = make_share_gate();
    $response = with_share($gate, '/', SHARE_A, 'garbage');
    assert_same('SHARE A HOME', body_of($response));
    assert_same(1, count($response['cookies']));
    assert_true(str_starts_with($response['cookies'][0], '__Host-pc_session=; '));
});

gate_test('shares: every kind of bad share cookie is cleared and the visitor gets the public site, never a share', function () {
    $gate = make_share_gate();
    $bad = [
        'expired' => SHARE_OLD,
        'unknown but well formed' => 'AAAAAAAAAAAAAAAAAAAAAA',
        'garbage' => 'not-an-id',
        'empty' => '',
        'padding' => SHARE_A . '==',
        'non-canonical spelling' => substr(SHARE_A, 0, 21) . 'B',
        'another case' => strtolower(SHARE_A),
        'a prefix' => substr(SHARE_A, 0, 10),
        'with a path in it' => '../' . SHARE_A,
        'two ids' => SHARE_A . ',' . SHARE_B,
        'a very long value' => str_repeat('A', 100000),
    ];
    foreach ($bad as $why => $cookie) {
        $response = with_share($gate, '/', $cookie);
        assert_same('PUBLIC HOME', body_of($response), $why);
        assert_same([SHARE_CLEARED], $response['cookies'], $why);
        assert_same(404, with_share($gate, '/album/shared/', $cookie)['status'], $why);
        assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, $cookie)['status'], $why . ': private media');
    }
    // The control: the good one works.
    assert_same('SHARE A HOME', body_of(with_share($gate, '/', SHARE_A)));
});

gate_test('shares: revoking (the record removed from shares.json) ends the share at once, link and cookie', function () {
    $gate = make_share_gate();
    assert_same('SHARE A HOME', body_of(with_share($gate, '/', SHARE_A)));
    set_shares($gate, [share_record(SHARE_B, NOW + 7200)]);
    assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A)));
    assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
    assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status']);
    assert_same('SHARE B HOME', body_of(with_share($gate, '/', SHARE_B)), 'another share is unaffected');
});

gate_test('shares: a record whose build was never uploaded is no valid share', function () {
    $gate = make_share_gate();
    remove_tree($gate['config']['shares_dir'] . '/' . SHARE_A . '/site');
    assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
    assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A)));
});

// ---- private media under a share ---------------------------------------------------------------

gate_test('shares: private media only if it is in the share\'s media.json', function () {
    $gate = make_share_gate();
    $inside = with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A);
    assert_same(200, $inside['status']);
    assert_same('SHARED AVIF', body_of($inside));
    assert_same('image/avif', $inside['headers']['Content-Type']);
    assert_same('private, max-age=31536000, immutable', $inside['headers']['Cache-Control']);
    // In the folder, but not in this share's list: another share's file, and a file nobody listed.
    file_put_contents($gate['private'] . '/media-private/2026/unlisted.w400.abcd1234.avif', 'NOT LISTED');
    foreach ([SHARE_OTHER_MEDIA, '2026/unlisted.w400.abcd1234.avif', '2026/notes.txt'] as $file) {
        assert_same(404, with_share($gate, '/media/private/' . $file, SHARE_A)['status'], $file);
    }
    // And the other way round: B has only its own.
    assert_same('OTHER AVIF', body_of(with_share($gate, '/media/private/' . SHARE_OTHER_MEDIA, SHARE_B)));
    assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_B)['status']);
    // No cookie, no media.
    assert_same(404, get($gate, '/media/private/' . SHARE_ALLOWED_MEDIA)['status']);
});

gate_test('shares: a photo\'s download is served when listed, and only its own name shape is accepted', function () {
    $download = '2026/shared-1.full.abcd1234.jpg';
    $gate = make_share_gate();
    file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', json_encode(['version' => 1, 'files' => [SHARE_ALLOWED_MEDIA, $download]]));
    file_put_contents($gate['private'] . '/media-private/' . $download, 'FULL JPEG BYTES');
    $hit = with_share($gate, '/media/private/' . $download, SHARE_A);
    assert_same(200, $hit['status']);
    assert_same('FULL JPEG BYTES', body_of($hit));
    // Not listed, another share, no cookie: nothing.
    file_put_contents($gate['private'] . '/media-private/2026/other-2.full.abcd1234.jpg', 'NOT LISTED');
    assert_same(404, with_share($gate, '/media/private/2026/other-2.full.abcd1234.jpg', SHARE_A)['status']);
    assert_same(404, with_share($gate, '/media/private/' . $download, SHARE_B)['status']);
    assert_same(404, get($gate, '/media/private/' . $download)['status']);
    // A media.json with a name that is not that shape is refused whole.
    foreach (['2026/shared-1.full.abcd1234.avif', '2026/shared-1.full.abcd123.jpg', '2026/shared-1.full.ABCD1234.jpg', '2026/shared-1.fullsize.abcd1234.jpg', '2026/shared-1.full.abcd1234.jpg.php', '2026/shared-1.full.jpg'] as $bad) {
        file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', json_encode(['version' => 1, 'files' => [$bad]]));
        $log = logged_during(function () use ($gate) {
            assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
        });
        assert_true(str_contains($log, 'media.json ignored'), $bad);
    }
});

gate_test('shares: a video\'s rendition and sprite are served when listed, and only those name shapes are accepted', function () {
    $video = '2026/clip-1.video.abcd1234.mp4';
    $sprite = '2026/clip-1.sprite.abcd1234.jpg';
    $gate = make_share_gate();
    file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', json_encode(['version' => 1, 'files' => [SHARE_ALLOWED_MEDIA, $video, $sprite]]));
    file_put_contents($gate['private'] . '/media-private/' . $video, 'MP4 BYTES');
    file_put_contents($gate['private'] . '/media-private/' . $sprite, 'SPRITE BYTES');
    // Hit: listed.
    $hit = with_share($gate, '/media/private/' . $video, SHARE_A);
    assert_same(200, $hit['status']);
    assert_same('MP4 BYTES', body_of($hit));
    assert_same('video/mp4', $hit['headers']['Content-Type']);
    assert_same('SPRITE BYTES', body_of(with_share($gate, '/media/private/' . $sprite, SHARE_A)));
    // Miss: in the folder but not listed, not in another share, and no cookie.
    file_put_contents($gate['private'] . '/media-private/2026/other-2.video.abcd1234.mp4', 'NOT LISTED');
    assert_same(404, with_share($gate, '/media/private/2026/other-2.video.abcd1234.mp4', SHARE_A)['status']);
    assert_same(404, with_share($gate, '/media/private/' . $video, SHARE_B)['status']);
    assert_same(404, get($gate, '/media/private/' . $video)['status']);
    // A media.json with a name that is not one of the shapes is refused whole.
    foreach (['2026/clip-1.video.abcd1234.jpg', '2026/clip-1.sprite.abcd1234.mp4', '2026/clip-1.video.abcd123.mp4', '2026/clip-1.movie.abcd1234.mp4', '2026/clip-1.video.abcd1234.mp4.php'] as $bad) {
        file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', json_encode(['version' => 1, 'files' => [$bad]]));
        $log = logged_during(function () use ($gate) {
            assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
        });
        assert_true(str_contains($log, 'media.json ignored'), $bad);
    }
});

gate_test('shares: private media paths that try to get out of the allowlist or the folder are a plain 404', function () {
    $gate = make_share_gate();
    foreach ([
        '/media/private/' . SHARE_ALLOWED_MEDIA . '/',                    // a trailing slash
        '/media/private/2026/../2026/shared-1.w400.abcd1234.avif',        // a dot segment to a listed file
        '/media/private/./2026/shared-1.w400.abcd1234.avif',
        '/media/private/%2e%2e/config.php', '/media/private/..%2f..%2fconfig.php', '/media/private/../../config.php',
        '/media/private/2026/%2e%2e/%2e%2e/users.json',
        '/media/private/%252e%252e/users.json', '/media/private/2026/shared-1.w400.abcd1234.avif%00.png',
        '/media/private/2026%5c..%5c..%5cusers.json',
        '/media/private/2026/SHARED-1.W400.ABCD1234.AVIF',                // another case is another name
        '/media/private/2026/shared-1.w400.abcd1234.AVIF',
        '/media/private//2026/shared-1.w400.abcd1234.avif',
        '/media/private/', '/media/private', '/media/private/2026/', '/media/private/2026',
        '/media/private/2026/missing.avif',
    ] as $uri) {
        $response = with_share($gate, $uri, SHARE_A);
        assert_same(404, $response['status'], $uri);
        assert_same("Not found\n", body_of($response), $uri);
    }
});

gate_test('shares: a listed file that is missing, or a link out of the folder, is a 404', function () {
    $gate = make_share_gate();
    unlink($gate['private'] . '/media-private/' . SHARE_ALLOWED_MEDIA);
    assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status']);
    $outside = temp_dir() . '/outside.avif';
    file_put_contents($outside, 'OUTSIDE');
    symlink($outside, $gate['private'] . '/media-private/' . SHARE_ALLOWED_MEDIA);
    assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status']);
});

gate_test('shares: the allowlist and the lists of shares are never served, through any root', function () {
    $gate = make_share_gate();
    foreach (['/media.json', '/shares.json', '/../media.json', '/%2e%2e/media.json', '/../../shares.json', '/shares/' . SHARE_A . '/media.json',
              '/shares/', '/site/index.html', '/data/../media.json'] as $uri) {
        foreach ([SHARE_A, null] as $cookie) {
            $response = with_share($gate, $uri, $cookie);
            assert_same(404, $response['status'], $uri);
            assert_true(!str_contains(body_of($response), '"files"') && !str_contains(body_of($response), SHARE_A), $uri);
        }
    }
});

// ---- malformed stores -----------------------------------------------------------------------------

gate_test('shares: a malformed shares.json is logged and means no valid share, and the public site still works', function () {
    $gate = make_share_gate();
    $good = json_encode(share_record(SHARE_A, NOW + 3600));
    $bad = [
        'not json' => '{"version":1,',
        'a list' => '[]',
        'unknown version' => '{"version":2,"shares":[]}',
        'no shares key' => '{"version":1}',
        'shares not a list' => '{"version":1,"shares":{"a":1}}',
        'a record that is not an object' => '{"version":1,"shares":["x"]}',
        'a bad id' => '{"version":1,"shares":[' . $good . ',' . str_replace(SHARE_A, substr(SHARE_A, 0, 21) . 'B', $good) . ']}',
        'expires as a string' => '{"version":1,"shares":[' . str_replace('"expires":' . (NOW + 3600), '"expires":"' . (NOW + 3600) . '"', $good) . ']}',
        'no path' => '{"version":1,"shares":[{"id":"' . SHARE_A . '","expires":' . (NOW + 3600) . '}]}',
        'nested too deep' => '{"version":1,"shares":[[[[[[[[[[1]]]]]]]]]]}',
        'empty file' => '',
        'too large' => '{"version":1,"shares":[],"pad":"' . str_repeat('x', 1100000) . '"}',
    ];
    foreach ($bad as $why => $text) {
        file_put_contents($gate['config']['shares_file'], $text);
        $log = logged_during(function () use ($gate, $why) {
            $entry = get($gate, '/s/' . SHARE_A);
            assert_same(404, $entry['status'], $why);
            $cookie = with_share($gate, '/', SHARE_A);
            assert_same('PUBLIC HOME', body_of($cookie), $why);
            assert_same([SHARE_CLEARED], $cookie['cookies'], $why);
            assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status'], $why);
            // And a signed-in visitor, and the public site without any cookie, are not affected.
            assert_same('FULL HOME', body_of(get($gate, '/', signed_in($gate))), $why);
            assert_same('PUBLIC HOME', body_of(get($gate, '/')), $why);
        });
        assert_true(str_contains($log, 'shares.json ignored'), $why . ': logged');
        assert_true(!str_contains($log, SHARE_A), $why . ': the log never holds an id');
    }
});

gate_test('shares: one invalid record spoils the whole file (the CLI never writes one)', function () {
    $gate = make_share_gate();
    $broken = share_record(SHARE_B, NOW + 7200);
    $broken['id'] = 'short';
    set_shares($gate, [share_record(SHARE_A, NOW + 3600), $broken]);
    logged_during(function () use ($gate) {
        assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
        assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A)));
    });
});

gate_test('shares: no shares.json at all is normal: no valid share, nothing logged', function () {
    $gate = make_share_gate();
    unlink($gate['config']['shares_file']);
    $log = logged_during(function () use ($gate) {
        assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
        assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A)));
    });
    assert_same('', $log);
});

gate_test('shares: a malformed or missing media.json makes that share invalid, and is logged', function () {
    $name = '2026/a.w400.abcd1234.avif';
    $bad = [
        'not json' => '{"files":[',
        'unknown version' => '{"version":2,"files":[]}',
        'no files' => '{"version":1}',
        'files not a list' => '{"version":1,"files":{"a":"b"}}',
        'a file that is not a string' => '{"version":1,"files":[1]}',
        'a traversal' => '{"version":1,"files":["../users.json"]}',
        'not a media name' => '{"version":1,"files":["2026/notes.txt"]}',
        'with a prefix' => '{"version":1,"files":["private/' . $name . '"]}',
        'a backslash' => '{"version":1,"files":["2026/a\\\\b.w400.abcd1234.avif"]}',
        'a newline' => '{"version":1,"files":["' . $name . '\n"]}',
        'one good and one bad' => '{"version":1,"files":["' . $name . '","x"]}',
        'too large' => '{"version":1,"files":[],"pad":"' . str_repeat('x', 8500000) . '"}',
    ];
    $gate = make_share_gate();
    foreach ($bad as $why => $text) {
        file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', $text);
        $log = logged_during(function () use ($gate, $why) {
            assert_same(404, get($gate, '/s/' . SHARE_A)['status'], $why);
            assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A)), $why);
            assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status'], $why);
            // Another share, with a good media.json, is not affected.
            assert_same('SHARE B HOME', body_of(with_share($gate, '/', SHARE_B)), $why);
        });
        assert_true(str_contains($log, 'media.json ignored'), $why . ': logged');
        assert_true(!str_contains($log, SHARE_A), $why . ': the log never holds an id');
    }
    unlink($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json');
    logged_during(function () use ($gate) {
        assert_same(404, get($gate, '/s/' . SHARE_A)['status'], 'missing');
    });
    // An empty list is fine: a share of a public album has no private media.
    file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', '{"version":1,"files":[]}');
    assert_same(303, get($gate, '/s/' . SHARE_A)['status']);
    assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status']);
});

// ---- headers and configuration ------------------------------------------------------------------

gate_test('shares: every response of a share carries the protective headers', function () {
    $gate = make_share_gate();
    $responses = [
        get($gate, '/s/' . SHARE_A), get($gate, '/s/' . SHARE_OLD), get($gate, '/s/x'), with_share($gate, '/s/' . SHARE_A, null, null, [], NOW, 'POST'),
        with_share($gate, '/', SHARE_A), with_share($gate, '/_astro/share.333.js', SHARE_A), with_share($gate, '/nothing/', SHARE_A),
        with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A), with_share($gate, '/media/private/x.avif', SHARE_A),
        with_share($gate, '/', SHARE_OLD), with_share($gate, '/album/shared', SHARE_A),
    ];
    foreach ($responses as $i => $response) {
        $h = $response['headers'];
        assert_same('noindex, nofollow', $h['X-Robots-Tag'], "response $i");
        assert_same('no-referrer', $h['Referrer-Policy'], "response $i");
        assert_same('nosniff', $h['X-Content-Type-Options'], "response $i");
        assert_same('Cookie', $h['Vary'], "response $i");
        assert_same('no-cache', $h['X-LiteSpeed-Cache-Control'], "response $i");
        assert_true(isset($h['Cache-Control']), "response $i");
    }
});

gate_test('shares: a share id is compared with hash_equals, every record, no early exit', function () {
    $source = (string) file_get_contents(__DIR__ . '/../lib/shares.php');
    assert_true(str_contains($source, 'hash_equals($share[\'id\'], $id)'));
    assert_true(!str_contains($source, "\$share['id'] === \$id") && !str_contains($source, "\$id === \$share['id']"), 'no plain comparison of ids');
    // The loop has no break or return inside it: it looks at every record.
    preg_match('/foreach \(gate_load_shares.*?\n    }\n/s', $source, $loop);
    assert_true(isset($loop[0]) && !str_contains($loop[0], 'break') && !str_contains($loop[0], 'return'));
});

gate_test('shares: config: places and cookie names, with defaults next to config.php', function () {
    $private = temp_dir();
    file_put_contents($private . '/config.php', '<?php return ' . var_export(['session_secret' => TEST_SECRET_HEX, 'site_origin' => TEST_ORIGIN], true) . ';');
    $config = gate_load_config($private, '/pub');
    assert_same($private . '/shares.json', $config['shares_file']);
    assert_same($private . '/shares', $config['shares_dir']);
    assert_same('__Host-pc_share', $config['share_cookie_name']);
    file_put_contents($private . '/config.php', '<?php return ' . var_export([
        'session_secret' => TEST_SECRET_HEX, 'site_origin' => 'http://127.0.0.1:4401', 'cookie_secure' => false,
        'shares_file' => '/x/s.json', 'shares_dir' => '/x/shares',
    ], true) . ';');
    $local = gate_load_config($private, '/pub');
    assert_same('pc_share', $local['share_cookie_name']);
    assert_same('/x/s.json', $local['shares_file']);
    assert_same('/x/shares', $local['shares_dir']);
    config_fails(['session_secret' => TEST_SECRET_HEX, 'site_origin' => TEST_ORIGIN, 'shares_dir' => 'relative'], 'shares_dir');
    config_fails(['session_secret' => TEST_SECRET_HEX, 'site_origin' => TEST_ORIGIN, 'shares_file' => ''], 'shares_file');
});

gate_test('shares: a link inside the media folder cannot make a listed name serve an unlisted file', function () {
    $gate = make_share_gate();
    $folder = $gate['private'] . '/media-private/2026';
    file_put_contents($folder . '/secret-2.w400.abcd1234.avif', 'NOT FOR THIS SHARE');
    unlink($folder . '/shared-1.w400.abcd1234.avif');
    symlink($folder . '/secret-2.w400.abcd1234.avif', $folder . '/shared-1.w400.abcd1234.avif');
    $response = with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A);
    assert_same(404, $response['status']);
    assert_same("Not found\n", body_of($response));
    // A session may still load any file of the folder, as before.
    assert_same('NOT FOR THIS SHARE', body_of(with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, null, signed_in($gate))));
    // And a link to another file that IS in the list is fine: the real file is what is checked.
    unlink($folder . '/shared-1.w400.abcd1234.avif');
    file_put_contents($folder . '/real.w400.abcd1234.avif', 'REAL');
    symlink($folder . '/real.w400.abcd1234.avif', $folder . '/shared-1.w400.abcd1234.avif');
    assert_same(404, with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)['status'], 'real.w400 is not listed');
    file_put_contents($gate['config']['shares_dir'] . '/' . SHARE_A . '/media.json', json_encode(['version' => 1, 'files' => [SHARE_ALLOWED_MEDIA, '2026/real.w400.abcd1234.avif']]));
    assert_same('REAL', body_of(with_share($gate, '/media/private/' . SHARE_ALLOWED_MEDIA, SHARE_A)));
});

gate_test('shares: a far-future expiry is no valid share (90 days and a day of slack at most), logged without the id', function () {
    $gate = make_share_gate();
    set_shares($gate, [share_record(SHARE_A, NOW + 91 * 86400)]);
    assert_same(303, get($gate, '/s/' . SHARE_A)['status'], 'the longest the CLI makes, with the slack');
    foreach ([91 * 86400 + 1, 365 * 86400, 100 * 365 * 86400] as $seconds) {
        set_shares($gate, [share_record(SHARE_A, NOW + $seconds)]);
        $log = logged_during(function () use ($gate) {
            assert_same(404, get($gate, '/s/' . SHARE_A)['status']);
            assert_same('PUBLIC HOME', body_of(with_share($gate, '/', SHARE_A)));
        });
        assert_true(str_contains($log, 'shares.json ignored'), 'logged');
        assert_true(!str_contains($log, SHARE_A), 'no id in the log');
    }
});
