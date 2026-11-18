<?php
declare(strict_types=1);

require_once __DIR__ . '/../dev/rewrite.php';

/** What the htaccess does with a request: 'gate', 'static' or 'forbidden'. */
function route(string $method, string $path, ?string $cookie = null): string
{
    static $rules = null;
    $rules ??= dev_rewrite_parse((string) file_get_contents(__DIR__ . '/../htaccess'));
    return dev_rewrite_route($rules, $method, $path, $cookie);
}

const SESSION = '__Host-pc_session=abc.def';
const SHARE = '__Host-pc_share=sA1B2c3D4e5F6g7H8i9J0A';

gate_test('routing: login, logout and private media always go to the gate, cookie or not', function () {
    foreach ([null, SESSION, 'a=1'] as $cookie) {
        foreach (['GET', 'POST', 'HEAD', 'PUT'] as $method) {
            assert_same('gate', route($method, '/login', $cookie), "$method /login");
            assert_same('gate', route($method, '/logout', $cookie), "$method /logout");
            assert_same('gate', route($method, '/media/private/2026/x.avif', $cookie), "$method private media");
        }
        assert_same('gate', route('GET', '/media/private', $cookie));
        assert_same('gate', route('GET', '/media/private/', $cookie));
    }
});

gate_test('routing: share links are always the gate, whatever the method and the cookie', function () {
    foreach ([null, SESSION, SHARE, 'a=1'] as $cookie) {
        foreach (['GET', 'HEAD', 'POST', 'PUT'] as $method) {
            foreach (['/s/sA1B2c3D4e5F6g7H8i9J0A', '/s/', '/s/anything/at/all', '/s/sA1B2c3D4e5F6g7H8i9J0A/', '/s/sA1B2c3D4e5F6g7H8i9J0A?x=1'] as $path) {
                assert_same('gate', route($method, $path, $cookie), "$method $path");
            }
        }
    }
    // Routed by the decoded path, so an encoded first segment does not get round it.
    assert_same('gate', route('GET', '/%73/sA1B2c3D4e5F6g7H8i9J0A'));
    assert_same('gate', route('GET', '/%73%2fsA1B2c3D4e5F6g7H8i9J0A'));
    // Look-alikes are not share links: static without a cookie.
    foreach (['/s', '/sx/abc', '/S/abc', '/ss/abc', '/a/s/abc', '/share/abc'] as $path) {
        assert_same('static', route('GET', $path), $path);
    }
    // The deny rules still come first: a dotfile under /s/ is refused, not routed.
    assert_same('forbidden', route('GET', '/s/.env'));
    assert_same('forbidden', route('GET', '/s/x.php'));
});

gate_test('routing: private media is routed by the decoded path, so encoding does not get round it', function () {
    foreach (['/media/%70rivate/x.avif', '/%6dedia/private/x.avif', '/media%2Fprivate/x.avif', '/%6D%65%64%69%61/%70%72%69%76%61%74%65/x.avif'] as $path) {
        assert_same('gate', route('GET', $path), $path);
    }
});

gate_test('routing: public media and the favicon are never the gate', function () {
    foreach ([null, SESSION, SHARE] as $cookie) {
        foreach (['/media/2026/a.avif', '/media/u/abcdefghijklmnopqrstuv/2026/a.avif', '/media/', '/favicon.svg'] as $path) {
            assert_same('static', route('GET', $path, $cookie), $path);
        }
    }
    // Look-alikes are not the exceptions.
    assert_same('gate', route('GET', '/media', SESSION), 'no slash: not the media folder');
    assert_same('gate', route('GET', '/mediaX/a.avif', SESSION));
    assert_same('gate', route('GET', '/favicon.svg.html', SESSION));
    assert_same('static', route('GET', '/media/privateX/a.avif', SESSION), 'a different folder, a public one');
});

