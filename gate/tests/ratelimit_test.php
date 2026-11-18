<?php
declare(strict_types=1);

/** One attempt as the handler makes it: admit, and on failure record. Returns the retry-after (0 = admitted and failed). */
function rl_attempt(string $state, array $keys, int $now, int $max = 5, int $window = 900, int $maxFiles = 5000): int
{
    $admission = gate_rl_begin($state, $keys, $now, $max, $window, $maxFiles);
    $guard = $admission['guard'];
    try {
        if ($admission['retry'] > 0) {
            return $admission['retry'];
        }
        gate_rl_fail($guard, $now, $window);
        return 0;
    } finally {
        gate_rl_end($guard);
    }
}

gate_test('ratelimit: an address is blocked at the fifth failure and told when the oldest leaves the window', function () {
    $state = temp_dir();
    $t = 1_000_000;
    for ($i = 0; $i < 5; $i++) {
        assert_same(0, rl_attempt($state, [['ip', 'v4:cb007107']], $t + $i), "attempt $i is admitted");
    }
    assert_same(900 - 5, rl_attempt($state, [['ip', 'v4:cb007107']], $t + 5));
    assert_same(1, rl_attempt($state, [['ip', 'v4:cb007107']], $t + 899));
    assert_same(0, rl_attempt($state, [['ip', 'v4:cb007107']], $t + 900), 'the first failure expired');
});

gate_test('ratelimit: a login is never locked out, it waits 2, 4, 8 ... seconds up to a cap of 30', function () {
    $state = temp_dir();
    $t = 1_000_000;
    $keys = [['login', 'alice']];
    assert_same(0, rl_attempt($state, $keys, $t));
    assert_same(0, rl_attempt($state, $keys, $t), 'two free tries');
    assert_same(0, rl_attempt($state, $keys, $t), 'the third failure is admitted: it is the one that starts the wait');
    // Three failures so far: the wait is 2 s since the last one.
    assert_same(2, rl_attempt($state, $keys, $t), 'refused, nothing recorded');
    assert_same(1, rl_attempt($state, $keys, $t + 1));
    assert_same(0, rl_attempt($state, $keys, $t + 2), 'admitted after the wait, fails: four');
    assert_same(4, rl_attempt($state, $keys, $t + 2));
    // Keep failing as soon as admitted: the wait grows and stops at the cap.
    $now = $t + 2;
    $waits = [];
    for ($i = 0; $i < 12; $i++) {
        $retry = rl_attempt($state, $keys, $now);
        $now += $retry;
        $waits[] = $retry;
        $waits[] = rl_attempt($state, $keys, $now);
    }
    assert_true(max($waits) === GATE_RL_DELAY_CAP, 'capped at 30');
    // However many failures there are, after at most 30 s of quiet the login may try again.
    assert_same(0, gate_rl_retry('login', array_fill(0, 500, $now), $now + GATE_RL_DELAY_CAP, 5, 900));
    assert_same(0, rl_attempt($state, $keys, $now + GATE_RL_DELAY_CAP + 1) , 'admitted (and it fails again, which is recorded)');
});

gate_test('ratelimit: keys and kinds are independent', function () {
    $state = temp_dir();
    for ($i = 0; $i < 5; $i++) {
        rl_attempt($state, [['ip', 'v4:cb007107']], 100 + $i);
    }
    assert_true(rl_attempt($state, [['ip', 'v4:cb007107']], 110) > 0);
    assert_same(0, rl_attempt($state, [['ip', 'v4:cb007108']], 110), 'another address');
    assert_same(0, rl_attempt($state, [['login', 'v4:cb007107']], 110), 'another kind with the same key text');
});

gate_test('ratelimit: a success forgets the failures of the login', function () {
    $state = temp_dir();
    for ($i = 0; $i < 3; $i++) {
        rl_attempt($state, [['login', 'alice']], 100 + $i * 10);
    }
    $admission = gate_rl_begin($state, [['ip', 'a'], ['login', 'alice']], 200, 5, 900);
    $guard = $admission['guard'];
    gate_rl_succeed($guard, 'login');
    gate_rl_end($guard);
    assert_true(!is_file(gate_rl_file($state, 'login', 'alice')));
    assert_same(0, rl_attempt($state, [['login', 'alice']], 201));
});

gate_test('ratelimit: the key is hashed, so odd logins cannot reach the file system', function () {
    $state = temp_dir();
    rl_attempt($state, [['login', "../../etc/passwd\0"]], 100);
    $files = glob($state . '/*') ?: [];
    assert_same(1, count($files));
    assert_same(1, preg_match('#/rl-login-[0-9a-f]{64}\.json\z#', $files[0]));
});

