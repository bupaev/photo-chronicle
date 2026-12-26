# Access control

Who may see which photo, how the build keeps everything else out of the public site, and how that
is checked. **Phases 1, 2 and 3 are done** (the public site, the login gate for the owner and family, and
share links for people without an account).

The owner exports private photos (of private people) into the same folder as everything else.
A single leak of a name, a private photo's id or a private media file into the public site is a
real harm, so the design is deliberately simple and every part of it can be checked: one rule per
photo, one filter, separate folders for the files, and a scan of what was built.

- [Threat model](#threat-model)
- [Decisions](#decisions)
- [The rules](#the-rules)
- [The people registry](#the-people-registry)
- [Media separation](#media-separation)
- [The audience filter](#the-audience-filter)
- [Unlisted sections](#unlisted-sections)
- [The leak check](#the-leak-check)
- [The secret and its rotation](#the-secret-and-its-rotation)
- [Previewing everything locally](#previewing-everything-locally)
- [The login gate (phase 2)](#the-login-gate-phase-2)
- [Share links (phase 3)](#share-links-phase-3)
- [Review findings and what was done](#review-findings-and-what-was-done)
- [Phases](#phases)

## Threat model

This is a small personal photo site. It is undesirable for the whole internet to see every photo, but
nothing here is to be kept secret at any cost: there is no banking, medical or similar data. The model
is calibrated to that, with user experience and loading speed first. **The aim:** keep private photos
and private people out of the PUBLIC site, out of search engines, and away from casual access (a
visitor, a crawler, a guessed URL, a person who reads the page source or the data files), and make an
accidental public exposure (a wrong upload, a missed keyword, a stale file left on the server) hard.
The realistic risk that someone attacks the site is low, so it does not trade speed or convenience
for protection against a determined attacker.

**Deliberately NOT protected** (accepted; see also the [residual risks](#what-the-gate-protects-against-and-what-it-does-not)):

- a **determined attacker** with time, resources or access to the hosting account;
- a **stolen or shared device**, forensic access to a browser's disk cache or storage, malware on a
  family member's phone: private media is cached by the browser on purpose (hashed, immutable, for
  speed), and signing out clears only the recent searches and the trail of pages, not the HTTP cache;
- **a holder of a valid cookie** (30 days, until `pnpm users revoke` and an upload of `users.json`) and
  **anyone who has an account**, who sees everything private and unlisted;
- **anyone who has a valid share link** (or its cookie) until the share expires or is revoked: it
  shows them the one item shared, private photos included ([share links](#share-links-phase-3));
- **anyone who has an unlisted link**; it is a secret URL, not a login;
- **the owner's machine, the content root and the FTP/SSH password**.

**Protected:** private photos, the people in them, and the unlisted albums and stories, against
anyone who only has the public site: visitors, crawlers, someone who guesses ids or URLs, someone
who reads the page source, the JSON data files, the sitemap or the media folder. In this phase the
public site simply contains nothing private. Not the pages, not the search or map data, not the
tags, not the media files.

**Not protected by the public site alone** (the gate adds what follows; its own limits are in
[its threat model](#the-login-gate-phase-2)):

- **Unlisted is secret-URL security.** `/u/<slug>/` is 22 characters of an HMAC (132 bits): it
  cannot be guessed, but anyone who has the link can open it, and can pass it on. It is not listed
  or indexed (`noindex` in the page and `X-Robots-Tag` on pages and media, no sitemap, `no-referrer`), but there is no login and no
  expiry. Revoking one link means changing the album's `visibility`; revoking all means rotating the
  secret.
- **Face recognition has limits.** A person Lightroom did not recognise, or a face it found but
  that has no name, leaves the photo public (by the owner's decision, unnamed faces do not affect
  visibility). The owner must review photos before exporting; the keyword
  `private` is the manual override.
- **Text the owner writes.** A name in a caption, title, alt text or an album description is
  published as written. The leak check finds names it knows (below), but it cannot find a name it
  has not been told.
- **The owner's machine and the content root** are outside this system, and so is whoever has the
  FTP password. The index and the cache (`.chronicle/`) contain names and private paths: they are
  local build data and are never uploaded.
- **Metadata of public photos** is published as is (see photo-export.md on location).

## Decisions

- **The owner's name in the site description is intentional and public.** `siteDescription` in
  `src/i18n/en/site.ts` ("A personal photo chronicle by …") is rendered in the meta tags of every page. The
  leak scanner does not exempt "the site's dictionary" any more: it exempts exactly the strings listed
  in `publicAuthorAttributions` (`src/i18n/en.ts`), declared in that one place. The same name in an alt
  text, a title, a JSON file, a tag or any other sentence is still reported as a leak (tests:
  `tests/check-leaks.test.ts`).
- **No CSP for the HTML, no `no-store` for private media.** A Content-Security-Policy for the pages risks
  breaking the site for little gain at this threat level. Private media is `private, max-age=31536000,
  immutable` so that browsing stays fast; the gate refuses it without a valid session.

## The rules

The pipeline decides, per photo, one `visibility` (`public`, `unlisted`, `private`) with the
reasons in `visibilityReasons`. The strictest of these wins (private, then unlisted, then public):

| Source | Result | Reason |
|---|---|---|
| Keyword `private` (any case) in any keyword field (XMP Subject, IPTC Keywords, `WeightedFlatSubject`, `HierarchicalSubject`, at any level of a path) | private | `keyword` |
| A recognised person who is not on the allowlist: `PersonInImage`, a named face region, a keyword (at any level of its path) equal to a name of `people.yaml`, or the leaf of a keyword under a `People` parent (`People\|Anna`: Anna is a person even if the registry does not know her) | private | `person:<id>` |
| Ambiguous people metadata: `RegionInfo` present but unreadable | private | `needs-review` |
| The photo's folder has `visibility: private` | private | `album:<id>` / `story:<id>` |
| The photo's folder has `visibility: unlisted` | unlisted | `album:<id>` / `story:<id>` |
| Nothing of the above | public | |

A face region **without a name** does not affect visibility: only named people do. Such regions
are kept in the index (for the future People section) and nothing else.

`visibility: public | unlisted | private` is a key of the front matter of an album or story
(default `public`). A wrong value, or a misspelt key such as `visbility`, is an error, not a
silent public.

**People** are read from Lightroom's face recognition: `XMP-iptcExt:PersonInImage` and the names of
`XMP-mwg-rs` face regions, and from keywords equal to a name of `people.yaml` (people exported only as
keywords get the same allowlist rule). Lightroom also writes the names as ordinary keywords. Every keyword
field is read into ONE normalised union (each keyword once, as a path `Parent|Child|Leaf`); the private
check and the published `tags` both come from that union, so they cannot disagree. A tag is the leaf of a
keyword, and a keyword is dropped from the tags when it is `private`, when its leaf or any level of its
path is a person's name, or when it is filed under a `People` parent, so a name never becomes a tag.
**`needs-review`:** metadata that cannot be classified is held back as private, not guessed as public; the
end of `pnpm pipeline` lists these photos (their file names) so you can fix the metadata or add the person
to `people.yaml`.

**The index** carries `accessPolicy` (the version of these rules, `ACCESS_POLICY_VERSION` in
`src/lib/schema.ts`) and an explicit `visibility` on every photo, album and story. The site, the leak
check and the publish plan refuse an older or incomplete index instead of reading a missing `visibility`
as public; the pipeline's own cache tolerates old records because it decides visibility again on every run. In Lightroom's export keep **"Remove Person Info" unchecked** (see
photo-export.md).

The pipeline never modifies the source JPEGs. Visibility, people and face regions (normalised
rectangles, for a future people feature) go into the index only.

## The people registry

`people.yaml` in the content root, optional (a missing file is an empty registry: **initially every
photo of any person is private**). The format, with fictitious names, is in
[people.example.yaml](people.example.yaml). `public: true` is the allowlist. Names found in photos
that the file does not list are still recorded (id from the name) and treated as not allowed; the
end of `pnpm pipeline` lists them, so you can add them. The names are printed to the console only,
never written anywhere outside `.chronicle/`.

## Media separation

A private photo's files must never be in a folder that gets published. The index paths say where a
photo's media is:

| Visibility | Path in the index | On disk (`.chronicle/`) |
|---|---|---|
| public | `<year>/<id>.w<edge>.<hash8>.<ext>` | `media/<year>/…` |
| unlisted | `u/<slug>/<year>/…` | `media/u/<slug>/<year>/…` |
| private | `private/<year>/…` | `media-private/<year>/…` (a separate root) |

`media-private/` is **never uploaded** ([publishing.md](publishing.md)). When a photo's visibility
changes (a keyword, the registry, the album's front matter) the pipeline moves its files by rename,
without re-encoding, and prunes each root on its own. The index schema rejects a photo whose paths
do not match its visibility.

## The audience filter

`src/lib/audience.ts` is the one place that decides what a visitor may see, and
`src/lib/build/chronicle.ts` is the only reader of the index. Everything else (pages, data
endpoints, the sitemap, covers, `og:image`, neighbours, counts) gets its data from
`getPhotos()`, `getAlbums()`, `getStories()` and `getUnlistedSections()`, which return what the filter
left:

- private and unlisted photos are not in the timeline, search, map, palette, lists or the sitemap;
- a public album keeps only its public photos (the cover falls back to the first of them; an album
  with none is omitted, with a warning);
- a public story drops the cells of non-public photos (the pipeline warns and lists them);
- people, faces and `visibilityReasons` are removed from the objects the filter returns.

**A page must never filter on its own** and must not read `visibility`, `people` or `faces`: a
second policy would be an unreviewed one. `tests/audience-choke-point.test.ts` fails when something
other than `chronicle.ts` reads the content collection or when a page, component, layout or browser
script touches those fields.

## Unlisted sections

Each unlisted album or story is a self-contained section: the album or story at `/u/<slug>/`, its
photos at `/u/<slug>/photo/<id>/`, the media from `media/u/<slug>/`. Previous, next, the filmstrip
and Back stay inside it, and only its unlisted photos are in it (a private one is left out). The pages
carry `noindex, nofollow` and a `no-referrer` policy, no canonical URL, and no links to the public
timeline or map; "copy link" copies the secret URL. `robots.txt` does NOT disallow `/u/`
(a crawler that may not fetch a page cannot see its `noindex`); the pages say `noindex, nofollow` themselves
and the host adds an `X-Robots-Tag` to pages and to `media/u/`; the sitemap skips them; unlisted pages
revalidate (`Cache-Control: no-cache`) so that rotating the secret is seen at once
([publishing.md](publishing.md#unlisted-sections-and-private-media)). A build with unlisted or private
media and a `PUBLIC_MEDIA_BASE` on another origin fails: those files must be served by this site.

`unlistedSlug = base64url(HMAC-SHA256(CHRONICLE_SECRET, "unlisted:" + albumOrStoryId))`, the first
22 characters, computed by the pipeline.

## The leak check

`pnpm check:leaks` (`scripts/check-leaks.ts`) is the main safeguard. It does not trust the filter;
it scans what the build produced. Run it after `pnpm build`; the end-to-end preparation and CI do.
It reads every HTML, JSON, XML, JS, CSS and text file of `dist/` and fails, with a report, on:

- the id or the `hash8` of a non-public photo (an unlisted photo's inside its own section is fine);
- a person's name or id from the index or `people.yaml`, in any case, in NFC or NFD, transliterated,
  as a slug, percent-encoded or escaped in JSON or HTML;
- `media-private` or `private/<year>/` paths, the keys `faces` and `visibilityReasons`;
- an unlisted slug anywhere outside its own `/u/<slug>/` pages;
- in the public media folder (and `dist/media` if it is a real folder), any file that does not
  belong to a public or an unlisted photo.

- a share link's id (any of the real and the dev store's `shares.json`) in a file, a file name or a
  script (also spelled with a `\u` or `%` escape or an HTML entity, and also in a file name), read from
  the live store, the dev store and the store named by `CHRONICLE_SHARES_FILE`; and anything from the share
  builds: a `dist-shares` folder, a share's `media.json`, or a page with the share build's marker
  (`<meta name="chronicle-build" content="share">`, which only share builds emit). No report line repeats an id;
- a symbolic link (except `dist/media` linked to the pipeline's media folder by `preview:local`), a
  socket, pipe or device anywhere in `dist/` or the media folder, and a file in `dist/` whose type the
  site never produces;
- any file in the public media folder that carries EXIF, XMP, IPTC, GPS or maker metadata, except a photo's
  download (`<id>.full.<hash8>.jpg`): that may carry exactly `DateTimeOriginal`, `OffsetTimeOriginal`, `Artist`,
  `Copyright` and the structural tags of its EXIF block (`ExifVersion`, `ComponentsConfiguration`, `ColorSpace`,
  the pixel size, `YCbCrPositioning`), and anything else (GPS, make, model, lens, serial number, software, other
  dates, comments, XMP, IPTC, a thumbnail, maker notes) fails (every file is
  read with `exiftool-vendored`; `--skip-metadata` skips this slow step for a quick local run). A public
  MP4 is read with all groups (`-a -G1 -ee`) and fails on a location of any spelling (`GPS*`, `©xyz`, ISO
  6709), any non-zero date, XMP or other metadata groups, any `Keys`, `UserData` or `ItemList` item except
  the encoder's name, and a handler name that is not a generic one; generic handlers, colour information and
  zero timestamps are structural and allowed. The needles and the hash exceptions cover every file
  `artifactsOf` lists for a non-public record, a video's rendition and sprite included.

Names, ids and slugs are masked in the report (`--verbose` shows them). The one exception to the
name scan is the author attribution: exactly the strings of `publicAuthorAttributions`
([Decisions](#decisions)). The text scanner cannot see what a name-free value reveals (counts, dates,
dimensions, colours of a hidden photo): a differential build of the site without every private input was
considered and declined as disproportionate here (see the table below). `tests/check-leaks.test.ts` plants each kind of leak and
proves it is caught.

## The secret and its rotation

`CHRONICLE_SECRET` in `.env` ([.env.example](../.env.example)); `pnpm secret:new` prints a good one (32
random bytes). It is required as soon as a folder is unlisted; the pipeline fails with a clear message
otherwise, and also when it is shorter than 32 bytes or obviously patterned, and never prints it. Rotating it changes
every slug: **all unlisted links stop working** (the new pages are under new addresses; the old
files are pruned). That is the way to revoke all of them. Do not commit it.

## Previewing everything locally

`pnpm dev` starts as the public site and has a sign-in of its own: the login page (Settings, Sign in)
checks the local user stores (`pnpm users`, `pnpm users --dev`) and switches the running server to the
full audience until *Sign out* or its end, so Settings and the pages look as they do behind the gate. It is
the server's state, not a session (`integrations/chronicle-dev-login.ts`): it needs a server on this machine only,
is never part of a build, and does not replace `pnpm gate:dev`, which runs the real gate.

`CHRONICLE_AUDIENCE=full pnpm dev` makes the dev server show private photos too, with a red
**PRIVATE PREVIEW** bar on every page, so you can check them. The dev server (and a preview) with that audience listens on 127.0.0.1 only, prints a banner,
and refuses `--host`. A build with that audience is refused unless it goes into the configured
full-build root: see [the two builds](#the-two-builds). It is guarded three ways: the Astro integration
refuses a full build whose output folder is not exactly that root (compared by real path, no symbolic
link anywhere in it, never inside `dist/`, `public/` or the media folder), the data module throws outside
`astro dev` and `pnpm build:full` (below), and `pnpm check:leaks` would catch the result. The dev media
middleware resolves every file with `realpath` and does not follow a link out of its folder. In this
mode the thumbnails of the lists that the browser builds by itself are found by a dev-only
lookup in all media roots.

## The login gate (phase 2)

A signed-in visitor (the owner, or someone the owner made an account for) sees the **merged site at
the same URLs**: the private photos are in the timeline, the albums, the search and the map, and
their files load. Everybody else gets the public site and cannot tell that anything is missing.
There is no application server: a small PHP script in front of the static site checks a signed
cookie and decides which of two complete builds to serve. Deployment is in
[publishing.md](publishing.md#the-login-gate); running it locally in
[development.md](development.md#run-the-login-gate-locally).

### The two builds

| Build | Command | Output | Contains | Goes to |
|---|---|---|---|---|
| Public | `pnpm build` | `dist/` | public photos only, a sitemap, a "Sign in" link in the settings, `/login/` | the public docroot |
| Full | `pnpm build:full` | `dist-full/` | everything (public, unlisted, private), `noindex, nofollow` on every page, no sitemap, "Signed in" and "Sign out" in the settings | `~/chronicle-private/site/`, **outside** the docroot |

`CHRONICLE_AUDIENCE=full` is allowed in a build only when the output folder is exactly the configured
full-build root (`dist-full/`, or `CHRONICLE_FULL_DIST_DIR`; `assertFullBuildOutDir`, checked by the Astro
integration against the folder Astro really resolved and again where the data is loaded), so a typo cannot
turn into a public full site. `pnpm check:leaks` scans `dist/` only, and now also fails on PHP, `.htaccess`, the users file,
the full build's sign-out form, the session cookie's name and any copy of `CHRONICLE_SECRET` or
`CHRONICLE_SESSION_SECRET` in it, so a mixed-up upload of the wrong folder shows up before it is
published. Private media (`media-private/`) is never in either build: the gate serves it from its
own folder.

### Which requests reach PHP

`gate/htaccess` (the `.htaccess` of the public docroot) is the single definition; the local test
server reads that same file, so there is no second copy to drift:

| Request | Handled by |
|---|---|
| `/login`, `/logout` (any method: POST acts, GET redirects) | the gate, always |
| `/s/…` (a share link) | the gate, always ([share links](#share-links-phase-3)) |
| anything under `/media/private/` | the gate, always (404 without a valid session, or a share that lists the file) |
| `/media/` (public and unlisted media) and `/favicon.svg` | Apache, as static files, cookie or not |
| any other request **with the session cookie** | the gate: serves the file from the full build, or, if the cookie is not valid, clears it and serves the public file |
| any other request **with the share cookie** (and no valid session) | the gate: serves the file from the share's build, or, if the share is not valid, clears the cookie and serves the public file |
| any other request without the cookie | Apache, as static files of the public site |
| dotfiles (not `.well-known`), `.php` in any case (not `gate.php`), `gate/`, `users.json`, `config.php` | refused (403) |

A page that a browser cached before signing in is revalidated afterwards (`Cache-Control: no-cache`
and `Vary: Cookie` on the public HTML and JSON).

### Sessions

`__Host-pc_session` = `base64url(JSON {login, exp, epoch})` `.` `base64url(HMAC-SHA256(secret,
"pc-session-v1." + payload))`, 30 days, `Secure; HttpOnly; SameSite=Lax; Path=/`. The `__Host-`
prefix makes a browser refuse the cookie unless it is Secure with no `Domain`, so a sibling
subdomain cannot set or replace it. The signature is checked in constant time (`hash_equals`) before
the payload is parsed; a token is accepted only if it is unexpired, the user still exists in
`users.json` and the token's `epoch` equals the user's current one. **Revoking is changing the
epoch** (`pnpm users revoke <login>`, then upload `users.json`): every cookie of that user stops
working at once. The epoch is a random 128-bit generation id (32 hex digits, `users.json` version 2; a
version 1 file is upgraded with fresh ids, which signs everybody out), so a removed and re-added login
never gets an old one back. **Restoring an old `users.json` restores its old ids and revives the tokens
issued under them: never do that after a revoke.** The secret is at least 32 random bytes of hex in `config.php`; the gate refuses to
run without it.

### Login and logout

- `POST /login` (login, password, next). The request must carry `Origin` equal to the configured
  site origin; without a usable `Origin` (absent, or `null`, which the browser sends from our own
  no-referrer pages) it must carry `Sec-Fetch-Site: same-origin`. This stops login CSRF.
- Passwords are Argon2id hashes (19 MiB, 2 passes; made by `pnpm users`, checked with PHP's
  `password_verify`, or libsodium where PHP has no Argon2). The gate accepts only a well-formed
  Argon2id string with exactly these parameters and refuses the file otherwise. An unknown login is verified against a
  dummy hash of the same cost, so the time of a failure does not say which logins exist. A wrong
  login, a wrong password and a malformed request all get the same redirect to `/login/?error=1`.
- Failures are counted per client address (an IPv6 address by its /64) and per login in small files
  with `flock`, admission and the recording of a failure under one lock per key. **An address** is
  throttled after five failures in 15 minutes (HTTP 429 with `Retry-After`). **A login is never locked
  out:** after two failures it must wait 2, 4, 8 ... seconds between attempts, at most 30, so the owner
  gets in from his own address while a guesser spread over many addresses is slowed to a few tries a
  minute. Both are checked before the password is looked at; a refused attempt records nothing. A
  success clears that login's count, not the address's. State is bounded: idle files (a window plus a
  minute) are swept by modification time across all files, at most 5000 files exist, and a new key is
  refused with HTTP 503 beyond that; every write is checked. The client address is `REMOTE_ADDR`; a header
  (`CHRONICLE_GATE_CLIENT_IP_HEADER`) is believed only from the proxies in
  `CHRONICLE_GATE_TRUSTED_PROXIES`, and then only its last entry.
- `next` is accepted only as a same-origin absolute path (one leading slash, a short character
  allowlist, no malformed percent escape or invalid UTF-8, nothing that percent-decodes to `//`, a
  backslash or a control character, never `/login` or `/logout`); anything else is `/`. The same table runs against the PHP and the browser
  mirror (`gate/tests/next-cases.json`).
- `POST /logout` clears the cookie (same attributes, already expired). It is a plain form, no
  script: the Origin check and `SameSite=Lax` already stop a foreign page from signing anyone out,
  and a token in a static page would need the gate to rewrite HTML. A GET never logs out.

### Serving files

The gate maps a URL to a file in `gate/lib/paths.php`, in this order: decode once and refuse
anything still containing `%` (double encoding); refuse NUL and other control characters,
backslashes, invalid UTF-8, empty segments (`//`) and any segment starting with a dot; take the
extension from an allowlist (html, json, js, css, xml, txt, svg, woff2, avif, jpg, jpeg, webp, png,
ico, webmanifest; the private media folder takes the image types and `mp4`, which no site folder serves); `realpath` the result and
require it to be inside the real root, with the separator in the prefix test, a regular file whose
real name is also allowed (so a symlink out of the root, or onto a `.php`, is a 404). `/x` becomes
a 301 to `/x/` only where `x/index.html` exists. Everything else is a 404 (the build's own
`404.html` when there is one). After `realpath` the dot-segment, `users.json` and extension rules are applied again to the resolved
path, so a link inside the root cannot reach a dotfile or a disallowed name. Every response carries
`X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Vary: Cookie` and `X-LiteSpeed-Cache-Control: no-cache`; pages and data are
`private, no-cache` (the browser keeps them and revalidates, an `ETag` gets a 304, so back and forward
and prefetch stay fast; `private` keeps shared caches out), errors and redirects `private, no-store`,
hashed assets and private media `private, max-age=31536000, immutable`; SVG gets a sandboxing CSP.
Every file response says `Accept-Ranges: bytes`, and a single `Range` gets a 206 or a 416 (Safari plays video only
from a server that does; the rules are in [video-plan.md](video-plan.md#serving)).
`gate.php` installs its error handling (`display_errors=0`, a handler that answers a plain 500) before
any `require`, so a failure never prints a path or source.

**Host cache.** `gate/htaccess` adds `[E=cache-control:no-cache]` to every rule that routes to PHP and
`CacheDisable`/`CacheLookup` in `<IfModule LiteSpeed>`; it also sets `Options -Indexes -MultiViews`, deny
rules that work without `mod_rewrite` (backup files, json outside `data/`, the private folders' names),
HSTS (HTTPS only) and a minimal `Permissions-Policy`. The acceptance test on a disposable deployment is
in [publishing.md](publishing.md#host-cache-acceptance-test-litespeed).

**Browser state.** Signing out (a plain form post) clears only what holds private traces: the recent
searches (`pc:search-recents`) and the trail of pages (`pc:photo-trail`), by a small script as the form
is submitted. It does not clear the HTTP cache or the view preferences. Signed-in HTML is not `no-store`,
so the back/forward cache stays on; after sign-out the cookie-less revalidation gets the public file.

### Where each control lives

| Control | Where |
|---|---|
| Full build only into its own folder | `src/lib/build/audience.ts` `assertFullBuildOutDir`, `integrations/chronicle-audience.ts` |
| Public build has no gate code or secret | `scripts/leaks.ts` `scanGate`, `isGateFile` |
| Token sign and verify | `gate/lib/token.php` `gate_token_issue`, `gate_token_verify` |
| Session valid (user exists, epoch) | `gate/lib/handler.php` `gate_session_login` |
| Origin check (login CSRF) | `gate/lib/handler.php` `gate_origin_ok` |
| Password check, timing equalisation | `gate/lib/handler.php` `gate_login`, `gate/lib/users.php` `gate_verify_password`, `GATE_DUMMY_HASH` |
| Rate limit (address throttle, login delay, bounded state) | `gate/lib/ratelimit.php` |
| Open redirect | `gate/lib/next.php` `gate_safe_next` (mirror: `src/lib/safe-next.ts`) |
| Path to file | `gate/lib/paths.php` `gate_parse_path`, `gate_resolve_file`, `gate_confine` |
| Response headers, redirect and header-injection guards | `gate/lib/http.php` |
| Configuration and weak-secret refusal | `gate/lib/config.php` |
| Routing | `gate/htaccess` (read by `gate/dev/rewrite.php` locally) |
| Argon2id hashes, users, revocation | `scripts/gate-lib/users-store.ts` |
| Share view (public site plus one item) | `src/lib/audience.ts` `shareView`, loaded by `src/lib/build/chronicle.ts` |
| Share build only into its own folder | `src/lib/build/audience.ts` `assertShareBuildOutDir`, `integrations/chronicle-audience.ts` |
| Share records, expiry, revocation | `src/lib/shares.ts`, `scripts/gate-lib/shares-store.ts`, `pnpm share` |
| Share id, active share, allowlist | `gate/lib/shares.php` `gate_find_share`, `gate_load_shares`, `gate_load_share_media` |
| `/s/<id>`, share cookie, scoped private media | `gate/lib/handler.php` `gate_share_enter`, `gate_site`; cookies in `gate/lib/http.php` |
| No share id or share build in the public site | `scripts/leaks.ts` `scanShareIds`, `isShareBuildPath`, `scripts/check-leaks.ts` |

### What the gate protects against, and what it does not

**Protects:** a visitor or crawler without an account cannot get a private page, data record or
media file by any URL (the files are not in the docroot; the gate answers 404 to private media
without a valid session); cannot guess or forge a session (HMAC with a 256-bit secret); cannot
guess a password at a useful rate (Argon2id and the limit); cannot use the login to read files
outside the two roots (the path table above, tested in PHP and end to end against the running
server); cannot send a visitor to another site through `next`; and cannot sign a visitor in or out
from another site.

**Residual risks, accepted or to know about:**

- **A stolen cookie works for up to 30 days** from whoever holds it, until `pnpm users revoke` and an
  upload of `users.json`. It is HttpOnly and Secure, but malware on a family member's device or a
  shared computer is outside what a cookie can defend. Logging out only clears that browser.
- **Anyone with an account sees everything** private and unlisted, including family members. There
  are no per-user rights in this phase.
- **A distributed guesser** is slowed (a login waits up to 30 s between attempts, an address is
  throttled) but not stopped; with an Argon2id hash and a long password that is enough at this threat
  level. While a guesser keeps a login busy the owner may have to retry a few times (no lock-out).
- **Shared hosting.** Other accounts on the same server may be able to read files the web server can
  (`users.json` holds hashes, `config.php` the secret) unless permissions are tight; the files are
  written with mode 600 and the private folder is outside the docroot, but the host's isolation is
  not under our control. Anyone with FTP or hPanel access to the account is outside the model.
- **PHP version and extensions** come from the host (the code targets PHP 8.1 and needs `hash`, and
  `password_verify` with Argon2id or `sodium`); a change of version in hPanel can break the gate. It
  fails closed (a 500, never the full site).
- **Rate-limit state is files** on a shared disk: enough for one family, not a defence against a
  flood. Random logins create small files; they are swept after a window and capped (503 beyond).
- **Time of check, time of use.** The gate resolves a path and then reads it; someone who can write
  inside the roots could swap a link in between. Only the owner can write there.
- **`Origin` and `Sec-Fetch-Site`** are enforced by browsers. A scripted client can send anything,
  which is no CSRF risk (it has no victim's cookie).
- **Unlisted media** (`/media/u/<slug>/`) stays public static files, secret by its address as before;
  signed-in visitors reach those photos through the same URLs. Phase 3 does not change that.
- **A cache in front of the site** (a CDN, a server-level page cache) must honour `Cache-Control:
  private` and `Vary: Cookie`; the gate asks LiteSpeed's cache not to store anything, but cannot know
  that another layer does not. Do not switch on a caching layer without the acceptance test.
- **Browser cache after sign out.** Private media stays in the browser's HTTP cache (hashed, immutable,
  for speed) on the device that viewed it: not cleared by sign-out (a stolen or shared device is not
  in the model).
- **File permissions after an FTP upload** are the client's default (often 644), not the 600 the CLI
  writes; set `config.php` and `users.json` to 600 and `chronicle-private/` to 700 on the server.
- **The client address** is `REMOTE_ADDR`. Behind a proxy that makes it the proxy's address, set
  `CHRONICLE_GATE_CLIENT_IP_HEADER` AND `CHRONICLE_GATE_TRUSTED_PROXIES`; the header counts only from
  those addresses and only its last entry. A wrong list makes the limiter count the proxy as one client.
- **What only the live host can show** (never run against it): LiteSpeed's handling of the rewrite
  rules, that `Origin` and the cookie reach PHP, the `__Host-` cookie on the real domain, PHP's
  version and `password_verify` there. The checklist in [publishing.md](publishing.md#the-login-gate)
  has the commands.

## Share links (phase 3)

The owner shares **one** private (or unlisted) album, story or photo with someone who has no account.
The link is `https://<site>/s/<id>`, valid for 14 days by default and at most 90 (`--days`); there are no
perpetual links. The guest sees the **public site plus that item**, at the same URLs and with the same
interface as a signed-in visitor, and nothing else private.

### Design

- **A share is a capability checked against a server-side list**, not a signed token. The id is 128
  random bits as 22 characters of base64url in its one canonical spelling (the last character is one
  of `A`, `Q`, `g`, `w`; the gate refuses any other spelling of the same bytes, padding, another length
  or a percent escape). The list is `shares.json`; **revoking is deleting the record and uploading the
  file**, which is why a signed token (which would stay valid until it expired) was not used.
- **What the guest sees.** `shareView` (`src/lib/audience.ts`) is `publicView` plus the target, built with
  the same helpers: a shared album or story brings **all** its photos, private ones included (the owner
  shares it deliberately); a shared photo brings just that photo, and its page works even though its
  album is not visible. People data is stripped as usual (`sanitize`). Unlisted sections are not part of
  a share view, and **a share never carries an unlisted address**: an unlisted album, story or photo cannot
  be shared (it has its link already; the CLI says so), and a photo that has its own unlisted link is left out of
  a shared album or story (the CLI counts them). The build fails if a page or data file holds an unlisted slug. Pages still get their data only from `src/lib/build/chronicle.ts`; the choke-point test
  holds. On the shared item's own page a quiet line says "Shared with you until `<date>`" (under the
  heading of an album or story, in the photo page's toolbar).
- **The build.** `CHRONICLE_AUDIENCE=share` (only `astro build`: preview, dev and sync refuse it, so Astro's
  own servers never serve a share) with `CHRONICLE_SHARE_ID`; the build reads the record
  (target, path, expiry) from the store itself (`CHRONICLE_SHARES_FILE`), and fails, without naming the id,
  if the share is unknown, expired or its target is not in the index. It writes only into
  `dist-shares/<id>.staging/site/`, which `pnpm share` swaps in whole when everything worked (`assertShareBuildOutDir`: the same isolation rules as the full build, no links,
  never `dist/`, `public/` or the media folder), has `noindex, nofollow` on every page and no sitemap.
  Next to `site/`, **outside what the gate serves**, `dist-shares/<id>/media.json` lists the private
  media files this share may load (paths relative to the private media root: the poster variants and, for a video, its `.video.<hash8>.mp4` rendition and `.sprite.<hash8>.jpg` sprite, all from `artifactsOf`). The build never prints an
  id; `pnpm share` prints it only in `add` and `list`.
- **The store.** `shares.json` (`{ "version": 1, "shares": [ { id, kind, target, path, created, expires,
  note? } ] }`), written like `users.json` (a random temporary file, mode 600, one atomic rename).
  `pnpm share [--dev] add|list|extend|revoke|prune` edits it (`--dev`: `.chronicle-private-dev/`);
  `pnpm build:shares` builds every active share again (needed after `pnpm pipeline` changes the index).
  `extend` counts from now and is capped at 90 days from now; `add` says how many of the shared photos are
  private and why (counts by reason, no names) and warns when the target is public already. On the host the
  files are `chronicle-private/shares.json` and `chronicle-private/shares/<id>/{site/,media.json}`
  ([publishing.md](publishing.md#share-links)).

### The gate

- **`GET`/`HEAD /s/<id>`.** The id is parsed strictly. A valid, active share (`expires > now`: the
  boundary second counts as expired; the record, its `site/` folder and its `media.json` all readable)
  sets the share cookie and answers 303 to the record's `path` (checked again with `gate_safe_next`, `/`
  if it is not a safe path). A visitor with a valid **session** is sent to the same place **without** a
  cookie. An unknown, expired or malformed id is one small `noindex` HTML page with status 404 ("This link
  is not valid or has expired", a link home) that also clears the share cookie. Other methods: 405.
- **The share cookie** is `__Host-pc_share` on https and `pc_share` on the local http server (the same
  mechanism as the session cookie), holds the share's id, and has `Path=/`, `HttpOnly`, `Secure` on https,
  `SameSite=Lax`, and `Expires` (and `Max-Age`, which a device with a wrong clock respects) set to the
  share's expiry.
- **Requests with the share cookie.** A valid session wins and the share cookie is ignored (and left
  alone). Otherwise a valid, active share serves pages, data and assets from `shares/<id>/site/` by the
  same rules as the full site (including the fallback of `_astro` files to the public build).
  `/media/private/<file>` is served only if `<file>` is in that share's `media.json`, else 404; the path
  rules of [serving files](#serving-files) apply on top. The gate accepts exactly three name shapes in `media.json` (poster variant, video rendition, sprite); anything else makes the whole file invalid. An invalid or expired share cookie is cleared
  and the visitor gets the public site.
- **Where PHP is reached.** The host may answer some links itself, before PHP: an encoded slash (`%2F`) is a plain
  404 from Apache unless `AllowEncodedSlashes` is on, dot segments and `.json` names are 403 from the `.htaccess`.
  Those are refusals too and set no cookie; only a request that reaches PHP gets the small page and the cleared
  cookie (the e2e specs test the two separately).
- **The file that is served.** For a share, `/media/private/<file>` must be in the list by the requested name AND
  by the real file after `realpath` (a link inside the folder cannot make a listed name stand for another file).
  A record that ends more than 91 days from now (90 and a day of slack) makes the file invalid: no perpetual links
  even by hand edit.
- **Malformed `shares.json` or `media.json`** is written to the error log (the kind of problem, never the
  content) and means "no valid share": the public site, and signed-in visitors, work as before. This is
  deliberately different from `users.json`, whose damage stops the gate: a bad upload of a share file
  must not take the site down. One bad record spoils the whole file (the CLI never writes one); a share
  whose build or `media.json` is missing is not valid either. Ids are compared with `hash_equals`, every
  record, with no early exit.
- Every response keeps the gate's headers (`noindex`, `no-referrer`, `Vary: Cookie`, the LiteSpeed no-cache
  header, `private, no-cache`/`no-store`/`immutable` by kind), and `gate/htaccess` routes `^s/` to the gate
  with `[E=cache-control:no-cache]` and widens the cookie condition to the share cookie.

### Accepted risks (threat model: [above](#threat-model))

- **A forwarded link works for anyone** who has it until it expires or is revoked. That is what a
  capability link is; the id is unguessable, the point of the expiry and of `revoke` is that it ends.
- **The cookie lives until the share expires.** It is `HttpOnly`, but whoever uses that browser until then
  has the share; revoking ends it at the next request after `shares.json` is uploaded.
- **Guests' browsers keep cached private media** (`private, max-age=31536000, immutable`, for speed),
  also after the share ends. Same as for signed-in visitors.
- **One share cookie per browser: the last link opened wins.** A guest with two shares sees the one they
  opened last; the other works again when they open its link.
- **The guest can pass on what they see** (a photo they saved, an address in the share's site); a share does
  not stop people from copying what they were deliberately shown.
- **The id is in the owner's terminal output, shell history and the message they send**; the build and the
  leak check never print it, but the owner's machine is outside the model.
- **No lock across processes.** One owner runs `pnpm share`; two commands at the same moment can lose one
  change (each change re-reads the file right before writing, which makes the window small).
- **Revoking needs an upload.** Until `shares.json` is on the server the link works; a share's build folder
  on the host is harmless without its record, and `pnpm share prune` / `revoke` say what to delete.

## Review findings and what was done

An adversarial review (Codex) of 777957c found no session forgery and no path-confinement bypass, and
rated a public deployment HIGH risk for the reasons below. Each finding with its fix, or the reason it was
accepted at this threat level ([model](#threat-model)).

| # | Finding | Result |
|---|---|---|
| 1 | Publication keeps old media and pages; rollback can restore disclosed paths; the pipeline prunes locally only | Fixed: `pnpm publish:plan` lists uploads, deletions to do NOW (privacy) and later ones from a recorded manifest; `--rollback` refuses restoring non-public paths ([publishing.md](publishing.md#the-publish-plan)). `pnpm run deploy` runs the plan, the privacy deletions first, per target ([publishing.md](publishing.md#deploying-with-pnpm-deploy)) |
| 2 | Missing `visibility` read as public; only some keyword fields read; person keywords ignored; ambiguous metadata published | Fixed: policy version and explicit visibility required, `HierarchicalSubject` and one keyword union, keywords equal to registry names count as people, `needs-review` holds ambiguous photos as private |
| 3 | Host page cache could store audience-dependent responses | Fixed: LiteSpeed flags, directives and header on every gate response; acceptance test documented. Only the live host can confirm |
| 4 | Private media `immutable` and browser state survive logout; bfcache | Changed by the owner's decision: media stays `private, immutable` for speed (accepted risk: stolen or shared device); sign-out clears the recent searches and the trail; pages revalidate (`private, no-cache`) instead of `no-store` |
| 5 | Directory listing, stray files, symlink to a dotfile | Fixed: `Options -Indexes -MultiViews`, deny rules without `mod_rewrite`, recheck on the resolved path |
| 6 | Rate limit race, unbounded state, hard lock-out, spoofable client address | Fixed: one lock per key, bounded and swept state, per-login delay (max 30 s), trusted-proxy-only header. **Accepted:** no global semaphore on concurrent Argon2 verifications (small personal site; per-key locks bound a single guesser) |
| 7 | Users CLI races, predictable epochs, `gate:dev` sharing the production secret | Fixed: random 128-bit generation ids, separate dev store and secret that refuses the production key, exclusive random temp files, 0600/0700. **Accepted:** no cross-process lock on `users.json` (one owner edits it locally) |
| 8 | Full build could be written next to or through public folders | Fixed: exact full-build root by real path, no links, `127.0.0.1` only for the full dev server, realpath in the media middleware |
| 9 | Weak unlisted secret, `/u/` in robots.txt, cross-origin media | Fixed: 32-byte minimum with an obvious-pattern check and `pnpm secret:new`, `robots.txt` open and `X-Robots-Tag` plus meta robots, unlisted pages revalidate, cross-origin media with protected photos fails the build |
| 10 | Gate error output, hash format, `next` parsing, headers | Fixed: bootstrap error handling first, PHC check, aligned `next` table, HSTS, Permissions-Policy. **Accepted:** no CSP for HTML (risk of breaking the site for little gain); no cross-origin browser e2e for login CSRF (the Origin / `Sec-Fetch-Site` check has PHP unit tests) |
| 11 | Leak check blind to symlinks, file types, media metadata, derived leaks | Fixed (a) and (b): symlinks and special files, media metadata read with ExifTool. **Accepted:** (c) no differential double build (derived leaks such as counts or dimensions are not checked) |
| 12 | Weak hostile/404 tests; no WebKit | Fixed: exact 403/404, both audiences' 404 checked (neither build has a 404 page), WebKit project run once: raw-HTTP specs pass, signed-in browser specs fail on the `__Host-` Secure cookie over http (limitation, no HTTPS proxy) |
| 13 | Login page dark theme | Not reproduced in Chromium or WebKit at 1440 and 375 px (computed colours were already themed); hardened with theme tokens (fields, caret, autofill, label contrast) and a contrast test in both themes |

### Review findings, phase 3

A second adversarial review (Codex) of the share links. Each finding with its fix, or the reason it was accepted.

| # | Finding | Result |
|---|---|---|
| P1 | **High.** A share with an unlisted photo carries its `u/<slug>/` address in pages and data; the guest keeps a permanent link | Fixed: an unlisted target is refused by `pnpm share add` and `shareView`; photos with their own unlisted link are left out (counted by the CLI); a share build fails if any page or data file contains an unlisted slug |
| P2 | Overlaying a rebuilt share leaves removed pages on the host | Fixed in the procedure: a share's folder is replaced as a whole ([publishing.md](publishing.md#a-share-is-deployed-as-a-whole-folder)), every active share is replaced with a privacy-changing release, a share can be switched off by uploading `shares.json` without it; `pnpm build:shares` says so; `pnpm run deploy` replaces every active share (two renames, then the old copy is removed) and refuses a share build made from another index ([publishing.md](publishing.md#deploying-with-pnpm-deploy)) |
| P3 | `astro preview` could serve a share build without the gate | Fixed: the share audience requires `astro build`; preview, dev and sync throw (`integrations/chronicle-audience.ts`, tested) |
| P4 | The media allowlist is checked before a symlink is resolved | Fixed: the real file must be in the list too (PHP test with a link) |
| P5 | `check:leaks` failed on the public login page (page fingerprints) | Fixed: share builds carry an explicit marker, the scan looks for it; the e2e preparation runs the check after the shares exist |
| P6 | Leak scanner gaps: the store named by `CHRONICLE_SHARES_FILE`, escaped ids, ids in reports | Fixed: all three (tests plant each) |
| P7 | A failed `add` or `extend` could leave a half-written build or a changed record | Fixed: build into `<id>.staging` from a one-record store, swap in on success, change the store only then, re-reading it right before writing. **Accepted:** no lock across processes (one owner) |
| P8 | The gate accepts far-future expiries | Fixed: more than 91 days from now makes the file invalid (logged without ids) |
| P9 | The encoded-slash e2e case assumed PHP answers it | Fixed: host-level and PHP-level refusals are tested separately; Apache may answer `%2F` with a plain 404, which is fine |

### Review findings (Antigravity, 2026-11-18)

A third review, of the publication and deployment side (`pnpm run deploy`, the publish plan, shares, the gate's
routing and the docs). Each finding was checked against the code before it was fixed.

| # | Finding | Result |
|---|---|---|
| 1 | One global manifest: a privacy deletion deployed to one server is skipped for another; state lives in `.chronicle/` | **Fixed.** The published manifest, the private-media record and the delete-later list moved to `.chronicle-deploy/<host>__<docroot>/` (outside the pipeline output, git-ignored); the old files were moved there once. photos.paulbu.com is the only production site (no second one exists), so the per-target key costs nothing and stays; never delete `.chronicle-deploy/`. A manifest that cannot be read aborts, five backups are kept, vanished top-level page folders are removed |
| 2 | `.env` ignored by `pnpm build`; `deploy --skip-build` logs noindex ON for an indexable `dist/` | **Fixed, differently.** The live site's settings are in `.env.production`, loaded on top of `.env` by `pnpm run deploy` and `pnpm gate:config`; `.env` is local only and a local tool never takes a production key from it. The build reads the site URL and noindex from the process environment; deploy compares `dist/robots.txt`, the noindex meta and the canonical host with them before any upload, also with `--skip-build`, and refuses a dirty git tree |
| 3 | Rollback check approves shared pages and data that still carry a newly private photo | **Fixed.** A rollback whose archive holds anything not public now is refused; otherwise `check:leaks` runs on the restored tree first |
| 4a | `check:leaks` never scans share builds | **Fixed.** Each `dist-shares/<id>/site` is scanned (also before deploy) with the shared item's own photos allowed; other private ids and hashes, names, unlisted slugs, other share ids and `media-private` are leaks; a share whose target is gone fails with "revoke it" |
| 4b | A name only in a `People\|<Name>` keyword is not in `index.people` | **Fixed.** Confirmed with a failing test (fictitious names, through `extractFacts` and the pipeline): such a leaf is now a person like `PersonInImage` (`person:<id>`, in the people index, searched by `check:leaks`); mapping version bumped |
| 5 | A guest with a share cookie gets 404 on `/u/...` | **Fixed** in the gate: `u/` falls back to the public build like `_astro/` (PHP test) |
| 6 | `media-private/` is never pruned | **Fixed** (earlier commit): single files wait seven days; moves between the two sides are renames; `checkSteps` allows removal of single media files there only |
| 7 | Conflicting server paths of `chronicle-private/` | **Fixed (docs, `.env.example`).** `domains/<site>/chronicle-private` beside `public_html`, the FTP root being the site's folder; `CHRONICLE_GATE_PRIVATE_DIR` must equal it |
| 8a | Inode budget omits the full site and the shares | **Fixed (docs).** |
| 8b | Unchanged pages are uploaded again on every deploy | **Accepted.** Known limitation: rebuilds reset modification times; documented in publishing.md |
| 9 | A share is replaced by a slow `rm -r` of the live folder before the rename | **Fixed.** Two renames, then the old copy is removed |
| 10 | `--skip-build` uploads a stale share build; a deleted target blocks the release without advice | **Fixed.** `media.json` records the index hash and deploy refuses another state; the message names `pnpm share revoke`; `build:shares` is in the release sequence |
| 11a | A lost or unreadable manifest silently orphans deletions; vanished route folders stay | **Fixed.** Only a missing file means "none", five backups, vanished top-level folders are removed |
| 11b | A missing `.chronicle/media` queues live media for removal | **Fixed** (not in the owner's list, but delete-later now runs by itself): deploy stops when a published photo's file is not in the tree |
| 12 | A failed pipeline run moves media before aborting | **Fixed.** Moves are done once every photo succeeded, right before the index |
| 13 | Permissions set at the end; full site and shares go live before the new media | **Fixed.** chmod where files go up; public media and assets (add only) first |
| 14 | `CHRONICLE_SITE_URL` and `CHRONICLE_SITE_ORIGIN` can disagree | **Replaced by the owner's decision:** one setting, `CHRONICLE_SITE_URL`, for the build, the gate, the share links and the deploy; `CHRONICLE_SITE_ORIGIN` is removed and stops every tool while it is set; the default is https://photos.paulbu.com |
| 15 | Duplicate hash8 values give a false positive | **Fixed.** A hash lists every section it may appear in |
| 16 | Docs: rotating `CHRONICLE_SECRET` deletes late or now? | **Fixed (docs).** Now: the old `u/` pages and media are in delete-now |
| 17 | Docs: the grid tuple has an eighth field `dir` | **Fixed (docs, comments).** |
| 18 | Docs: `visibility` optional; a cache entry without facts is reused | **Fixed.** The docs say the index requires it; an entry without facts is refreshed |
| 19 | Docs: no upload automation, module map, README | **Fixed (docs).** |
| 20a | Docs: the `data-lights` preference | **Fixed (docs).** |
| 20b | `check:leaks --verbose` prints share ids | **Fixed.** Always redacted |
| 20c | Stale comments | **Fixed.** |
| 21a | Unbounded manifest backups | **Fixed.** Five are kept |
| 21b | Wrong `media-private/` layout in a test | **Fixed.** |

## Phases

1. **Done:** the public site contains nothing private; unlisted works without a server.
2. **Done: a PHP gate with login** ([above](#the-login-gate-phase-2)): a logged-in owner (or a family
   member) sees the merged site at the same URLs; the private photos are added behind the gate with
   the data of a full audience, and `media-private/` is served by the gate.
3. **Done: share links** ([above](#share-links-phase-3)): a private photo, album or story shared by a link
   with an expiry (14 days by default, 90 at most), revocable by uploading `shares.json`. There are no
   perpetual links for private content.
