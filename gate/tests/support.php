<?php
declare(strict_types=1);

/** Shared fixtures of the handler and configuration tests. */

const TEST_SECRET_HEX = '3a7f09c4d1e8b25f6a90c37d84e1b6f2a5c9087d3e4f1b6a2c8d5e9f0a7b3c41';
const TEST_ORIGIN = 'https://photo.example.test';

/** An Argon2id hash with the cost the CLI uses (and the dummy hash has). */
function test_hash(string $password): string
{
    return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1]);
}

/**
 * A complete private folder (config, users, state), a full site, a public site and private media,
 * with a user 'alice' (password 'correct horse battery') and one 'bob'.
 *
 * @return array<string, mixed> the config and the places, see the keys
 */
function make_gate(array $configOverrides = []): array
{
    static $aliceHash = null;
    static $bobHash = null;
    $aliceHash ??= test_hash('correct horse battery');
    $bobHash ??= test_hash('another long password');

    $private = temp_dir();
    $public = temp_dir();
    foreach ([$private . '/site/photo/secret-1', $private . '/site/login', $private . '/site/_astro', $private . '/site/data', $private . '/media-private/2026',
              $public . '/photo/public-1', $public . '/_astro', $public . '/login', $public . '/media/2026', $public . '/data'] as $dir) {
        mkdir($dir, 0700, true);
    }
    file_put_contents($private . '/site/index.html', 'FULL HOME');
    file_put_contents($private . '/site/404.html', 'FULL 404');
    file_put_contents($private . '/site/photo/secret-1/index.html', 'FULL SECRET PHOTO');
    file_put_contents($private . '/site/data/search.json', '["secret-1","public-1"]');
    file_put_contents($private . '/site/_astro/full.111.js', 'FULL JS');
    file_put_contents($private . '/site/login/index.html', 'FULL LOGIN');
    file_put_contents($private . '/media-private/2026/secret-1.w400.abcd1234.avif', 'PRIVATE AVIF');
    file_put_contents($private . '/media-private/2026/notes.txt', 'NOT MEDIA');
    file_put_contents($private . '/config.php', '<?php return [];'); // present, as on the server; must never be served
    file_put_contents($public . '/index.html', 'PUBLIC HOME');
    file_put_contents($public . '/404.html', 'PUBLIC 404');
    file_put_contents($public . '/photo/public-1/index.html', 'PUBLIC PHOTO');
    file_put_contents($public . '/data/search.json', '["public-1"]');
    file_put_contents($public . '/_astro/public.222.js', 'PUBLIC JS');
    file_put_contents($public . '/login/index.html', 'PUBLIC LOGIN');
    file_put_contents($public . '/media/2026/public-1.w400.abcd1234.avif', 'PUBLIC AVIF');
    file_put_contents($public . '/gate.php', '<?php echo "x";');
    file_put_contents($public . '/.htaccess', 'RewriteEngine On');

    $users = ['version' => 2, 'users' => [
        'alice' => ['hash' => $aliceHash, 'epoch' => ep(1), 'created' => '2026-01-01T00:00:00Z'],
        'bob' => ['hash' => $bobHash, 'epoch' => ep(4), 'created' => '2026-01-01T00:00:00Z'],
    ]];
    file_put_contents($private . '/users.json', json_encode($users));
    file_put_contents($private . '/config.php', '<?php return ' . var_export([
        'session_secret' => TEST_SECRET_HEX,
        'site_origin' => TEST_ORIGIN,
    ] + $configOverrides, true) . ';');

    return [
        'private' => $private,
        'public' => $public,
        'config' => gate_load_config($private, $public),
    ];
}

/** A request array as gate_request_from_globals() builds it. */
function make_request(string $method, string $uri, array $extra = []): array
{
    return $extra + [
        'method' => $method,
        'uri' => $uri,
        'query' => [],
        'post' => [],
        'origin' => null,
        'sec_fetch_site' => null,
        'cookie' => null,
        'share_cookie' => null,
        'if_none_match' => null,
        'range' => null,
        'if_range' => null,
        'ip' => '203.0.113.7',
    ];
}

/** The session cookie value of a response (the first Set-Cookie), or null. */
function cookie_value(array $response, string $name = '__Host-pc_session'): ?string
{
    foreach ($response['cookies'] as $cookie) {
        if (str_starts_with($cookie, $name . '=')) {
            $value = explode(';', substr($cookie, strlen($name) + 1))[0];
            return $value === '' ? null : $value;
        }
    }
    return null;
}

/** A generation id as the CLI writes them (32 hex digits); the tests use small numbers to tell them apart. */
function ep(int $n): string
{
    return str_pad(dechex($n), 32, '0', STR_PAD_LEFT);
}

function token_for(array $config, string $login, int|string $epoch, int $now, int $lifetime = 3600): string
{
    return gate_token_issue($login, is_int($epoch) ? ep($epoch) : $epoch, $now + $lifetime, $config['secret']);
}

/** The body of a response, reading the file if it is one. */
function body_of(array $response): string
{
    return $response['file'] !== null ? (string) file_get_contents($response['file']) : $response['body'];
}
