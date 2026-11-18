<?php
declare(strict_types=1);

/*
 * Rate limiting of failed logins, with files and flock (no database on a shared host).
 *
 * One small file per key in the state folder: 'rl-<kind>-<sha256 of the key>.json' holding the
 * times of the recent failures. Kinds:
 *   'ip'     the client address (an IPv6 address is cut to its /64, the size of one subscriber).
 *            The source is throttled: `$max` failures within `$window` seconds block it until the
 *            oldest of them leaves the window.
 *   'login'  whatever login was typed, known or not (so the answer does not tell which exist).
 *            There is NO lock-out: after the second failure the login must wait between attempts,
 *            2, 4, 8 ... seconds since its last failure, never more than GATE_RL_DELAY_CAP. The owner
 *            is therefore never locked out of his own account for long, from his own address, while a
 *            guesser spreading over many addresses is slowed to a few tries a minute.
 *
 * Admission and the recording of a failure happen under one exclusive lock per key, held from
 * gate_rl_begin() to gate_rl_end() (across the password check), so two requests at the same moment
 * cannot both be admitted on "4 failures". Locks are taken in a fixed order (by kind), so they cannot
 * deadlock. Every result of open, lock, truncate, write and flush is checked: a gate that cannot count
 * fails (an exception, HTTP 500, or 503 when the state is full or busy), it never lets guesses through.
 *
 * State cannot grow without limit: a file idle for a whole window (plus a minute) is deleted by a
 * sweep of ALL files (by modification time), and a new key is refused (503) while GATE_RL_MAX_FILES
 * files exist after a sweep.
 */

/** The longest wait the delay of one login can reach: the owner is never locked out for more than this. */
const GATE_RL_DELAY_CAP = 30;

/** The most state files; the default of the 'max_state_files' setting. */
const GATE_RL_MAX_FILES = 5000; // equal to the default in config.php

/** How long a request waits for a lock held by another, in seconds, before it is told to retry. */
const GATE_RL_LOCK_WAIT = 3.0;

/** The state cannot take this request now (busy or full): HTTP 503, try again later. */
class GateUnavailable extends RuntimeException
{
    public function __construct(string $message, public readonly int $retryAfter)
    {
        parent::__construct($message);
    }
}

function gate_rl_file(string $stateDir, string $kind, string $key): string
{
    return $stateDir . '/rl-' . $kind . '-' . hash('sha256', $key) . '.json';
}

function gate_rl_ensure_dir(string $stateDir): void
{
    if (!is_dir($stateDir) && !@mkdir($stateDir, 0700, true) && !is_dir($stateDir)) {
        throw new RuntimeException('rate-limit state folder cannot be created');
    }
    if (!is_writable($stateDir)) {
        throw new RuntimeException('rate-limit state folder is not writable');
    }
}

/** Seconds a key must still wait; 0 when it may try. `$times` are the failure times (any age). */
function gate_rl_retry(string $kind, array $times, int $now, int $max, int $window): int
{
    $recent = array_values(array_filter($times, static fn (int $t): bool => $t > $now - $window));
    sort($recent);
    $count = count($recent);
    if ($kind === 'ip') {
        if ($count < $max) {
            return 0;
        }
        // The block ends when the failure that makes it `$max` falls out of the window.
        return max(1, $recent[$count - $max] + $window - $now);
    }
    // 'login': two free tries, then a growing wait since the last failure, capped.
    if ($count <= 2) {
        return 0;
    }
    $delay = min(GATE_RL_DELAY_CAP, 2 ** ($count - 2));
    return max(0, $recent[$count - 1] + $delay - $now);
}

/**
 * Admits (or not) one login attempt for the given keys and keeps their locks until gate_rl_end().
 *
 * @param list<array{0: string, 1: string}> $keys [kind, key] pairs, e.g. [['ip', 'v4:cb007107'], ['login', 'alice']]
 * @return array{retry: int, guard: array} `retry` > 0: refused for that many seconds (nothing is recorded);
 *         `guard` is always to be passed to gate_rl_end()
 * @throws GateUnavailable when a lock is busy for too long or the state is full
 */
function gate_rl_begin(string $stateDir, array $keys, int $now, int $max, int $window, int $maxFiles = GATE_RL_MAX_FILES): array
{
    gate_rl_ensure_dir($stateDir);
    usort($keys, static fn (array $a, array $b): int => strcmp($a[0], $b[0]));
    $guard = ['entries' => []];
    try {
        $retry = 0;
        foreach ($keys as [$kind, $key]) {
            $file = gate_rl_file($stateDir, $kind, $key);
            $handle = gate_rl_open($stateDir, $file, $now, $window, $maxFiles);
            $guard['entries'][] = ['kind' => $kind, 'file' => $file, 'handle' => $handle, 'times' => []];
            $last = count($guard['entries']) - 1;
            gate_rl_lock($handle);
            $guard['entries'][$last]['times'] = gate_rl_read($handle);
            $retry = max($retry, gate_rl_retry($kind, $guard['entries'][$last]['times'], $now, $max, $window));
        }
        return ['retry' => $retry, 'guard' => $guard];
    } catch (Throwable $error) {
        gate_rl_end($guard);
        throw $error;
    }
}

