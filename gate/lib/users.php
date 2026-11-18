<?php
declare(strict_types=1);

/*
 * The users: users.json, written by the local CLI (`pnpm users ...`) and uploaded next to config.php.
 *
 *   {"version": 2, "users": {"<login>": {"hash": "$argon2id$...", "epoch": "<32 hex>", "created": "..."}}}
 *
 * The `epoch` is a random 128-bit generation id, new for every user and for every revocation
 * (`pnpm users revoke <login>`): a session token carries the epoch it was issued under and is valid
 * only while it is the user's current one. Ids are random, not counted, so a removed and re-added
 * login can never get an old one back. (Restoring an OLD users.json does restore its old ids and
 * revives the tokens issued under them: never do that after a revocation.)
 */

/**
 * The hash of a random, forgotten password with the same cost as the real ones (the CLI uses these
 * parameters: scripts/gate-lib/users-store.ts, kept equal by a test). An unknown login is verified
 * against it, so that the time a failed login takes does not tell which logins exist.
 */
const GATE_DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$B87FEkn54ZPXHsMcn0LEnQ$8c4CXBMuhIz6mFh6HjrLTP5vqOWsZRMuq7G3Af333b4';

/**
 * What a stored hash must look like: Argon2id, version 19, exactly the cost the CLI uses, a 16-byte
 * salt and a 32-byte tag (22 and 43 base64 characters). Anything else in users.json (another
 * algorithm, weaker parameters, a plain text, a hash from some other tool) is refused when the file is
 * loaded, so a bad entry fails closed instead of quietly weakening the gate.
 */
const GATE_HASH_PATTERN = '/\A\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+\/]{22}\$[A-Za-z0-9+\/]{43}\z/';

/** Longest password we try to verify; Argon2 is expensive and nobody has a longer one. */
const GATE_PASSWORD_MAX_LENGTH = 1024;

/**
 * @return array<string, array{hash: string, epoch: string}> by login
 * @throws RuntimeException when the file is missing or not what the CLI writes (fail closed)
 */
function gate_load_users(string $file): array
{
    $raw = @file_get_contents($file);
    if ($raw === false) {
        throw new RuntimeException('users file is not readable');
    }
    try {
        $data = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        throw new RuntimeException('users file is not valid JSON');
    }
    if (!is_array($data) || ($data['version'] ?? null) !== 2 || !is_array($data['users'] ?? null)) {
        throw new RuntimeException('users file has an unknown format');
    }
    $users = [];
    foreach ($data['users'] as $login => $user) {
        $login = (string) $login;
        if (preg_match(GATE_LOGIN_PATTERN, $login) !== 1 || !is_array($user)) {
            throw new RuntimeException('users file has an invalid login');
        }
        $hash = $user['hash'] ?? null;
        $epoch = $user['epoch'] ?? null;
        if (!is_string($hash) || preg_match(GATE_HASH_PATTERN, $hash) !== 1 || !is_string($epoch) || preg_match(GATE_EPOCH_PATTERN, $epoch) !== 1) {
            throw new RuntimeException('users file has an invalid user');
        }
        $users[$login] = ['hash' => $hash, 'epoch' => $epoch];
    }
    return $users;
}

/**
 * Whether `$password` matches the Argon2id hash. `password_verify` where PHP was built with
 * Argon2; otherwise libsodium, which reads the same standard encoded hash. With neither, the answer
 * is an error, never "yes".
 */
function gate_verify_password(string $password, string $hash, bool $forceSodium = false): bool
{
    if (!$forceSodium && in_array('argon2id', password_algos(), true)) {
        return password_verify($password, $hash);
    }
    if (function_exists('sodium_crypto_pwhash_str_verify')) {
        return sodium_crypto_pwhash_str_verify($hash, $password);
    }
    throw new RuntimeException('no Argon2id support in this PHP');
}
