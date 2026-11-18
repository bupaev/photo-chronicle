<?php
declare(strict_types=1);

/*
 * Where to go after signing in: the `next` field of the login form, which an attacker controls
 * (a link to the login page with `?next=` is all it takes). Redirecting to whatever it says would
 * be an open redirect, so only a same-origin absolute path is accepted and everything else is the
 * home page. The table in gate/tests/next-cases.json is run against this and against its
 * TypeScript mirror (src/lib/safe-next.ts).
 */

const GATE_NEXT_MAX_LENGTH = 2048;

/**
 * A single leading slash, then only unreserved characters, sub-delimiters, ':', '@', '%', '/' and
 * '?'. No '#', no backslash, no quote, no angle bracket, no space, no control character, nothing
 * that is not ASCII. `D` makes `$` match only at the very end (not before a final newline).
 */
const GATE_NEXT_ALLOWED = "#^/[A-Za-z0-9\\-._~!\$&'()*+,;=:@%/?]*\$#D";

/** The endpoints of the gate itself: redirecting to them would loop or log out. */
const GATE_NEXT_OWN_PATHS = '~^/(?:login|logout|gate\.php)(?:/|\z)~i';

/** `$next` if it is a safe same-origin path, '/' otherwise. */
function gate_safe_next(mixed $next): string
{
    if (!is_string($next) || $next === '' || strlen($next) > GATE_NEXT_MAX_LENGTH) {
        return '/';
    }
    if (preg_match(GATE_NEXT_ALLOWED, $next) !== 1 || str_starts_with($next, '//')) {
        return '/';
    }
    // What the browser will understand once the percent escapes are decoded: no control character,
    // no backslash (which browsers read as a slash) and no '//' (a host) may appear that way either.
    // A malformed escape ('%zz', a lone '%') or bytes that are not UTF-8 once decoded ('%FF', '%C3'
    // alone) is refused, as the browser's decodeURIComponent refuses it in the TypeScript mirror: the
    // two must give one answer for the table. (rawurldecode alone would leave '%zz' as it is.)
    if (preg_match('/%(?![0-9A-Fa-f]{2})/', $next) === 1) {
        return '/';
    }
    $decoded = rawurldecode($next);
    if (preg_match('//u', $decoded) !== 1) {
        return '/';
    }
    if (preg_match('/[\x00-\x1f\x7f\\\\]/', $decoded) === 1 || str_starts_with($decoded, '//')) {
        return '/';
    }
    $path = explode('?', $next, 2)[0];
    if (preg_match(GATE_NEXT_OWN_PATHS, $path) === 1) {
        return '/';
    }
    return $next;
}
