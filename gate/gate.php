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

foreach (['token', 'next', 'paths', 'users', 'config', 'ratelimit', 'http', 'handler'] as $chronicleLib) {
    require $chroniclePrivateDir . '/gate/lib/' . $chronicleLib . '.php';
}

gate_run($chroniclePrivateDir, __DIR__);
