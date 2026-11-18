<?php
declare(strict_types=1);

/* Runs every gate/tests/*_test.php. Exit code 0 only if all pass. */

error_reporting(E_ALL);
// A warning or notice in the code under test is a failure, not noise.
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if ((error_reporting() & $severity) === 0) {
        return false; // silenced with @ on purpose
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});

require __DIR__ . '/harness.php';
foreach (['token', 'next', 'paths', 'users', 'shares', 'config', 'ratelimit', 'http', 'handler'] as $lib) {
    require __DIR__ . '/../lib/' . $lib . '.php';
}
require __DIR__ . '/support.php';
foreach (glob(__DIR__ . '/*_test.php') ?: [] as $file) {
    require $file;
}
exit(gate_run_tests());
