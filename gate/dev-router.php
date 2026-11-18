<?php
declare(strict_types=1);

/*
 * The router of the LOCAL test server (docs/development.md); never deployed.
 *
 *     CHRONICLE_GATE_DEV_PRIVATE_DIR=<folder with config.php, users.json, state/> \
 *       php -S 127.0.0.1:4401 -t <the public build> gate/dev-router.php
 *
 * It does what the Apache of the live host does with gate/htaccess: the requests that file routes
 * to PHP run the gate (the same code, loaded from this repository instead of the private folder),
 * the others are served as plain files from the document root. The routing comes from reading
 * gate/htaccess itself (gate/dev/rewrite.php), not from a second copy of the rules.
 */

$privateDir = getenv('CHRONICLE_GATE_DEV_PRIVATE_DIR');
if (!is_string($privateDir) || $privateDir === '' || $privateDir[0] !== '/') {
    http_response_code(500);
    error_log('[chronicle-gate-dev] CHRONICLE_GATE_DEV_PRIVATE_DIR must be an absolute path');
    echo "Dev router is not configured\n";
    return true;
}

foreach (['token', 'next', 'paths', 'users', 'shares', 'config', 'ratelimit', 'http', 'handler'] as $lib) {
    require __DIR__ . '/lib/' . $lib . '.php';
}
require __DIR__ . '/dev/rewrite.php';

$rules = dev_rewrite_parse((string) file_get_contents(__DIR__ . '/htaccess'));
$path = gate_raw_path((string) $_SERVER['REQUEST_URI']);
$route = dev_rewrite_route($rules, strtoupper((string) $_SERVER['REQUEST_METHOD']), $path, $_SERVER['HTTP_COOKIE'] ?? null);

if ($route === 'forbidden') {
    http_response_code(403);
    echo "Forbidden\n";
    return true;
}
if ($route === 'gate') {
    gate_run($privateDir, (string) $_SERVER['DOCUMENT_ROOT']);
    return true;
}
// A plain file: let the built-in server serve it from the document root (false = "not handled") when
// there is one. Where Apache answers 404 for what is not there, so does this: php -S alone would answer
// some such requests with the home page, which a test could mistake for success.
if (!dev_static_exists((string) $_SERVER['DOCUMENT_ROOT'], $path)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Not found\n";
    return true;
}
return false;

/**
 * Whether `$path` names a file, or a folder with an index.html, under the document root. Links are
 * followed (the e2e and `preview:local` builds link their media folder in, as a host with
 * FollowSymLinks would); a `..` segment never is, whatever the spelling.
 */
function dev_static_exists(string $root, string $path): bool
{
    $decoded = rawurldecode($path);
    if (str_contains($decoded, "\0") || str_contains($decoded, '\\') || in_array('..', explode('/', $decoded), true)) {
        return false;
    }
    $file = rtrim($root, '/') . '/' . ltrim($decoded, '/');
    return is_file($file) || is_file(rtrim($file, '/') . '/index.html');
}
