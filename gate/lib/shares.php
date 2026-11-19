<?php
declare(strict_types=1);

/*
 * The share links: shares.json and the media.json of each share, written by the local CLI
 * (`pnpm share ...`, scripts/gate-lib/shares-store.ts) and uploaded into the private folder.
 *
 *   shares.json                {"version": 1, "shares": [{"id", "kind", "target", "path", "created", "expires", "note"?}]}
 *   shares/<id>/site/          the build the guest gets: the public site plus the shared item
 *   shares/<id>/media.json     {"version": 1, "files": ["<year>/<file>", ...]}: the private media this share may load
 *
 * A share is a CAPABILITY, not a signed token: whoever presents an id that is in shares.json and not
 * expired gets the share. The list is what makes revoking work (delete the record, upload the file).
 * The id is 128 random bits as 22 characters of base64url; its spelling is fixed (see below), so a
 * given share has exactly one valid link and one valid cookie value.
 *
 * Unlike users.json, a malformed file here must NOT stop the gate: the public site has to keep
 * working for everyone. A malformed shares.json or media.json is logged (class of problem only,
 * never the content, which holds ids) and means "no valid share".
 */

/**
 * The canonical spelling of 128 bits in base64url: 22 characters, and the last one carries only 4
 * bits, so it must be one of A, Q, g, w (any other letter is the same bytes spelled differently, and
 * is refused). `\z` and not `$`: `$` would let a trailing newline through. The same table runs
 * against the TypeScript pattern (gate/tests/share-id-cases.json).
 */
const GATE_SHARE_ID_PATTERN = '/\A[A-Za-z0-9_-]{21}[AQgw]\z/';

/** The files are small (a record is about 200 bytes); a larger one is not ours, and is not parsed. */
const GATE_SHARES_MAX_BYTES = 1048576;
const GATE_SHARE_MEDIA_MAX_BYTES = 8388608;

/** 90 days, the longest a share lasts, and a day of slack. */
const GATE_SHARE_MAX_SECONDS = 91 * 86400;

/**
 * What a private media file of a share looks like, as the index writes it (`artifactsOf`):
 * `<year>/<id>.w<edge>.<hash8>.<avif|jpg>` (a poster variant), `<year>/<id>.full.<hash8>.jpg` (a photo's
 * download), `<year>/<id>.video.<hash8>.mp4` (the rendition) or `<year>/<id>.sprite.<hash8>.jpg` (the sprite).
 */
const GATE_SHARE_MEDIA_PATTERN = '/\A[0-9]{4}\/[^\/\x00-\x1f\x7f\\\\]+\.(?:w[0-9]+\.[0-9a-f]{8}\.(?:avif|jpg)|full\.[0-9a-f]{8}\.jpg|video\.[0-9a-f]{8}\.mp4|sprite\.[0-9a-f]{8}\.jpg)\z/';

/** Whether `$id` is a share id in its one canonical spelling. */
function gate_share_id_valid(string $id): bool
{
    return preg_match(GATE_SHARE_ID_PATTERN, $id) === 1;
}

/** Logs why a store was refused. Only the file's role and a fixed reason: never its content or an id. */
function gate_share_log(string $what, string $why): void
{
    error_log('[chronicle-gate] ' . $what . ' ignored: ' . $why);
}

/**
 * Reads a JSON file of the private folder with a size cap, or null (and a log line) for anything
 * that is not what the CLI writes. A file that does not exist is not an error for shares.json (no
 * share has been made yet): `$missingOk`.
 *
 * @return array<string, mixed>|null
 */
function gate_share_read_json(string $file, int $maxBytes, string $what, bool $missingOk): ?array
{
    if (!is_file($file)) {
        if (!$missingOk) {
            gate_share_log($what, 'missing');
        }
        return null;
    }
    $size = @filesize($file);
    $raw = $size !== false && $size <= $maxBytes ? @file_get_contents($file) : false;
    if ($raw === false) {
        gate_share_log($what, 'unreadable or too large');
        return null;
    }
    try {
        $data = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        gate_share_log($what, 'not valid JSON');
        return null;
    }
    if (!is_array($data) || ($data['version'] ?? null) !== 1) {
        gate_share_log($what, 'unknown format');
        return null;
    }
    return $data;
}

