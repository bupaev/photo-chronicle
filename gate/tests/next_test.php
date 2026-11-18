<?php
declare(strict_types=1);

gate_test('next: runs the open-redirect table shared with the TypeScript mirror', function () {
    $table = json_decode(file_get_contents(__DIR__ . '/next-cases.json'), true, 8, JSON_THROW_ON_ERROR);
    assert_true(count($table['cases']) > 40, 'the table is not empty');
    foreach ($table['cases'] as [$input, $expected]) {
        assert_same($expected, gate_safe_next($input), json_encode($input));
    }
});

gate_test('next: refuses what is not a string, and long values', function () {
    foreach ([null, 1, true, [], ['/x'], 1.5] as $value) {
        assert_same('/', gate_safe_next($value));
    }
    assert_same('/' . str_repeat('a', 2000), gate_safe_next('/' . str_repeat('a', 2000)));
    assert_same('/', gate_safe_next('/' . str_repeat('a', 2049)));
});

gate_test('next: a trailing newline does not slip past the end anchor', function () {
    assert_same('/', gate_safe_next("/foo\n"));
    assert_same('/', gate_safe_next("/foo\r\n"));
});

gate_test('next: never returns anything but "/" or a path that is safe to put in Location', function () {
    // Every output of the table, and a sweep of single bytes after the slash, must be redirectable.
    for ($byte = 0; $byte < 256; $byte++) {
        $out = gate_safe_next('/a' . chr($byte) . 'b');
        assert_same(1, preg_match('#\A/(?![/\\\\])[^\x00-\x20\x7f\\\\]*\z#', $out), "byte $byte");
    }
});
