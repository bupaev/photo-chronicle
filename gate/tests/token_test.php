<?php
declare(strict_types=1);

$secret = str_repeat("\x01\x02\x03\x04", 8);
$now = 1_700_000_000;

gate_test('token: a fresh token verifies and gives its payload back', function () use ($secret, $now) {
    $token = gate_token_issue('alice', ep(3), $now + 100, $secret);
    assert_same(['login' => 'alice', 'exp' => $now + 100, 'epoch' => ep(3)], gate_token_verify($token, $secret, $now));
});

gate_test('token: has the documented shape payload.signature in base64url', function () use ($secret, $now) {
    $token = gate_token_issue('alice', ep(1), $now + 100, $secret);
    assert_same(1, preg_match('/\A[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\z/', $token));
    [$payload] = explode('.', $token);
    assert_same(['login' => 'alice', 'exp' => $now + 100, 'epoch' => ep(1)], json_decode(gate_b64url_decode($payload), true));
});

gate_test('token: is refused at and after its expiry, accepted the second before', function () use ($secret, $now) {
    $token = gate_token_issue('alice', ep(1), $now + 100, $secret);
    assert_true(gate_token_verify($token, $secret, $now + 99) !== null);
    assert_same(null, gate_token_verify($token, $secret, $now + 100));
    assert_same(null, gate_token_verify($token, $secret, $now + 101));
});

gate_test('token: is refused under another secret', function () use ($secret, $now) {
    $token = gate_token_issue('alice', ep(1), $now + 100, $secret);
    assert_same(null, gate_token_verify($token, str_repeat('x', 32), $now));
});

gate_test('token: any change to the payload or the signature is refused', function () use ($secret, $now) {
    $token = gate_token_issue('alice', ep(1), $now + 100, $secret);
    [$payload, $signature] = explode('.', $token);
    // A forged payload (another login, a later expiry, another epoch) under the old signature.
    foreach ([
        ['login' => 'bob', 'exp' => $now + 100, 'epoch' => ep(1)],
        ['login' => 'alice', 'exp' => $now + 999999, 'epoch' => ep(1)],
        ['login' => 'alice', 'exp' => $now + 100, 'epoch' => ep(2)],
    ] as $forged) {
        $text = gate_b64url_encode(json_encode($forged));
        assert_same(null, gate_token_verify($text . '.' . $signature, $secret, $now));
    }
    // Flipped characters in either part.
    foreach ([0, 5, strlen($payload) - 1] as $i) {
        $bad = $payload;
        $bad[$i] = $bad[$i] === 'A' ? 'B' : 'A';
        assert_same(null, gate_token_verify($bad . '.' . $signature, $secret, $now), "payload char $i");
    }
    foreach ([0, 10, strlen($signature) - 1] as $i) {
        $bad = $signature;
        $bad[$i] = $bad[$i] === 'A' ? 'B' : 'A';
        assert_same(null, gate_token_verify($payload . '.' . $bad, $secret, $now), "signature char $i");
    }
});

gate_test('token: is signed with a context, so a plain HMAC of the payload is not a session', function () use ($secret, $now) {
    $payload = gate_b64url_encode(json_encode(['login' => 'alice', 'exp' => $now + 100, 'epoch' => ep(1)]));
    $plain = gate_b64url_encode(hash_hmac('sha256', $payload, $secret, true));
    assert_same(null, gate_token_verify($payload . '.' . $plain, $secret, $now));
});

gate_test('token: refuses malformed values', function () use ($secret, $now) {
    $good = gate_token_issue('alice', ep(1), $now + 100, $secret);
    foreach (['', '.', 'a.b.c', $good . '.', '.' . $good, $good . 'x', str_repeat('A', 2000), "a\0b.c", ' ' . $good, $good . "\n"] as $bad) {
        assert_same(null, gate_token_verify($bad, $secret, $now), json_encode(substr($bad, 0, 20)));
    }
});

gate_test('token: refuses a validly signed payload of the wrong shape', function () use ($secret, $now) {
    $sign = static function (string $json) use ($secret): string {
        $payload = gate_b64url_encode($json);
        return $payload . '.' . gate_b64url_encode(gate_token_mac($payload, $secret));
    };
    $bad = [
        'not json', '[]', '"alice"', 'null', '{}',
        '{"login":"alice","exp":' . ($now + 100) . '}',
        '{"login":"alice","exp":' . ($now + 100) . ',"epoch":"' . ep(1) . '","extra":1}',
        '{"login":1,"exp":' . ($now + 100) . ',"epoch":"' . ep(1) . '"}',
        '{"login":"Alice","exp":' . ($now + 100) . ',"epoch":"' . ep(1) . '"}',
        '{"login":"a b","exp":' . ($now + 100) . ',"epoch":"' . ep(1) . '"}',
        '{"login":"","exp":' . ($now + 100) . ',"epoch":"' . ep(1) . '"}',
        '{"login":"alice","exp":"' . ($now + 100) . '","epoch":1}',
        '{"login":"alice","exp":' . ($now + 100) . '.5,"epoch":1}',
        '{"login":"alice","exp":' . ($now + 100) . ',"epoch":"1"}',
        '{"login":"alice","exp":' . ($now + 100) . ',"epoch":1}',
        '{"login":"alice","exp":' . ($now + 100) . ',"epoch":"' . strtoupper(ep(255)) . '"}',
        '{"login":"alice","exp":' . ($now + 100) . ',"epoch":"' . substr(ep(1), 1) . '"}',
        '{"login":"alice","exp":' . ($now + 100) . ',"epoch":true}',
    ];
    foreach ($bad as $json) {
        assert_same(null, gate_token_verify($sign($json), $secret, $now), $json);
    }
    // The control: the same shape, correct, is accepted.
    assert_true(gate_token_verify($sign('{"login":"alice","exp":' . ($now + 100) . ',"epoch":"' . ep(1) . '"}'), $secret, $now) !== null);
});

gate_test('token: base64url decoding is strict and canonical', function () {
    assert_same('hello', gate_b64url_decode(gate_b64url_encode('hello')));
    foreach (['', 'aGVsbG8=', 'aGVs bG8', 'aGVsbG9', "aGVsbG8\n", 'a+b/', 'aGVsbG8.'] as $bad) {
        assert_same(null, gate_b64url_decode($bad), json_encode($bad));
    }
});
