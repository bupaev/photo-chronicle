<?php
declare(strict_types=1);

/** A site folder with pages, assets, things that must never be served, and links out of it. */
function paths_fixture(): array
{
    $base = temp_dir();
    $site = $base . '/site';
    $outside = $base . '/outside';
    $evil = $base . '/site-evil'; // shares a name prefix with the root: '/…/site' is a prefix of '/…/site-evil'
    foreach ([$site . '/photo/abc', $site . '/_astro', $site . '/data', $site . '/.git', $site . '/.well-known', $outside, $evil] as $dir) {
        mkdir($dir, 0700, true);
    }
    file_put_contents($site . '/index.html', 'HOME');
    file_put_contents($site . '/404.html', 'NOTFOUND');
    file_put_contents($site . '/photo/abc/index.html', 'PHOTO');
    file_put_contents($site . '/_astro/app.abc123.js', 'JS');
    file_put_contents($site . '/data/search.json', '{}');
    file_put_contents($site . '/shell.php', '<?php echo 1;');
    file_put_contents($site . '/page.html.php', '<?php echo 1;');
    file_put_contents($site . '/UPPER.PHP', '<?php echo 1;');
    file_put_contents($site . '/archive.bak', 'x');
    file_put_contents($site . '/noextension', 'x');
    file_put_contents($site . '/.env', 'SECRET=1');
    file_put_contents($site . '/.git/config', 'x');
    file_put_contents($site . '/.well-known/x.txt', 'x');
    file_put_contents($site . '/Caps.HTML', 'CAPS');
    file_put_contents($site . '/users.json', '{"users":{}}');          // an upload mistake: json is an allowed type
    file_put_contents($site . '/data/Users.JSON', '{"users":{}}');
    file_put_contents($outside . '/secret.html', 'OUTSIDE');
    file_put_contents($evil . '/leak.html', 'EVIL');
    symlink($outside . '/secret.html', $site . '/link-out.html');       // a file link that leaves the root
    symlink($outside, $site . '/linkdir');                               // a folder link that leaves the root
    symlink($evil, $site . '/sibling');                                  // leaves the root into a folder with the same prefix
    symlink($site . '/photo/abc/index.html', $site . '/inside-link.html'); // a link that stays inside is fine
    symlink($site . '/shell.php', $site . '/disguised.html');            // inside, but its real name is not allowed
    file_put_contents($site . '/.hidden.html', 'DOTFILE PAGE');
    file_put_contents($site . '/.git/page.html', 'IN A DOT FOLDER');
    symlink($site . '/.hidden.html', $site . '/to-dotfile.html');        // inside the root, but its real name is a dotfile
    symlink($site . '/.git/page.html', $site . '/to-dotdir.html');       // ... or sits in a dot folder
    symlink($site . '/data/Users.JSON', $site . '/to-users.json');       // ... or is the users file under another name
    mkdir($site . '/empty-dir');
    return ['root' => $site, 'outside' => $outside];
}

function resolve_uri(string $root, string $uri, bool $directoryIndex = true): array
{
    $parsed = gate_parse_path($uri);
    if ($parsed === null) {
        return ['kind' => 'notfound', 'parsed' => false];
    }
    return gate_resolve_file($root, $parsed, GATE_SITE_TYPES, $directoryIndex);
}

gate_test('paths: serves the pages and assets of the site', function () {
    $f = paths_fixture();
    $expect = [
        '/' => '/index.html',
        '/index.html' => '/index.html',
        '/photo/abc/' => '/photo/abc/index.html',
        '/photo/abc/index.html' => '/photo/abc/index.html',
        '/_astro/app.abc123.js' => '/_astro/app.abc123.js',
        '/data/search.json' => '/data/search.json',
        '/data/search.json?x=1' => '/data/search.json',
        '/Caps.HTML' => '/Caps.HTML',
        '/inside-link.html' => '/photo/abc/index.html', // the real file of a link that stays inside
    ];
    foreach ($expect as $uri => $relative) {
        $found = resolve_uri($f['root'], (string) $uri);
        assert_same('file', $found['kind'], $uri);
        assert_same($f['root'] . $relative, $found['file'], $uri);
    }
    assert_same('text/html; charset=utf-8', resolve_uri($f['root'], '/')['type']);
    assert_same('text/javascript; charset=utf-8', resolve_uri($f['root'], '/_astro/app.abc123.js')['type']);
    assert_same('application/json; charset=utf-8', resolve_uri($f['root'], '/data/search.json')['type']);
});

gate_test('paths: redirects an extensionless directory to its slash form, only when it has a page', function () {
    $f = paths_fixture();
    assert_same(['kind' => 'redirect', 'location' => '/photo/abc/'], resolve_uri($f['root'], '/photo/abc'));
    assert_same('notfound', resolve_uri($f['root'], '/photo')['kind'], 'a directory without index.html');
    assert_same('notfound', resolve_uri($f['root'], '/nothing')['kind']);
    assert_same('notfound', resolve_uri($f['root'], '/empty-dir')['kind']);
    assert_same('notfound', resolve_uri($f['root'], '/empty-dir/')['kind']);
    // The target is built from the decoded segments, re-encoded: nothing of the raw text is echoed.
    assert_same('/photo/abc/', resolve_uri($f['root'], '/photo/%61bc')['location'] ?? null);
});