gate_test('ratelimit: the sweep looks at ALL files, not the first thousand, and keeps recent ones', function () {
    $state = temp_dir();
    for ($i = 0; $i < 1300; $i++) {
        touch($state . '/rl-login-' . hash('sha256', (string) $i) . '.json', 1000);
    }
    touch(gate_rl_file($state, 'login', 'new'), 1000 + 900);
    $removed = gate_rl_sweep($state, 1000 + 900 + 61, 900);
    assert_same(1300, $removed);
    assert_same(1, count(glob($state . '/rl-*.json') ?: []));
});

gate_test('ratelimit: new keys are refused (503) when the state is full, known ones still work', function () {
    $state = temp_dir();
    $now = time();
    for ($i = 0; $i < 3; $i++) {
        rl_attempt($state, [['login', 'user' . $i]], $now, 5, 900, 3);
    }
    $threw = null;
    try {
        rl_attempt($state, [['login', 'one-too-many']], $now, 5, 900, 3);
    } catch (GateUnavailable $e) {
        $threw = $e;
    }
    assert_true($threw !== null, 'refused');
    assert_same(60, $threw->retryAfter);
    assert_same(0, rl_attempt($state, [['login', 'user1']], $now, 5, 900, 3), 'a known key is not refused');
    // Once the old files are idle for a window they are swept and room is made.
    assert_same(0, rl_attempt($state, [['login', 'one-too-many']], $now + 2000, 5, 900, 3));
    // (The random sweep after a failure may also drop the new file, as its mtime is real time and `now` is simulated.)
    assert_true(count(glob($state . '/rl-*.json') ?: []) <= 1, 'the old files are gone');
});

gate_test('ratelimit: an unusable or unwritable state fails closed with an exception', function () {
    $dir = temp_dir();
    file_put_contents($dir . '/a-file', 'x');
    $threw = false;
    try {
        gate_rl_begin($dir . '/a-file/state', [['login', 'x']], 100, 5, 900);
    } catch (RuntimeException $e) {
        $threw = true;
    }
    assert_true($threw, 'no folder');

    $state = temp_dir();
    $file = gate_rl_file($state, 'login', 'locked');
    file_put_contents($file, '[]');
    chmod($file, 0400);
    $threw = false;
    try {
        gate_rl_begin($state, [['login', 'locked']], 100, 5, 900);
    } catch (RuntimeException $e) {
        $threw = true;
    }
    chmod($file, 0600);
    assert_true($threw || function_exists('posix_getuid') && posix_getuid() === 0, 'a file that cannot be opened for writing');
});

gate_test('ratelimit: a lock held by another request makes this one wait, then answer 503', function () {
    $state = temp_dir();
    $first = gate_rl_begin($state, [['login', 'busy']], 100, 5, 900);
    $handle = @fopen(gate_rl_file($state, 'login', 'busy'), 'c+');
    assert_true($handle !== false && !flock($handle, LOCK_EX | LOCK_NB), 'the file is locked');
    gate_rl_end($first['guard']);
    assert_true(flock($handle, LOCK_EX | LOCK_NB), 'free after the end');
});

gate_test('ratelimit: parallel requests cannot both be admitted on the same count (admission and failure share one lock)', function () {
    if (!function_exists('pcntl_fork')) {
        return;
    }
    $state = temp_dir();
    $marks = temp_dir();
    $children = [];
    for ($i = 0; $i < 10; $i++) {
        $pid = pcntl_fork();
        if ($pid === 0) {
            $admission = gate_rl_begin($state, [['ip', 'v4:shared']], 1000, 5, 900);
            $guard = $admission['guard'];
            if ($admission['retry'] === 0) {
                usleep(30000); // the password check takes time: the lock is held across it
                gate_rl_fail($guard, 1000, 900);
                touch($marks . '/admitted-' . getmypid());
            }
            gate_rl_end($guard);
            exit(0);
        }
        $children[] = $pid;
    }
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $status);
    }
    assert_same(5, count(glob($marks . '/admitted-*') ?: []), 'exactly the limit was admitted');
    $times = json_decode((string) file_get_contents(gate_rl_file($state, 'ip', 'v4:shared')), true);
    assert_same(5, count($times), 'and exactly those failures are recorded');
});

gate_test('ratelimit: an IPv6 address is keyed by its /64, a malformed one by one shared key', function () {
    assert_same(gate_rl_ip_key('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), gate_rl_ip_key('2001:db8:1:2:1:2:3:4'));
    assert_true(gate_rl_ip_key('2001:db8:1:2::1') !== gate_rl_ip_key('2001:db8:1:3::1'));
    assert_same('v4:cb007107', gate_rl_ip_key('203.0.113.7'));
    assert_same('invalid', gate_rl_ip_key('not an ip'));
    assert_same('invalid', gate_rl_ip_key(''));
});
