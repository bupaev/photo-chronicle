<?php
declare(strict_types=1);

/*
 * A tiny test harness (no Composer, no PHPUnit): `gate_test('name', function () { ... })` and the
 * assertions below. Run by `php gate/tests/run.php` (`pnpm test:php`, which `pnpm test` runs too).
 */

$GLOBALS['gate_tests'] = [];
$GLOBALS['gate_assertions'] = 0;

function gate_test(string $name, callable $body): void
{
    $GLOBALS['gate_tests'][] = [$name, $body];
}

class GateAssertionFailed extends RuntimeException
{
}

function assert_same(mixed $expected, mixed $actual, string $message = ''): void
{
    $GLOBALS['gate_assertions']++;
    if ($expected !== $actual) {
        throw new GateAssertionFailed(
            ($message !== '' ? $message . ': ' : '') . 'expected ' . json_encode($expected, JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR)
            . ', got ' . json_encode($actual, JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR)
        );
    }
}

function assert_true(bool $condition, string $message = ''): void
{
    assert_same(true, $condition, $message);
}

/** Makes a fresh temporary folder (removed at the end of the run). */
function temp_dir(): string
{
    $dir = sys_get_temp_dir() . '/chronicle-gate-test-' . bin2hex(random_bytes(6));
    mkdir($dir, 0700, true);
    $GLOBALS['gate_temp_dirs'][] = $dir;
    return realpath($dir) ?: $dir;
}

function remove_tree(string $path): void
{
    if (is_link($path) || is_file($path)) {
        unlink($path);
        return;
    }
    foreach (scandir($path) ?: [] as $name) {
        if ($name !== '.' && $name !== '..') {
            remove_tree($path . '/' . $name);
        }
    }
    rmdir($path);
}

function gate_run_tests(): int
{
    $failed = 0;
    foreach ($GLOBALS['gate_tests'] as [$name, $body]) {
        try {
            $body();
            echo "ok   $name\n";
        } catch (Throwable $e) {
            $failed++;
            echo "FAIL $name\n     " . get_class($e) . ': ' . $e->getMessage() . "\n";
        }
    }
    foreach ($GLOBALS['gate_temp_dirs'] ?? [] as $dir) {
        if (is_dir($dir)) {
            remove_tree($dir);
        }
    }
    $total = count($GLOBALS['gate_tests']);
    echo "\n" . ($total - $failed) . "/$total tests passed, " . $GLOBALS['gate_assertions'] . " assertions\n";
    return $failed === 0 ? 0 : 1;
}
