<?php
declare(strict_types=1);

/*
 * From a request URL to a file under a root: the most dangerous part of the gate, so it is
 * deliberately narrow. Anything unusual is "not found"; nothing is repaired or normalised into
 * something that might work.
 *
 * Two steps, both pure over their input (apart from the file system):
 *   gate_parse_path()   the URL path -> a list of clean segments (or null for a hostile path)
 *   gate_resolve_file() segments + root + allowed types -> a regular file inside the root
 *
 * The defences, in the order they apply:
 *   1. the path is decoded exactly once; a '%' left over means it was encoded twice: refused
 *   2. no NUL or other control character, no backslash, valid UTF-8 only
 *   3. no empty segment ('//'), no segment that starts with a dot ('.', '..', dotfiles), and never
 *      the users file by name (its place is outside every root; this is for the day someone uploads it into one)
 *   4. the extension must be on the allowlist (so .php, .htaccess, .map, .bak ... are never served)
 *   5. realpath() of the file must be inside realpath() of the root (a symlink pointing out of the
 *      root is therefore refused), it must be a regular file, and its real name must be allowed too:
 *      the rules of steps 3 and 4 are applied again to the RESOLVED path, so a link inside the root
 *      cannot reach a dotfile, a file in a dot folder or the users file
 */

const GATE_MAX_PATH_LENGTH = 1024;

/** Content types of everything the gate serves from the sites; any other extension is a 404. */
const GATE_SITE_TYPES = [
    'html' => 'text/html; charset=utf-8',
    'json' => 'application/json; charset=utf-8',
    'js' => 'text/javascript; charset=utf-8',
    'css' => 'text/css; charset=utf-8',
    'xml' => 'application/xml; charset=utf-8',
    'txt' => 'text/plain; charset=utf-8',
    'svg' => 'image/svg+xml',
    'woff2' => 'font/woff2',
    'avif' => 'image/avif',
    'jpg' => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'webp' => 'image/webp',
    'png' => 'image/png',
    'ico' => 'image/x-icon',
    'webmanifest' => 'application/manifest+json',
];

/** The private media folder holds photos and videos (mp4) and nothing else; the sites never serve video. */
const GATE_MEDIA_TYPES = [
    'avif' => 'image/avif',
    'jpg' => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'webp' => 'image/webp',
    'png' => 'image/png',
    'mp4' => 'video/mp4',
];

/** The path of a request URI: everything before the first '?', not decoded. */
function gate_raw_path(string $uri): string
{
    $question = strpos($uri, '?');
    return $question === false ? $uri : substr($uri, 0, $question);
}

/**
 * The clean segments of a request URI as ['segments' => list<string>, 'trailing' => bool]
 * ('trailing': the path ended with a slash, '/' itself has no segments), or null when the
 * path is hostile or malformed.
 */
function gate_parse_path(string $uri): ?array
{
    $raw = gate_raw_path($uri);
    if ($raw === '' || $raw[0] !== '/' || strlen($raw) > GATE_MAX_PATH_LENGTH) {
        return null;
    }
    // Decoded once. rawurldecode() leaves a malformed escape ('%zz') as it is and does not turn
    // '+' into a space.
    $decoded = rawurldecode($raw);
    // A '%' that is still there was encoded twice ('%252e%252e'). Nothing here ever decodes again,
    // and no file of ours has a '%' in its name, so refuse rather than guess.
    if (str_contains($decoded, '%')) {
        return null;
    }
    // Control characters (NUL included) and backslashes, which some systems read as a separator.
    if (preg_match('/[\x00-\x1f\x7f\\\\]/', $decoded) === 1) {
        return null;
    }
    // Valid UTF-8 only: no overlong or invalid sequences that a file system may treat specially.
    if (preg_match('//u', $decoded) !== 1) {
        return null;
    }
    $segments = explode('/', substr($decoded, 1));
    $trailing = end($segments) === '';
    if ($trailing) {
        array_pop($segments);
    }
    foreach ($segments as $segment) {
        // '' is a '//' in the middle; '.', '..' and every dotfile start with a dot.
        if ($segment === '' || $segment[0] === '.') {
            return null;
        }
    }
    // The users file holds password hashes; json is an allowed type, so name it explicitly.
    if ($segments !== [] && strtolower(end($segments)) === 'users.json') {
        return null;
    }
    return ['segments' => $segments, 'trailing' => $trailing];
}