gate_test('routing: everything else is the gate only when the session or the share cookie is there', function () {
    foreach (['/', '/photo/abc/', '/albums/', '/data/search.json', '/_astro/x.js', '/u/abcdefghijklmnopqrstuv/', '/login/', '/search/?q=x', '/robots.txt'] as $path) {
        assert_same('static', route('GET', $path), "$path without a cookie");
        assert_same('static', route('GET', $path, 'theme=dark'), "$path with another cookie");
        assert_same('gate', route('GET', $path, SESSION), "$path with the session");
        assert_same('gate', route('GET', $path, SHARE), "$path with the share cookie");
    }
});

gate_test('routing: recognises the session cookie among others, and nothing that only looks like it', function () {
    foreach (['__Host-pc_session=x', 'pc_session=x', 'a=1; __Host-pc_session=x', 'a=1;__Host-pc_session=x', 'a=1;  pc_session=x; b=2', 'pc_session=', 'pc_session=x; a=1',
              '__Host-pc_share=x', 'pc_share=x', 'a=1; __Host-pc_share=x', 'a=1;__Host-pc_share=x', 'a=1;  pc_share=x; b=2', 'pc_share=', 'pc_share=x; a=1'] as $cookie) {
        assert_same('gate', route('GET', '/', $cookie), $cookie);
    }
    foreach (['xpc_session=1', 'my_pc_session=1', 'a=pc_session=1', '__Host-pc_session', 'pc_sessions=1', 'PC_SESSION=1', '', 'a=1',
              'xpc_share=1', 'my_pc_share=1', 'a=pc_share=1', '__Host-pc_share', 'pc_shares=1', 'PC_SHARE=1', 'pc_shar=1', 'pc_=1'] as $cookie) {
        assert_same('static', route('GET', '/', $cookie), $cookie);
    }
});

gate_test('routing: dotfiles, php of any case, the gate sources and the secrets are forbidden', function () {
    foreach ([
        '/.env', '/.git/config', '/.htaccess', '/a/.hidden', '/.ssh/id_rsa', '/%2eenv', '/%2e%2e/x',
        '/shell.php', '/a/b/shell.php', '/SHELL.PHP', '/x.Php', '/x.php5', '/x.php8', '/x.phtml', '/x.phar', '/x.inc', '/x.pht', '/x.phps',
        '/gate/lib/handler.php', '/gate/anything', '/users.json', '/data/users.json', '/config.php', '/a/config.php',
        // json outside data/, editor and backup leftovers, and the private folders if they were uploaded here
        '/notes.json', '/a/b/composer.json', '/index.html~', '/index.html.bak', '/a.swp', '/x.orig', '/x.BAK',
        '/state/rl-ip-x.json', '/site/index.html', '/dist-full/index.html', '/media-private/2026/x.avif', '/chronicle-private/users.json', '/a/state/x',
    ] as $path) {
        foreach ([null, SESSION] as $cookie) {
            assert_same('forbidden', route('GET', $path, $cookie), $path);
        }
    }
    assert_same('static', route('GET', '/.well-known/acme-challenge/token'), 'certificate validation still works');
    foreach (['/data/search.json', '/data/context/album/x.json', '/media/2026/a.avif', '/photo/site-x/', '/sitemap.xml', '/stately/'] as $path) {
        assert_same('static', route('GET', $path), $path . ' is not caught by the deny rules');
    }
    assert_same('static', route('GET', '/gate.php'), 'the gate itself is left alone (no rewrite loop)');
    assert_same('static', route('GET', '/gate.php', SESSION));
});

gate_test('routing: the interpreter refuses what it cannot evaluate', function () {
    foreach ([
        'RewriteRule ^a$ b [R=301]', 'RewriteRule ^a$ b', 'RewriteMap x txt:y', 'RewriteBase /',
        'RewriteCond %{HTTP_HOST} ^x$', 'RewriteCond %{HTTP_COOKIE} x [OR]', 'RewriteOptions inherit', 'RewriteRule ^a$ - [E=X:1]',
    ] as $line) {
        $threw = false;
        $rules = null;
        try {
            $rules = dev_rewrite_parse($line . "\n");
            dev_rewrite_route($rules, 'GET', '/a', null);
        } catch (RuntimeException $e) {
            $threw = true;
        }
        assert_true($threw, $line);
    }
});

