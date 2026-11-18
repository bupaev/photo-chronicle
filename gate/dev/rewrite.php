<?php
declare(strict_types=1);

/*
 * A small interpreter of the RewriteRule lines of gate/htaccess, for the LOCAL test server only
 * (gate/dev-router.php); it is not deployed. It exists so that the routing predicate lives in one
 * file, the htaccess that Apache reads, and the local server cannot drift from it.
 *
 * It understands exactly what that file uses and fails closed on anything else (an unknown
 * Rewrite directive, flag or condition variable throws), so extending the htaccess with
 * something it cannot evaluate breaks the tests instead of silently diverging.
 *
 *   RewriteCond %{HTTP_COOKIE}|%{REQUEST_METHOD} <regex>        (all conditions of a rule must hold)
 *   RewriteRule <regex> <target|-> [L,F,NC,E=name:value]   (E= sets an environment variable: ignored here)
 *
 * Matching is as in a per-directory context: the URL path is decoded and has no leading slash.
 */

/**
 * @return list<array{pattern: string, negate: bool, target: string, flags: list<string>, conds: list<array{variable: string, pattern: string, negate: bool, nocase: bool}>}>
 */
function dev_rewrite_parse(string $text): array
{
    $rules = [];
    $conds = [];
    foreach (preg_split('/\R/', $text) ?: [] as $number => $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || $line[0] === '<' || !str_starts_with($line, 'Rewrite')) {
            continue;
        }
        $parts = preg_split('/\s+/', $line) ?: [];
        $directive = $parts[0];
        $where = 'htaccess line ' . ($number + 1);
        if ($directive === 'RewriteEngine') {
            continue;
        }
        if ($directive === 'RewriteCond' && count($parts) >= 3 && count($parts) <= 4) {
            $flags = isset($parts[3]) ? dev_rewrite_flags($parts[3], ['NC'], $where) : [];
            if (!in_array($parts[1], ['%{HTTP_COOKIE}', '%{REQUEST_METHOD}'], true)) {
                throw new RuntimeException("$where: unsupported condition variable {$parts[1]}");
            }
            $negate = $parts[2][0] === '!';
            $conds[] = [
                'variable' => $parts[1],
                'pattern' => $negate ? substr($parts[2], 1) : $parts[2],
                'negate' => $negate,
                'nocase' => in_array('NC', $flags, true),
            ];
            continue;
        }
        if ($directive === 'RewriteRule' && count($parts) >= 3 && count($parts) <= 4) {
            $flags = isset($parts[3]) ? dev_rewrite_flags($parts[3], ['L', 'F', 'NC', 'E'], $where) : [];
            $negate = $parts[1][0] === '!';
            $rules[] = [
                'pattern' => $negate ? substr($parts[1], 1) : $parts[1],
                'negate' => $negate,
                'target' => $parts[2],
                'flags' => $flags,
                'conds' => $conds,
            ];
            $conds = [];
            continue;
        }
        throw new RuntimeException("$where: unsupported directive: $line");
    }
    return $rules;
}

/** @return list<string> */
function dev_rewrite_flags(string $text, array $allowed, string $where): array
{
    if ($text[0] !== '[' || !str_ends_with($text, ']')) {
        throw new RuntimeException("$where: bad flags $text");
    }
    $flags = explode(',', substr($text, 1, -1));
    foreach ($flags as $flag) {
        // E=cache-control:no-cache (LiteSpeed's cache flag) only sets an environment variable for the
        // real server; it never changes which request goes where. No other E= is understood.
        if (in_array('E', $allowed, true) && preg_match('/\AE=cache-control:no-cache\z/i', $flag) === 1) {
            continue;
        }
        if (!in_array($flag, $allowed, true)) {
            throw new RuntimeException("$where: unsupported flag $flag");
        }
    }
    return $flags;
}

function dev_rewrite_match(string $pattern, string $subject, bool $nocase): bool
{
    $result = preg_match('~' . str_replace('~', '\~', $pattern) . '~' . ($nocase ? 'i' : ''), $subject);
    if ($result === false) {
        throw new RuntimeException('bad pattern ' . $pattern);
    }
    return $result === 1;
}

/**
 * What the server does with a request: 'gate' (PHP), 'forbidden' (403) or 'static' (the file as it is).
 *
 * @param list<array<string, mixed>> $rules from dev_rewrite_parse()
 * @param string $path the URL path as sent ('/photo/x/'), decoded here once like Apache does
 * @param ?string $cookieHeader the whole Cookie header
 */
function dev_rewrite_route(array $rules, string $method, string $path, ?string $cookieHeader): string
{
    $subject = ltrim(rawurldecode($path), '/');
    foreach ($rules as $rule) {
        $matches = dev_rewrite_match($rule['pattern'], $subject, in_array('NC', $rule['flags'], true));
        if ($matches === $rule['negate']) {
            continue;
        }
        $conditionsHold = true;
        foreach ($rule['conds'] as $cond) {
            $value = $cond['variable'] === '%{HTTP_COOKIE}' ? ($cookieHeader ?? '') : $method;
            if (dev_rewrite_match($cond['pattern'], $value, $cond['nocase']) === $cond['negate']) {
                $conditionsHold = false;
                break;
            }
        }
        if (!$conditionsHold) {
            continue;
        }
        if (in_array('F', $rule['flags'], true)) {
            return 'forbidden';
        }
        if ($rule['target'] === 'gate.php') {
            return 'gate';
        }
        if ($rule['target'] === '-') {
            if (in_array('L', $rule['flags'], true)) {
                return 'static';
            }
            continue;
        }
        throw new RuntimeException('unsupported rewrite target ' . $rule['target']);
    }
    return 'static';
}