gate_test('paths: hostile requests are all not found, and never reach a file outside the root', function () {
    $f = paths_fixture();
    $hostile = [
        // traversal, in every spelling
        '/../outside/secret.html', '/%2e%2e/outside/secret.html', '/%2E%2E/outside/secret.html', '/..%2foutside/secret.html',
        '/..%2Foutside/secret.html', '/%2e%2e%2foutside/secret.html', '/photo/../../outside/secret.html', '/photo/abc/../../../outside/secret.html',
        '/./index.html', '/photo/./abc/', '/photo/abc/.', '/photo/abc/..', '/..', '/.',
        // double encoding
        '/%252e%252e/outside/secret.html', '/%252e%252e%252foutside/secret.html', '/%25252e', '/photo%252fabc/',
        // slashes
        '//index.html', '/photo//abc/', '//', '///', '/photo/abc//',
        // backslashes, raw and encoded
        '/..\\outside\\secret.html', '/photo\\abc\\', '/%5c..%5coutside%5csecret.html', '/%5C', '/\\',
        // NUL and other control characters
        "/index.html\0.php", '/index.html%00', '/index.html%00.php', '/photo/abc/%00', '/%00', '/index.html%0a', '/index.html%0d%0a', '/%1f', '/%7f',
        // invalid or overlong UTF-8
        '/%c0%ae%c0%ae/outside/secret.html', '/%c0%af', '/%e0%80%af', '/%ff', '/%80',
        // malformed escapes stay literal and contain '%', which is refused
        '/%zz', '/%', '/%2', '/photo/%2e%2',
        // dotfiles and dot-directories
        '/.env', '/.git/config', '/.git/', '/.well-known/x.txt', '/photo/.hidden', '/%2eenv', '/%2egit/config',
        // extensions that are not on the allowlist
        '/shell.php', '/page.html.php', '/UPPER.PHP', '/archive.bak', '/noextension', '/gate.php', '/config.php', '/users.json.php',
        '/users.json', '/data/Users.JSON', '/data/users.json?x=1', '/shell.php/', '/shell.php/x', '/shell.php%00.html', '/index.html.php', '/index.html.',
        // links out of the root (file, folder, same-prefix sibling), and a link whose real name is not allowed
        '/link-out.html', '/linkdir/secret.html', '/sibling/leak.html', '/disguised.html', '/to-dotfile.html', '/to-dotdir.html', '/to-users.json',
        // not a path
        '', 'index.html', 'http://evil.example/index.html', '*',
        // too long
        '/' . str_repeat('a', 1100),
    ];
    foreach ($hostile as $uri) {
        $found = resolve_uri($f['root'], $uri);
        assert_same('notfound', $found['kind'], json_encode($uri) . ' gave ' . json_encode($found));
    }
});

gate_test('paths: a hostile path is rejected before it ever touches the file system', function () {
    foreach (['/..', '/a/../b', "/a\0b", '/a\\b', '/a//b', '/.env', '/%252e', '/%ff'] as $uri) {
        assert_same(null, gate_parse_path($uri), json_encode($uri));
    }
    assert_same(['segments' => [], 'trailing' => true], gate_parse_path('/'));
    assert_same(['segments' => ['a', 'b'], 'trailing' => false], gate_parse_path('/a/b'));
    assert_same(['segments' => ['a', 'b'], 'trailing' => true], gate_parse_path('/a/b/?q=../..'));
    assert_same(['segments' => ['a b', 'é'], 'trailing' => false], gate_parse_path('/a%20b/%C3%A9'));
    assert_same(['segments' => ['a+b'], 'trailing' => false], gate_parse_path('/a+b'), "'+' is not a space in a path");
});

gate_test('paths: a root that does not exist serves nothing', function () {
    $found = gate_resolve_file('/definitely/not/here', ['segments' => [], 'trailing' => true], GATE_SITE_TYPES, true);
    assert_same('notfound', $found['kind']);
});

gate_test('paths: the media folder serves media only, and no directory pages', function () {
    $base = temp_dir();
    mkdir($base . '/media/2026', 0700, true);
    file_put_contents($base . '/media/2026/a.avif', 'AVIF');
    file_put_contents($base . '/media/2026/page.html', 'HTML');
    file_put_contents($base . '/media/2026/index.html', 'HTML');
    file_put_contents($base . '/media/2026/data.json', '{}');
    $root = $base . '/media';
    $get = static fn (string $uri): array => gate_resolve_file($root, gate_parse_path($uri) ?? ['segments' => ['.x'], 'trailing' => false], GATE_MEDIA_TYPES, false);
    assert_same('file', $get('/2026/a.avif')['kind']);
    assert_same('image/avif', $get('/2026/a.avif')['type']);
    foreach (['/2026/page.html', '/2026/index.html', '/2026/', '/2026', '/', '/2026/data.json', '/2026/../../x', '/2026/a.avif/'] as $uri) {
        assert_same('notfound', $get($uri)['kind'], $uri);
    }
});

gate_test('paths: every content type is on the allowlist and nothing executable is', function () {
    foreach (['php', 'phtml', 'phar', 'htaccess', 'sh', 'cgi', 'pl', 'py', 'map', 'bak', 'sql', 'env', 'ini', 'log', 'zip', 'json5', 'shtml'] as $extension) {
        assert_true(!isset(GATE_SITE_TYPES[$extension]) && !isset(GATE_MEDIA_TYPES[$extension]), $extension);
    }
    assert_same(['html', 'json', 'js', 'css', 'xml', 'txt', 'svg', 'woff2', 'avif', 'jpg', 'jpeg', 'webp', 'png', 'ico', 'webmanifest'], array_keys(GATE_SITE_TYPES));
});