/**
 * The shares of shares.json: a list of ['id' => string, 'path' => string, 'expires' => int]; an empty
 * list when the file is missing or in any way malformed (one bad record spoils the whole file: the
 * CLI never writes one, so a bad file is a bad upload and none of it can be trusted).
 *
 * A record that ends more than 91 days from now is invalid too: the CLI never makes one (90 days at most,
 * one day of slack for a clock that differs a little), so a far-future expiry is a hand edit or a bug,
 * and "no perpetual links" holds even for a file that was edited.
 *
 * @return list<array{id: string, path: string, expires: int}>
 */
function gate_load_shares(string $file, int $now): array
{
    $data = gate_share_read_json($file, GATE_SHARES_MAX_BYTES, 'shares.json', true);
    if ($data === null) {
        return [];
    }
    $records = $data['shares'] ?? null;
    if (!is_array($records) || !array_is_list($records)) {
        gate_share_log('shares.json', 'unknown format');
        return [];
    }
    $shares = [];
    foreach ($records as $record) {
        $id = is_array($record) ? ($record['id'] ?? null) : null;
        $path = is_array($record) ? ($record['path'] ?? null) : null;
        $expires = is_array($record) ? ($record['expires'] ?? null) : null;
        if (!is_string($id) || !gate_share_id_valid($id) || !is_string($path) || !is_int($expires) || $expires <= 0 || $expires > $now + GATE_SHARE_MAX_SECONDS) {
            gate_share_log('shares.json', 'an invalid record');
            return [];
        }
        $shares[] = ['id' => $id, 'path' => $path, 'expires' => $expires];
    }
    return $shares;
}

/**
 * The private media a share may load, as `<year>/<file>` strings, or null (and a log line) when
 * media.json is missing or malformed: a share whose allowlist cannot be read is no valid share.
 *
 * @return list<string>|null
 */
function gate_load_share_media(string $file): ?array
{
    $data = gate_share_read_json($file, GATE_SHARE_MEDIA_MAX_BYTES, 'media.json', false);
    if ($data === null) {
        return null;
    }
    $files = $data['files'] ?? null;
    if (!is_array($files) || !array_is_list($files) || count($files) > 200000) {
        gate_share_log('media.json', 'unknown format');
        return null;
    }
    foreach ($files as $name) {
        if (!is_string($name) || preg_match(GATE_SHARE_MEDIA_PATTERN, $name) !== 1) {
            gate_share_log('media.json', 'an invalid file name');
            return null;
        }
    }
    return array_values($files);
}

/** The folder of a share's build: shares/<id>/site. `$id` has been checked against the pattern, so it is one safe path segment. */
function gate_share_site_dir(array $config, string $id): string
{
    return $config['shares_dir'] . '/' . $id . '/site';
}

/**
 * The active share with this id, or null: not in the list, expired, malformed, or its build or
 * allowlist is not there. It carries the allowlist (`media`), which is read on every request that has a share cookie: a few
 * kilobytes, and it keeps "malformed means no valid share" true for pages and files alike. Active means `expires > now`: the boundary second counts as expired.
 *
 * Every id of the list is compared, with `hash_equals`, and the loop does not stop at the first hit:
 * the time it takes does not depend on whether, or where, an id matched. (The list is short and the
 * id is 128 random bits, so this is a habit of the code more than a measured threat.)
 *
 * @return array{id: string, path: string, expires: int, media: list<string>}|null
 */
function gate_find_share(array $config, string $id, int $now): ?array
{
    if (!gate_share_id_valid($id)) {
        return null;
    }
    $found = null;
    foreach (gate_load_shares($config['shares_file'], $now) as $share) {
        if (hash_equals($share['id'], $id)) {
            $found = $share;
        }
    }
    if ($found === null || $found['expires'] <= $now) {
        return null;
    }
    // A record whose build was never uploaded would send the guest to a 404 on every page: no valid share.
    if (!is_dir(gate_share_site_dir($config, $found['id']))) {
        return null;
    }
    // The allowlist must be readable too: a broken media.json makes the whole share invalid, rather
    // than a share whose photos silently fail.
    $media = gate_load_share_media($config['shares_dir'] . '/' . $found['id'] . '/media.json');
    if ($media === null) {
        return null;
    }
    return $found + ['media' => $media];
}
