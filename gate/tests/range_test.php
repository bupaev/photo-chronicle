<?php
declare(strict_types=1);

// Byte ranges and video in the private media folder. The ten bytes are all different, so a wrong slice shows.
const RANGE_URI = '/media/private/2026/clip.mp4';
const RANGE_BYTES = '0123456789';

function range_gate(): array
{
    $gate = make_gate();
    file_put_contents($gate['private'] . '/media-private/2026/clip.mp4', RANGE_BYTES);
    return $gate;
}

/** The response to a GET with a Range header (and optionally If-Range), signed in. */
function ranged(array $gate, ?string $range, array $extra = [], string $uri = RANGE_URI): array
{
    return get($gate, $uri, signed_in($gate), ['range' => $range] + $extra);
}

/** What gate_emit() streams for a response: the body, captured (gate_emit itself cleans every buffer, so the part is read through its streaming function). */
function emitted_body(array $response): string
{
    if (!isset($response['range'])) {
        return body_of($response);
    }
    $handle = fopen((string) $response['file'], 'rb');
    ob_start();
    try {
        gate_stream_range($handle, $response['range'][0], $response['range'][1]);
    } finally {
        $output = (string) ob_get_clean();
        fclose($handle);
    }
    return $output;
}

gate_test('range: a whole file is 200 with Accept-Ranges', function () {
    $gate = range_gate();
    $response = ranged($gate, null);
    assert_same(200, $response['status']);
    assert_same('bytes', $response['headers']['Accept-Ranges']);
    assert_same('video/mp4', $response['headers']['Content-Type']);
    assert_same(RANGE_BYTES, body_of($response));
    assert_true(!isset($response['headers']['Content-Range']));
    assert_same('bytes', get($gate, '/_astro/full.111.js', signed_in($gate))['headers']['Accept-Ranges'], 'site files too');
});

gate_test('range: one range is a 206 with exactly those bytes', function () {
    $gate = range_gate();
    $cases = [
        'bytes=0-1' => ['0-1', '01'],
        'bytes=3-6' => ['3-6', '3456'],
        'bytes=4-' => ['4-9', '456789'],
        'bytes=-3' => ['7-9', '789'],
        'bytes=-99' => ['0-9', RANGE_BYTES],
        'bytes=2-99' => ['2-9', '23456789'],
        'bytes=9-9' => ['9-9', '9'],
        'bytes=0-0' => ['0-0', '0'],
        ' bytes=1-2 ' => ['1-2', '12'],
        'BYTES=1-2' => ['1-2', '12'],
    ];
    foreach ($cases as $header => [$span, $bytes]) {
        $response = ranged($gate, $header);
        assert_same(206, $response['status'], $header);
        assert_same('bytes ' . $span . '/10', $response['headers']['Content-Range'], $header);
        assert_same((string) strlen($bytes), $response['headers']['Content-Length'], $header);
        assert_same('bytes', $response['headers']['Accept-Ranges'], $header);
        assert_same($bytes, emitted_body($response), $header);
    }
});

gate_test('range: a 206 keeps every header of the 200 (cache, protective) and the cookies', function () {
    $gate = range_gate();
    $full = ranged($gate, null);
    $part = ranged($gate, 'bytes=0-1');
    foreach ($full['headers'] as $name => $value) {
        assert_same($value, $part['headers'][$name] ?? null, $name);
    }
    assert_same($full['cookies'], $part['cookies']);
});

gate_test('range: a range that starts beyond the file is a 416 with no body', function () {
    $gate = range_gate();
    foreach (['bytes=10-', 'bytes=10-20', 'bytes=99-', 'bytes=-0'] as $header) {
        $response = ranged($gate, $header);
        assert_same(416, $response['status'], $header);
        assert_same('bytes */10', $response['headers']['Content-Range'], $header);
        assert_same('0', $response['headers']['Content-Length'], $header);
        assert_same('', body_of($response), $header);
        assert_same('bytes', $response['headers']['Accept-Ranges'], $header);
        assert_same('no-cache', $response['headers']['X-LiteSpeed-Cache-Control'], $header);
        assert_same(GATE_CACHE_NO_STORE, $response['headers']['Cache-Control'], $header);
    }
    file_put_contents($gate['private'] . '/media-private/2026/empty.mp4', '');
    $empty = ranged($gate, 'bytes=0-', [], '/media/private/2026/empty.mp4');
    assert_same(416, $empty['status']);
    assert_same('bytes */0', $empty['headers']['Content-Range']);
    assert_same(200, ranged($gate, null, [], '/media/private/2026/empty.mp4')['status']);
});