gate_test('routing: every rule that sends a request to the gate switches the host cache off for it (LiteSpeed)', function () {
    $text = (string) file_get_contents(__DIR__ . '/../htaccess');
    preg_match_all('/^RewriteRule\s+\S+\s+gate\.php\s+(\[[^\]]*\])\s*$/m', $text, $matches);
    assert_same(4, count($matches[1]), 'login/logout, share links, private media, the session or share cookie');
    foreach ($matches[1] as $flags) {
        assert_true(str_contains($flags, 'E=cache-control:no-cache'), $flags);
    }
    assert_true(str_contains($text, "<IfModule LiteSpeed>\nCacheDisable public /\nCacheLookup public off\n</IfModule>"));
    assert_true(str_contains($text, 'https://docs.litespeedtech.com/lscache/devguide/controls/'));
    // The dev interpreter reads the flag without error and still routes the same.
    $rules = dev_rewrite_parse($text);
    assert_same('gate', dev_rewrite_route($rules, 'POST', '/login', null));
});

gate_test('routing: videos are typed, and the .in.* temporary name of a transfer is never served', function () {
    $text = (string) file_get_contents(__DIR__ . '/../htaccess');
    assert_true(preg_match('/^AddType video\/mp4 \.mp4$/m', $text) === 1, 'AddType for mp4');
    // The dotfile rule hides `.in.<name>` (the host Pure-FTPd temporary upload name), also inside media/.
    foreach (['/media/2026/.in.clip-1.video.abcd1234.mp4', '/media/.in.x.sprite.abcd1234.jpg', '/.in.x'] as $path) {
        assert_same('forbidden', route('GET', $path), $path);
    }
    $immutable = (string) file_get_contents(__DIR__ . '/../htaccess-immutable');
    assert_true(str_contains($immutable, 'Header set Cache-Control "public, max-age=31536000, immutable"'), 'every file of media/, mp4 and sprites included');
});

gate_test('routing: the htaccess sets the headers the plan needs', function () {
    $text = (string) file_get_contents(__DIR__ . '/../htaccess');
    assert_true(str_contains($text, 'Header set Cache-Control "no-cache"'));
    assert_true(str_contains($text, 'Header merge Vary "Cookie"'));
    assert_true(str_contains($text, 'Header set X-Robots-Tag "noindex, nofollow"'));
    assert_true(str_contains($text, '=~ m#^/(u|media/u)/#'), 'X-Robots-Tag covers the unlisted pages and media');
    assert_true(preg_match('/<If "%\{REQUEST_URI\} =~ m#\^\/u\/#">\s*Header set Cache-Control "no-cache"/', $text) === 1, 'unlisted pages revalidate');
    assert_true(str_contains($text, 'DirectoryIndex index.html'));
    assert_true(str_contains($text, 'Header always set Strict-Transport-Security "max-age=31536000" env=HTTPS'), 'HSTS, HTTPS only');
    assert_true(str_contains($text, 'Header always set Permissions-Policy'));
    assert_true(str_contains($text, 'Header always set X-Frame-Options "DENY"'));
    // No directory listing and no content negotiation, and the deny rules do not depend on mod_rewrite.
    assert_true(preg_match('/^Options -Indexes -MultiViews$/m', $text) === 1);
    $before = substr($text, 0, (int) strpos($text, '<IfModule mod_rewrite.c>'));
    assert_true(str_contains($before, 'Require all denied'), 'FilesMatch/If deny rules sit outside mod_rewrite');
    assert_true(str_contains($before, 'Options -Indexes -MultiViews'), 'Options is not inside an IfModule');
});
