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
    $users = gate_load_users($write('{"version":1,"users":{"alice":{"hash":"h","epoch":2,"created":"x"}}}'));
    assert_same(['alice' => ['hash' => 'h', 'epoch' => 2]], $users);
    assert_same([], gate_load_users($write('{"version":1,"users":{}}')));

    $bad = [
        'not json', '[]', '{"version":2,"users":{}}', '{"version":1}', '{"version":1,"users":["x"]}', '{"version":1,"users":"x"}',
        '{"version":1,"users":{"Alice":{"hash":"h","epoch":1}}}',
        '{"version":1,"users":{"a b":{"hash":"h","epoch":1}}}',
        '{"version":1,"users":{"alice":{"hash":"","epoch":1}}}',
        '{"version":1,"users":{"alice":{"hash":"h","epoch":0}}}',
        '{"version":1,"users":{"alice":{"hash":"h","epoch":"1"}}}',
        '{"version":1,"users":{"alice":{"epoch":1}}}',
        '{"version":1,"users":{"alice":"x"}}',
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