gate_test('range: several ranges, another unit and bad syntax are ignored: a full 200', function () {
    $gate = range_gate();
    foreach (['bytes=0-1,3-4', 'items=0-1', 'bytes=', 'bytes=-', 'bytes=5-2', 'bytes=a-b', 'bytes 0-1', '0-1', '', 'bytes=0-1-2', 'bytes=--1', 'bytes=1.5-2', 'bytes=99999999999999999999-'] as $header) {
        $response = ranged($gate, $header);
        assert_same(200, $response['status'], $header);
        assert_true(!isset($response['headers']['Content-Range']), $header);
        assert_same(RANGE_BYTES, body_of($response), $header);
    }
});

gate_test('range: If-Range that is not the ETag means the whole file', function () {
    $gate = range_gate();
    // Private media is immutable and has no ETag: any If-Range is a mismatch.
    $media = ranged($gate, 'bytes=0-1', ['if_range' => '"anything"']);
    assert_same(200, $media['status']);
    assert_same(206, ranged($gate, 'bytes=0-1', ['if_range' => null])['status']);
    // A page has an ETag: the same value gives the range, another one does not.
    $page = get($gate, '/data/search.json', signed_in($gate));
    $etag = $page['headers']['ETag'] ?? '';
    assert_true($etag !== '', 'an ETag');
    $same = get($gate, '/data/search.json', signed_in($gate), ['range' => 'bytes=0-1', 'if_range' => $etag]);
    assert_same(206, $same['status']);
    assert_same('["', emitted_body($same));
    foreach (['"other"', 'W/"other"', substr($etag, 2), 'Mon, 02 Jan 2006 15:04:05 GMT'] as $value) {
        assert_same(200, get($gate, '/data/search.json', signed_in($gate), ['range' => 'bytes=0-1', 'if_range' => $value])['status'], $value);
    }
});

gate_test('range: HEAD gets the headers of the GET and no body', function () {
    $gate = range_gate();
    $response = gate_handle($gate['config'], make_request('HEAD', RANGE_URI, ['cookie' => signed_in($gate), 'range' => 'bytes=2-4']), NOW);
    assert_same(206, $response['status']);
    assert_same('bytes 2-4/10', $response['headers']['Content-Range']);
    assert_same('3', $response['headers']['Content-Length']);
    assert_same(null, $response['file'] === null ? null : ($response['range'] === [2, 4] ? null : 'range'), 'the part is recorded');
});

gate_test('range: mp4 is served under /media/private to a session only, and never from the sites', function () {
    $gate = range_gate();
    assert_same(200, ranged($gate, null)['status']);
    assert_same('video/mp4', ranged($gate, null)['headers']['Content-Type']);
    assert_same(404, get($gate, RANGE_URI)['status'], 'signed out');
    assert_same(404, get($gate, RANGE_URI, null, ['range' => 'bytes=0-1'])['status'], 'signed out, with a range');
    assert_same(404, get($gate, RANGE_URI, signed_in($gate, 'alice', 2))['status'], 'a revoked session');
    // The site folders do not take it.
    mkdir($gate['private'] . '/site/media', 0700, true);
    file_put_contents($gate['private'] . '/site/media/clip.mp4', RANGE_BYTES);
    file_put_contents($gate['public'] . '/media/2026/clip.mp4', RANGE_BYTES);
    assert_same(404, get($gate, '/media/clip.mp4', signed_in($gate))['status']);
    assert_true(!isset(GATE_SITE_TYPES['mp4']));
    assert_same('video/mp4', GATE_MEDIA_TYPES['mp4']);
});
