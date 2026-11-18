<?php
declare(strict_types=1);

function config_fails(array $overrides, string $needle): void
{
    $private = temp_dir();
    file_put_contents($private . '/config.php', '<?php return ' . var_export($overrides, true) . ';');
    try {
        gate_load_config($private, '/pub');
    } catch (RuntimeException $e) {
        assert_true(str_contains($e->getMessage(), $needle), $e->getMessage());
        assert_true(!str_contains($e->getMessage(), TEST_SECRET_HEX), 'the secret is never in a message');
        return;
    }
    assert_true(false, 'expected a failure: ' . json_encode($overrides));
}

gate_test('config: loads a valid configuration with the documented defaults', function () {
    $private = temp_dir();
    file_put_contents($private . '/config.php', '<?php return ' . var_export(['session_secret' => TEST_SECRET_HEX, 'site_origin' => TEST_ORIGIN], true) . ';');
    $config = gate_load_config($private, '/var/www/public_html');
    assert_same(hex2bin(TEST_SECRET_HEX), $config['secret']);
    assert_same(32, strlen($config['secret']));
    assert_same(30 * 86400, $config['session_seconds']);
    assert_same('__Host-pc_session', $config['cookie_name']);
    assert_same(true, $config['cookie_secure']);
    assert_same(5, $config['max_failures']);
    assert_same(900, $config['window_seconds']);
    assert_same($private . '/site', $config['site_dir']);
    assert_same($private . '/media-private', $config['private_media_dir']);
    assert_same($private . '/users.json', $config['users_file']);
    assert_same($private . '/state', $config['state_dir']);
    assert_same('/var/www/public_html', $config['public_dir']);
});

gate_test('config: refuses a missing, short or placeholder secret', function () {
    config_fails(['site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => '', 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => substr(TEST_SECRET_HEX, 0, 62), 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => substr(TEST_SECRET_HEX, 0, 63), 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => str_repeat('0', 64), 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => str_repeat('ab', 32), 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => 'z' . substr(TEST_SECRET_HEX, 1), 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => 12345, 'site_origin' => TEST_ORIGIN], 'session_secret');
    config_fails(['session_secret' => null, 'site_origin' => TEST_ORIGIN], 'session_secret');
});

gate_test('config: refuses a bad origin, and Secure cookies on a plain-http site', function () {
    foreach (['', 'photo.example.test', 'https://photo.example.test/', 'https://photo.example.test/x', 'ftp://x.test', 'https://PHOTO.example.test', 'https://a b.test', null] as $origin) {
        config_fails(['session_secret' => TEST_SECRET_HEX, 'site_origin' => $origin], 'site_origin');
    }
    config_fails(['session_secret' => TEST_SECRET_HEX, 'site_origin' => 'http://photo.example.test'], 'https');
});

gate_test('config: the local http test server may use an insecure cookie, under a plain name', function () {
    $private = temp_dir();
    file_put_contents($private . '/config.php', '<?php return ' . var_export([
        'session_secret' => TEST_SECRET_HEX, 'site_origin' => 'http://127.0.0.1:4401', 'cookie_secure' => false,
    ], true) . ';');
    $config = gate_load_config($private, '/pub');
    assert_same('pc_session', $config['cookie_name']);
    assert_same(false, $config['cookie_secure']);
});

gate_test('config: refuses out-of-range numbers and relative paths', function () {
    $base = ['session_secret' => TEST_SECRET_HEX, 'site_origin' => TEST_ORIGIN];
    config_fails($base + ['session_days' => 0], 'session_days');
    config_fails($base + ['session_days' => 400], 'session_days');
    config_fails($base + ['session_days' => '30'], 'session_days');
    config_fails($base + ['max_failures' => 0], 'max_failures');
    config_fails($base + ['window_seconds' => 5], 'max_failures');
    config_fails($base + ['site_dir' => 'relative/site'], 'site_dir');
    config_fails($base + ['users_file' => ''], 'users_file');
    config_fails($base + ['client_ip_header' => 'x-forwarded-for', 'trusted_proxies' => ['127.0.0.1']], 'client_ip_header');
    config_fails($base + ['client_ip_header' => 'HTTP_X_FORWARDED_FOR'], 'trusted_proxies');
    config_fails($base + ['trusted_proxies' => ['not an ip']], 'trusted_proxies');
    config_fails($base + ['max_state_files' => 5], 'max_state_files');
    config_fails($base + ['cookie_secure' => 'yes'], 'cookie_secure');
});

gate_test('config: a missing config file fails', function () {
    $threw = false;
    try {
        gate_load_config(temp_dir(), '/pub');
    } catch (RuntimeException $e) {
        $threw = true;
    }
    assert_true($threw);
});