/** @return resource */
function gate_rl_open(string $stateDir, string $file, int $now, int $window, int $maxFiles)
{
    if (!is_file($file)) {
        // A new key: only while there is room, after sweeping what has been idle.
        if (count(glob($stateDir . '/rl-*.json') ?: []) >= $maxFiles) {
            gate_rl_sweep($stateDir, $now, $window);
            if (count(glob($stateDir . '/rl-*.json') ?: []) >= $maxFiles) {
                throw new GateUnavailable('rate-limit state is full', 60);
            }
        }
    }
    $handle = @fopen($file, 'c+');
    if ($handle === false) {
        throw new RuntimeException('rate-limit file cannot be opened');
    }
    return $handle;
}

/** @param resource $handle */
function gate_rl_lock($handle): void
{
    $deadline = microtime(true) + GATE_RL_LOCK_WAIT;
    while (!flock($handle, LOCK_EX | LOCK_NB)) {
        if (microtime(true) > $deadline) {
            throw new GateUnavailable('rate-limit file is busy', 1);
        }
        usleep(20000);
    }
}

/**
 * @param resource $handle
 * @return list<int>
 */
function gate_rl_read($handle): array
{
    $raw = stream_get_contents($handle);
    if ($raw === false) {
        throw new RuntimeException('rate-limit file cannot be read');
    }
    $times = [];
    $decoded = $raw === '' ? [] : json_decode($raw, true);
    if (is_array($decoded)) {
        foreach ($decoded as $time) {
            if (is_int($time)) {
                $times[] = $time;
            }
        }
    }
    return $times;
}

/**
 * @param resource $handle
 * @param list<int> $times
 */
function gate_rl_write($handle, array $times): void
{
    $data = json_encode(array_values($times), JSON_THROW_ON_ERROR);
    if (!ftruncate($handle, 0) || !rewind($handle)) {
        throw new RuntimeException('rate-limit file cannot be truncated');
    }
    if (fwrite($handle, $data) !== strlen($data) || !fflush($handle)) {
        throw new RuntimeException('rate-limit file cannot be written');
    }
}

/** Records one failure for every key of the guard. */
function gate_rl_fail(array &$guard, int $now, int $window): void
{
    foreach ($guard['entries'] as &$entry) {
        $recent = array_values(array_filter($entry['times'], static fn (int $t): bool => $t > $now - $window));
        $recent[] = $now;
        gate_rl_write($entry['handle'], $recent);
        $entry['times'] = $recent;
    }
    unset($entry);
    // Now and then remove the files of keys that have been quiet for a whole window.
    if (random_int(1, 20) === 1) {
        $dir = dirname($guard['entries'][0]['file'] ?? '');
        if ($dir !== '') {
            gate_rl_sweep($dir, $now, $window);
        }
    }
}

/** Forgets the failures of the guard's `$kind` (a successful login of that login). */
function gate_rl_succeed(array &$guard, string $kind): void
{
    foreach ($guard['entries'] as &$entry) {
        if ($entry['kind'] !== $kind) {
            continue;
        }
        if (!@unlink($entry['file'])) {
            gate_rl_write($entry['handle'], []);
        }
        $entry['times'] = [];
    }
    unset($entry);
}

/** Releases the locks of a guard. */
function gate_rl_end(array $guard): void
{
    foreach ($guard['entries'] as $entry) {
        if (is_resource($entry['handle'])) {
            flock($entry['handle'], LOCK_UN);
            fclose($entry['handle']);
        }
    }
}

/** Deletes every rate-limit file not written within `$window` seconds (plus a minute of slack), whatever their number. */
function gate_rl_sweep(string $stateDir, int $now, int $window): int
{
    $removed = 0;
    foreach (glob($stateDir . '/rl-*.json') ?: [] as $file) {
        $modified = @filemtime($file);
        if ($modified !== false && $modified < $now - $window - 60 && @unlink($file)) {
            $removed++;
        }
    }
    return $removed;
}

/** The key of a client address: an IPv6 address is reduced to its /64 so that one subscriber is one key. */
function gate_rl_ip_key(string $ip): string
{
    $packed = @inet_pton($ip);
    if ($packed === false) {
        return 'invalid';
    }
    if (strlen($packed) === 16) {
        return 'v6:' . bin2hex(substr($packed, 0, 8));
    }
    return 'v4:' . bin2hex($packed);
}
