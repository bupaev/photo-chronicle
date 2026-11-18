<?php
declare(strict_types=1);

/*
 * The login gate's entry point, the only PHP file in the public docroot (.htaccess routes to it).
 * It holds no logic: it loads the code from the private folder, outside the docroot, so nearly
 * nothing of the gate can be fetched or read through the web server, and updating the gate does not
 * touch the docroot.
 *
 * `pnpm gate:config` writes this file with the path of the private folder filled in
 * (CHRONICLE_GATE_PRIVATE_DIR); the placeholder below makes the unfilled file refuse to run.
 * The list of libraries is explicit and in dependency order: no glob, so a stray file dropped into
 * the folder is never loaded.
 */
$chroniclePrivateDir = '__PRIVATE_DIR__';

/*
 * Error handling comes FIRST, before any `require`: whatever goes wrong while loading the gate (a
 * missing or half-uploaded file, a syntax error, a warning) must end in a plain "Server error", never
 * in PHP's own message, which would print paths and could print source. Errors go to the log only.
 */
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);
$chronicleFail = static function (): void {
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: private, no-store');
        header('X-LiteSpeed-Cache-Control: no-cache');
    }
    echo "Server error\n";
};
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    // Deprecations of a newer PHP are logged, not fatal; a silenced (@) call stays silent.
    if ((error_reporting() & $severity) === 0 || ($severity & (E_DEPRECATED | E_USER_DEPRECATED)) !== 0) {
        return false;
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});
set_exception_handler(static function (Throwable $error) use ($chronicleFail): void {
    error_log('[chronicle-gate] ' . get_class($error) . ': ' . $error->getMessage());
    $chronicleFail();
});
register_shutdown_function(static function () use ($chronicleFail): void {
    $last = error_get_last();
    if ($last !== null && ($last['type'] & (E_ERROR | E_PARSE | E_CORE_ERROR | E_COMPILE_ERROR)) !== 0) {
        $chronicleFail();
    }
});

foreach (['token', 'next', 'paths', 'users', 'shares', 'config', 'ratelimit', 'http', 'handler'] as $chronicleLib) {
    require $chroniclePrivateDir . '/gate/lib/' . $chronicleLib . '.php';
}

gate_run($chroniclePrivateDir, __DIR__);