/**
 * The real path of `$relative` under `$rootReal`, if it is a regular file whose real location is
 * inside the root and whose real name has an allowed extension; null otherwise.
 *
 * @param array<string, string> $types allowed extensions (lowercase) and their content types
 */
function gate_confine(string $rootReal, string $relative, array $types): ?array
{
    $real = realpath($rootReal . '/' . $relative);
    if ($real === false) {
        return null;
    }
    // Prefix test WITH the trailing separator, so '/srv/site-evil' is not inside '/srv/site'.
    $prefix = $rootReal . DIRECTORY_SEPARATOR;
    if (strncmp($real, $prefix, strlen($prefix)) !== 0 || !is_file($real)) {
        return null;
    }
    // Step 3 again, on what the path really is: no dot segment, never the users file.
    $resolvedRelative = substr($real, strlen($prefix));
    foreach (explode('/', $resolvedRelative) as $segment) {
        if ($segment === '' || $segment[0] === '.') {
            return null;
        }
    }
    if (strtolower(basename($real)) === 'users.json') {
        return null;
    }
    $extension = strtolower(pathinfo($real, PATHINFO_EXTENSION));
    if (!isset($types[$extension])) {
        return null;
    }
    return ['file' => $real, 'type' => $types[$extension], 'extension' => $extension];
}

/**
 * Looks a parsed path up under `$root`.
 *
 * Returns one of
 *   ['kind' => 'file', 'file' => real path, 'type' => content type, 'extension' => ext]
 *   ['kind' => 'redirect', 'location' => '/x/']   ('/x' where 'x/index.html' exists)
 *   ['kind' => 'notfound']
 *
 * With `$directoryIndex`, '/' and '/x/' mean 'index.html' and 'x/index.html' and an extensionless
 * '/x' is redirected to '/x/' when that exists (the sites are folders of index.html); without it
 * (the media folder) only files are served.
 *
 * @param array{segments: list<string>, trailing: bool} $parsed
 * @param array<string, string> $types
 */
function gate_resolve_file(string $root, array $parsed, array $types, bool $directoryIndex): array
{
    $notFound = ['kind' => 'notfound'];
    $rootReal = realpath($root);
    if ($rootReal === false || !is_dir($rootReal)) {
        return $notFound;
    }
    $segments = $parsed['segments'];
    $relative = implode('/', $segments);

    if ($parsed['trailing'] || $segments === []) {
        if (!$directoryIndex || strtolower($relative) === 'index.html') {
            return $notFound;
        }
        $relative = $relative === '' ? 'index.html' : $relative . '/index.html';
    } elseif ($directoryIndex && !str_contains(end($segments), '.')) {
        // '/photo/abc' (no extension, no slash): the page is 'photo/abc/index.html'.
        if (gate_confine($rootReal, $relative . '/index.html', $types) === null) {
            return $notFound;
        }
        $location = '/' . implode('/', array_map('rawurlencode', $segments)) . '/';
        return ['kind' => 'redirect', 'location' => $location];
    }

    // The extension of the name that was asked for is checked before the file system is touched.
    if (!isset($types[strtolower(pathinfo($relative, PATHINFO_EXTENSION))])) {
        return $notFound;
    }
    $found = gate_confine($rootReal, $relative, $types);
    if ($found === null) {
        return $notFound;
    }
    return ['kind' => 'file'] + $found;
}
