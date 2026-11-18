<?php
declare(strict_types=1);

/*
 * The session token: a stateless, signed cookie value.
 *
 *     base64url(JSON {"login", "exp", "epoch"}) "." base64url(HMAC-SHA256(secret, context . payload))
 *
 * Nothing in it is secret (the payload is readable) and nothing in it can be changed: the HMAC
 * covers the exact bytes of the payload text that was sent. Whether the user still exists and
 * whether the epoch is still current is checked by the caller against users.json (handler.php),
 * which is what makes a revocation work.
 */

/** Longest token we even look at: a token is about 150 bytes; this stops a pointless HMAC of a huge cookie. */
const GATE_TOKEN_MAX_LENGTH = 1024;

/**
 * Prefixed to what is signed, so a signature made for another purpose with the same secret (there is
 * none today) can never be replayed as a session, and a future change of the format can bump it.
 */
const GATE_TOKEN_CONTEXT = 'pc-session-v1.';

/** A generation id: 128 random bits as 32 lowercase hex digits (`pnpm users` makes them). */
const GATE_EPOCH_PATTERN = '/\A[0-9a-f]{32}\z/';

/** What a login looks like: lowercase ASCII, so there is nothing to normalise or to confuse. */
const GATE_LOGIN_PATTERN = '/\A[a-z0-9][a-z0-9._-]{0,31}\z/';

function gate_b64url_encode(string $binary): string
{
    return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
}

/**
 * Decodes base64url without padding, or returns null. Strict on purpose: only the alphabet, and
 * only the canonical spelling (re-encoding must give the input back), so there is exactly one
 * valid text for any payload or signature.
 */
function gate_b64url_decode(string $text): ?string
{
    if ($text === '' || preg_match('/\A[A-Za-z0-9_-]+\z/', $text) !== 1) {
        return null;
    }
    $binary = base64_decode(strtr($text, '-_', '+/'), true);
    if ($binary === false || gate_b64url_encode($binary) !== $text) {
        return null;
    }
    return $binary;
}

/** The text that is signed for a payload text. */
function gate_token_mac(string $payloadText, string $secret): string
{
    return hash_hmac('sha256', GATE_TOKEN_CONTEXT . $payloadText, $secret, true);
}

/** A token for `$login` that is valid until `$expires` (Unix time) while the user's epoch (generation id) is `$epoch`. */
function gate_token_issue(string $login, string $epoch, int $expires, string $secret): string
{
    $json = json_encode(['login' => $login, 'exp' => $expires, 'epoch' => $epoch], JSON_THROW_ON_ERROR);
    $payloadText = gate_b64url_encode($json);
    return $payloadText . '.' . gate_b64url_encode(gate_token_mac($payloadText, $secret));
}

/**
 * The payload of a genuine, unexpired token as ['login' => string, 'exp' => int, 'epoch' => string],
 * or null for anything else: wrong shape, bad signature, bad payload, expired.
 *
 * The signature is checked before the payload is parsed, with `hash_equals` (constant time), so a
 * forged token never reaches `json_decode`.
 */
function gate_token_verify(string $token, string $secret, int $now): ?array
{
    if ($token === '' || strlen($token) > GATE_TOKEN_MAX_LENGTH) {
        return null;
    }
    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        return null;
    }
    [$payloadText, $signatureText] = $parts;
    $signature = gate_b64url_decode($signatureText);
    if ($signature === null || !hash_equals(gate_token_mac($payloadText, $secret), $signature)) {
        return null;
    }
    $json = gate_b64url_decode($payloadText);
    if ($json === null) {
        return null;
    }
    try {
        $data = json_decode($json, true, 4, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        return null;
    }
    if (!is_array($data) || count($data) !== 3) {
        return null;
    }
    $login = $data['login'] ?? null;
    $exp = $data['exp'] ?? null;
    $epoch = $data['epoch'] ?? null;
    if (!is_string($login) || preg_match(GATE_LOGIN_PATTERN, $login) !== 1 || !is_int($exp) || !is_string($epoch) || preg_match(GATE_EPOCH_PATTERN, $epoch) !== 1) {
        return null;
    }
    // Expired: the boundary second counts as expired.
    if ($exp <= $now) {
        return null;
    }
    return ['login' => $login, 'exp' => $exp, 'epoch' => $epoch];
}
