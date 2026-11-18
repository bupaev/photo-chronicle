<?php
declare(strict_types=1);

/*
 * Rate limiting of failed logins, with files and flock (no database on a shared host).
 *
 * One small file per key in the state folder: 'rl-<kind>-<sha256 of the key>.json' holding the
 * times of the recent failures. Kinds are 'ip' (the client address; an IPv6 address is cut to its
 * /64, the size of one subscriber) and 'login' (whatever login was typed, known or not, so the
 * answer does not tell which logins exist). A key is blocked when it has `$max` failures within
 * `$window` seconds; the block ends when the oldest of them is older than the window.
 *
 * Every read-modify-write holds an exclusive lock on the file, so two requests at the same time
 * cannot both read "4 failures" and both write "5". If the state folder cannot be used the functions
 * throw and the login fails (HTTP 500): a gate that cannot count must not let guesses through.
 */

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

/**
 * Runs `$update(list<int> $times): array{0: list<int>, 1: mixed}` on the file's failure times while
 * holding its exclusive lock; stores the list it returns and returns the second element.
 */
function gate_rl_locked(string $file, callable $update): mixed
{
    $handle = @fopen($file, 'c+');
    if ($handle === false) {
        throw new RuntimeException('rate-limit file cannot be opened');
    }
    try {
        if (!flock($handle, LOCK_EX)) {
            throw new RuntimeException('rate-limit file cannot be locked');
        }
        $raw = stream_get_contents($handle);
        $times = [];
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                foreach ($decoded as $time) {
                    if (is_int($time)) {
                        $times[] = $time;
                    }
                }
            }
        }
        [$times, $result] = $update($times);
        ftruncate($handle, 0);
        rewind($handle);
        fwrite($handle, json_encode(array_values($times), JSON_THROW_ON_ERROR));
        fflush($handle);
        flock($handle, LOCK_UN);
        return $result;
    } finally {
        fclose($handle);
    }
}

/** Seconds until `$key` may try again; 0 when it is not blocked. Creates no file for an unseen key. */
function gate_rl_retry_after(string $stateDir, string $kind, string $key, int $now, int $max, int $window): int
{
    gate_rl_ensure_dir($stateDir);
    $file = gate_rl_file($stateDir, $kind, $key);
    if (!is_file($file)) {
        return 0;
    }
    return (int) gate_rl_locked($file, static function (array $times) use ($now, $max, $window): array {
        $recent = array_values(array_filter($times, static fn (int $t): bool => $t > $now - $window));
        if (count($recent) < $max) {
            return [$recent, 0];
        }
        sort($recent);
        // The block ends when the failure that makes it `$max` falls out of the window.
        $oldestCounting = $recent[count($recent) - $max];
        return [$recent, max(1, $oldestCounting + $window - $now)];
    });
}

/** Records one failure for `$key`. */
function gate_rl_fail(string $stateDir, string $kind, string $key, int $now, int $window): void
{
    gate_rl_ensure_dir($stateDir);
    gate_rl_locked(
        gate_rl_file($stateDir, $kind, $key),
        static function (array $times) use ($now, $window): array {
            $recent = array_values(array_filter($times, static fn (int $t): bool => $t > $now - $window));
            $recent[] = $now;
            return [$recent, null];
        }
    );
    // Now and then remove the files of keys that have been quiet for a whole window, so that
    // typing random logins cannot fill the shared host's inode quota.
    if (random_int(1, 20) === 1) {
        gate_rl_sweep($stateDir, $now, $window);
    }
}

/** Forgets `$key`'s failures (a successful login of that login). */
function gate_rl_reset(string $stateDir, string $kind, string $key): void
{
    gate_rl_ensure_dir($stateDir);
    @unlink(gate_rl_file($stateDir, $kind, $key));
}

/** Deletes rate-limit files not written within `$window` seconds (plus a minute of slack); looks at 1000 files at most. */
function gate_rl_sweep(string $stateDir, int $now, int $window): int
{
    $removed = 0;
    $files = glob($stateDir . '/rl-*.json') ?: [];
    foreach (array_slice($files, 0, 1000) as $file) {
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
