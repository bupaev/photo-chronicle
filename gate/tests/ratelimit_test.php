<?php
declare(strict_types=1);

gate_test('ratelimit: blocks the fifth failure within the window and reports when it ends', function () {
    $state = temp_dir();
    $t = 1_000_000;
    for ($i = 0; $i < 4; $i++) {
        assert_same(0, gate_rl_retry_after($state, 'login', 'alice', $t + $i, 5, 900), "before failure $i");
        gate_rl_fail($state, 'login', 'alice', $t + $i, 900);
    }
    assert_same(0, gate_rl_retry_after($state, 'login', 'alice', $t + 4, 5, 900), 'four failures are not a block');
    gate_rl_fail($state, 'login', 'alice', $t + 4, 900);
    // Five failures: blocked until the OLDEST of them leaves the window.
    assert_same(900 - 5, gate_rl_retry_after($state, 'login', 'alice', $t + 5, 5, 900));
    assert_same(1, gate_rl_retry_after($state, 'login', 'alice', $t + 899, 5, 900));
    assert_same(0, gate_rl_retry_after($state, 'login', 'alice', $t + 900, 5, 900), 'the first failure expired: four are left');
});

gate_test('ratelimit: keys and kinds are independent', function () {
    $state = temp_dir();
    for ($i = 0; $i < 5; $i++) {
        gate_rl_fail($state, 'ip', 'v4:cb007107', 100 + $i, 900);
    }
    assert_true(gate_rl_retry_after($state, 'ip', 'v4:cb007107', 110, 5, 900) > 0);
    assert_same(0, gate_rl_retry_after($state, 'ip', 'v4:cb007108', 110, 5, 900), 'another address');
    assert_same(0, gate_rl_retry_after($state, 'login', 'v4:cb007107', 110, 5, 900), 'another kind with the same key text');
});

gate_test('ratelimit: a reset forgets the failures', function () {
    $state = temp_dir();
    for ($i = 0; $i < 5; $i++) {
        gate_rl_fail($state, 'login', 'alice', 100 + $i, 900);
    }
    assert_true(gate_rl_retry_after($state, 'login', 'alice', 110, 5, 900) > 0);
    gate_rl_reset($state, 'login', 'alice');
    assert_same(0, gate_rl_retry_after($state, 'login', 'alice', 110, 5, 900));
});

gate_test('ratelimit: checking an unseen key creates no file', function () {
    $state = temp_dir();
    gate_rl_retry_after($state, 'login', 'whoever', 100, 5, 900);
    assert_same([], glob($state . '/*') ?: []);
});

gate_test('ratelimit: the key is hashed, so odd logins cannot reach the file system', function () {
    $state = temp_dir();
    gate_rl_fail($state, 'login', "../../etc/passwd\0", 100, 900);
    $files = glob($state . '/*') ?: [];
    assert_same(1, count($files));
    assert_same(1, preg_match('#/rl-login-[0-9a-f]{64}\.json\z#', $files[0]));
});

gate_test('ratelimit: the sweep removes only files that have been quiet for a window', function () {
    $state = temp_dir();
    gate_rl_fail($state, 'login', 'old', 100, 900);
    gate_rl_fail($state, 'login', 'new', 100, 900);
    touch(gate_rl_file($state, 'login', 'old'), 1000);
    touch(gate_rl_file($state, 'login', 'new'), 1000 + 900);
    $removed = gate_rl_sweep($state, 1000 + 900 + 61, 900);
    assert_same(1, $removed);
    assert_true(!is_file(gate_rl_file($state, 'login', 'old')), 'the quiet file is gone');
    assert_true(is_file(gate_rl_file($state, 'login', 'new')), 'a recent file stays');
});

gate_test('ratelimit: concurrent failures are all counted (exclusive lock)', function () {
    if (!function_exists('pcntl_fork')) {
        // Without fork: at least hold the lock from a second handle and see that the update waits.
        $state = temp_dir();
        $file = gate_rl_file($state, 'login', 'x');
        gate_rl_fail($state, 'login', 'x', 100, 900);
        $first = fopen($file, 'c+');
        assert_true(flock($first, LOCK_EX));
        $second = fopen($file, 'c+');
        assert_true(!flock($second, LOCK_EX | LOCK_NB), 'a second writer cannot get the lock while one holds it');
        flock($first, LOCK_UN);
        assert_true(flock($second, LOCK_EX | LOCK_NB));
        return;
    }
    $state = temp_dir();
    $children = [];
    for ($i = 0; $i < 8; $i++) {
        $pid = pcntl_fork();
        if ($pid === 0) {
            for ($j = 0; $j < 10; $j++) {
                gate_rl_fail($state, 'login', 'shared', 1000, 900);
            }
            exit(0);
        }
        $children[] = $pid;
    }
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $status);
    }
    $times = json_decode((string) file_get_contents(gate_rl_file($state, 'login', 'shared')), true);
    assert_same(80, count($times));
});

gate_test('ratelimit: an unusable state folder fails closed with an exception', function () {
    $dir = temp_dir();
    file_put_contents($dir . '/a-file', 'x');
    $threw = false;
    try {
        gate_rl_retry_after($dir . '/a-file/state', 'login', 'x', 100, 5, 900);
    } catch (RuntimeException $e) {
        $threw = true;
    }
    assert_true($threw);
});

gate_test('ratelimit: an IPv6 address is keyed by its /64, a malformed one by one shared key', function () {
    assert_same(gate_rl_ip_key('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), gate_rl_ip_key('2001:db8:1:2:1:2:3:4'));
    assert_true(gate_rl_ip_key('2001:db8:1:2::1') !== gate_rl_ip_key('2001:db8:1:3::1'));
    assert_same('v4:cb007107', gate_rl_ip_key('203.0.113.7'));
    assert_same('invalid', gate_rl_ip_key('not an ip'));
    assert_same('invalid', gate_rl_ip_key(''));
});
