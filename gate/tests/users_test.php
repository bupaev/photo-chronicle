<?php
declare(strict_types=1);

gate_test('users: password_verify accepts the right password and refuses a wrong one', function () {
    $hash = test_hash('correct horse battery');
    assert_true(gate_verify_password('correct horse battery', $hash));
    assert_true(!gate_verify_password('correct horse batter', $hash));
    assert_true(!gate_verify_password('', $hash));
    assert_true(!gate_verify_password('Correct horse battery', $hash));
});

gate_test('users: the libsodium fallback reads the same hash', function () {
    if (!function_exists('sodium_crypto_pwhash_str_verify')) {
        return; // the test host has no sodium; the live one is documented to
    }
    $hash = test_hash('correct horse battery');
    assert_true(gate_verify_password('correct horse battery', $hash, true));
    assert_true(!gate_verify_password('wrong', $hash, true));
    assert_true(!gate_verify_password('x', 'not a hash', true));
});

gate_test('users: the dummy hash is a valid Argon2id hash with the cost of the real ones', function () {
    $info = password_get_info(GATE_DUMMY_HASH);
    assert_same('argon2id', $info['algoName']);
    assert_same(['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1], $info['options']);
    // It verifies (to false) without error: a failure here would be an error 500 on every unknown login.
    assert_same(false, gate_verify_password('anything', GATE_DUMMY_HASH));
});

gate_test('users: loads what the CLI writes and refuses anything else', function () {
    $dir = temp_dir();
    $write = static function (string $json) use ($dir): string {
        file_put_contents($dir . '/u.json', $json);
        return $dir . '/u.json';
    };
    $h = GATE_DUMMY_HASH;
    $e2 = ep(2);
    $e1 = ep(1);
    $users = gate_load_users($write('{"version":2,"users":{"alice":{"hash":"' . $h . '","epoch":"' . $e2 . '","created":"x"}}}'));
    assert_same(['alice' => ['hash' => $h, 'epoch' => $e2]], $users);
    assert_same([], gate_load_users($write('{"version":2,"users":{}}')));

    $bad = [
        'not json', '[]', '{"version":1,"users":{}}', '{"version":3,"users":{}}', '{"version":2}', '{"version":2,"users":["x"]}', '{"version":2,"users":"x"}',
        '{"version":2,"users":{"Alice":{"hash":"' . $h . '","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"a b":{"hash":"' . $h . '","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"","epoch":"' . $e1 . '"}}}',
        // Only the CLI's own Argon2id parameters are accepted: no other algorithm, no weaker cost, no plain text.
        '{"version":2,"users":{"alice":{"hash":"plaintext","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"' . str_replace('m=19456,t=2,p=1', 'm=8,t=1,p=1', $h) . '","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"' . str_replace('$argon2id$', '$argon2i$', $h) . '","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"' . str_replace('v=19', 'v=16', $h) . '","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"' . $h . 'x","epoch":"' . $e1 . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234","epoch":"' . $e1 . '"}}}',
        // The epoch is a 128-bit generation id (32 lowercase hex digits): never a number, never another text.
        '{"version":2,"users":{"alice":{"hash":"' . $h . '","epoch":1}}}',
        '{"version":2,"users":{"alice":{"hash":"' . $h . '","epoch":"1"}}}',
        '{"version":2,"users":{"alice":{"hash":"' . $h . '","epoch":"' . strtoupper(ep(255)) . '"}}}',
        '{"version":2,"users":{"alice":{"hash":"' . $h . '"}}}',
        '{"version":2,"users":{"alice":"x"}}',
    ];
    foreach ($bad as $json) {
        $threw = false;
        try {
            gate_load_users($write($json));
        } catch (RuntimeException $e) {
            $threw = true;
        }
        assert_true($threw, $json);
    }
    $threw = false;
    try {
        gate_load_users($dir . '/missing.json');
    } catch (RuntimeException $e) {
        $threw = true;
    }
    assert_true($threw, 'missing file fails closed');
});
