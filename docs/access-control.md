# Access control

Who may see which photo, how the build keeps everything else out of the public site, and how that
is checked. **Phases 1 and 2 are done** (the public site, and the login gate for the owner and family);
phase 3 is at the end.

The owner exports private photos (of private people) into the same folder as everything else.
A single leak of a name, a private photo's id or a private media file into the public site is a
real harm, so the design is deliberately simple and every part of it can be checked: one rule per
photo, one filter, separate folders for the files, and a scan of what was built.

- [Threat model](#threat-model)
- [The rules](#the-rules)
- [The people registry](#the-people-registry)
- [Media separation](#media-separation)
- [The audience filter](#the-audience-filter)
- [Unlisted sections](#unlisted-sections)
- [The leak check](#the-leak-check)
- [The secret and its rotation](#the-secret-and-its-rotation)
- [Previewing everything locally](#previewing-everything-locally)
- [The login gate (phase 2)](#the-login-gate-phase-2)
- [Phases](#phases)

## Threat model

**Protected:** private photos, the people in them, and the unlisted albums and stories, against
anyone who only has the public site: visitors, crawlers, someone who guesses ids or URLs, someone
who reads the page source, the JSON data files, the sitemap or the media folder. In this phase the
public site simply contains nothing private. Not the pages, not the search or map data, not the
tags, not the media files.

**Not protected by the public site alone** (the gate adds what follows; its own limits are in
[its threat model](#the-login-gate-phase-2)):

- **Unlisted is secret-URL security.** `/u/<slug>/` is 22 characters of an HMAC (132 bits): it
  cannot be guessed, but anyone who has the link can open it, and can pass it on. It is not listed
  or indexed (`noindex`, `robots.txt`, no sitemap, `no-referrer`), but there is no login and no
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

## The rules

The pipeline decides, per photo, one `visibility` (`public`, `unlisted`, `private`) with the
reasons in `visibilityReasons`. The strictest of these wins (private, then unlisted, then public):

| Source | Result | Reason |
|---|---|---|
| Lightroom keyword `private` (any case) | private | `keyword` |
| A recognised person who is not on the allowlist | private | `person:<id>` |
| The photo's folder has `visibility: private` | private | `album:<id>` / `story:<id>` |
| The photo's folder has `visibility: unlisted` | unlisted | `album:<id>` / `story:<id>` |
| Nothing of the above | public | |

A face region **without a name** does not affect visibility: only named people do. Such regions
are kept in the index (for the future People section) and nothing else.

`visibility: public | unlisted | private` is a key of the front matter of an album or story
(default `public`). A wrong value, or a misspelt key such as `visbility`, is an error, not a
silent public.

**People** are read from Lightroom's face recognition: `XMP-iptcExt:PersonInImage` and the names of
`XMP-mwg-rs` face regions. Lightroom also writes the names as ordinary keywords; the pipeline takes
every person name (matched ignoring case and Unicode form) and the keyword `private` out of `tags`,
so a name never becomes a tag. In Lightroom's export keep **"Remove Person Info" unchecked** (see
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
timeline or map; "copy link" copies the secret URL. `robots.txt` disallows `/u/`; the sitemap skips
it; the host should add an `X-Robots-Tag` ([publishing.md](publishing.md#unlisted-sections-and-private-media)).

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

Names, ids and slugs are masked in the report (`--verbose` shows them). The one exception to the
name scan is the exact strings of the site's own dictionary (`src/i18n/en.ts`): the owner's name in the
site description is published on purpose. `tests/check-leaks.test.ts` plants each kind of leak and
proves it is caught.

## The secret and its rotation

`CHRONICLE_SECRET` in `.env` ([.env.example](../.env.example)). It is required as soon as a folder is
unlisted; the pipeline fails with a clear message otherwise and never prints it. Rotating it changes
every slug: **all unlisted links stop working** (the new pages are under new addresses; the old
files are pruned). That is the way to revoke all of them. Do not commit it.

## Previewing everything locally

`CHRONICLE_AUDIENCE=full pnpm dev` makes the dev server show private photos too, with a red
**PRIVATE PREVIEW** bar on every page, so you can check them. A build with that audience is
refused unless it goes into a folder of its own: see [the two builds](#the-two-builds). It is
guarded three ways: the Astro
integration refuses a full build whose output folder is `dist/` or has no "full" in its name, the data module throws outside
`astro dev` and `pnpm build:full` (below), and `pnpm check:leaks` would catch the result. In this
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

`CHRONICLE_AUDIENCE=full` is allowed in a build only when the output folder is not `dist/` and its
name contains "full" (`assertFullBuildOutDir`, checked by the Astro integration against the folder
Astro really resolved and again where the data is loaded), so a typo cannot turn into a public full
site. `pnpm check:leaks` scans `dist/` only, and now also fails on PHP, `.htaccess`, the users file,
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
| anything under `/media/private/` | the gate, always (404 without a valid session) |
| `/media/` (public and unlisted media) and `/favicon.svg` | Apache, as static files, cookie or not |
| any other request **with the session cookie** | the gate: serves the file from the full build, or, if the cookie is not valid, clears it and serves the public file |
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
working at once. A removed and re-added login never gets an old epoch back (epochs start at the
creation time). The secret is at least 32 random bytes of hex in `config.php`; the gate refuses to
run without it.

### Login and logout

- `POST /login` (login, password, next). The request must carry `Origin` equal to the configured
  site origin; without a usable `Origin` (absent, or `null`, which the browser sends from our own
  no-referrer pages) it must carry `Sec-Fetch-Site: same-origin`. This stops login CSRF.
- Passwords are Argon2id hashes (19 MiB, 2 passes; made by `pnpm users`, checked with PHP's
  `password_verify`, or libsodium where PHP has no Argon2). An unknown login is verified against a
  dummy hash of the same cost, so the time of a failure does not say which logins exist. A wrong
  login, a wrong password and a malformed request all get the same redirect to `/login/?error=1`.
- Failures are counted per client address (an IPv6 address by its /64) and per login in small files
  with `flock`; five in 15 minutes give HTTP 429 with `Retry-After`, checked before the password is
  looked at. A success clears that login's count, not the address's.
- `next` is accepted only as a same-origin absolute path (one leading slash, a short character
  allowlist, nothing that percent-decodes to `//`, a backslash or a control character, never
  `/login` or `/logout`); anything else is `/`. The same table runs against the PHP and the browser
  mirror (`gate/tests/next-cases.json`).
- `POST /logout` clears the cookie (same attributes, already expired). It is a plain form, no
  script: the Origin check and `SameSite=Lax` already stop a foreign page from signing anyone out,
  and a token in a static page would need the gate to rewrite HTML. A GET never logs out.

### Serving files

The gate maps a URL to a file in `gate/lib/paths.php`, in this order: decode once and refuse
anything still containing `%` (double encoding); refuse NUL and other control characters,
backslashes, invalid UTF-8, empty segments (`//`) and any segment starting with a dot; take the
extension from an allowlist (html, json, js, css, xml, txt, svg, woff2, avif, jpg, jpeg, webp, png,
ico, webmanifest; the private media folder takes the image types only); `realpath` the result and
require it to be inside the real root, with the separator in the prefix test, a regular file whose
real name is also allowed (so a symlink out of the root, or onto a `.php`, is a 404). `/x` becomes
a 301 to `/x/` only where `x/index.html` exists. Everything else is a 404 (the build's own
`404.html` when there is one). Every response carries `X-Robots-Tag: noindex, nofollow`,
`Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
`Vary: Cookie`; pages and data are `private, no-store`, hashed assets and media
`private, max-age=31536000, immutable`; SVG gets a sandboxing CSP.

### Where each control lives

| Control | Where |
|---|---|
| Full build only into its own folder | `src/lib/build/audience.ts` `assertFullBuildOutDir`, `integrations/chronicle-audience.ts` |
| Public build has no gate code or secret | `scripts/leaks.ts` `scanGate`, `isGateFile` |
| Token sign and verify | `gate/lib/token.php` `gate_token_issue`, `gate_token_verify` |
| Session valid (user exists, epoch) | `gate/lib/handler.php` `gate_session_login` |
| Origin check (login CSRF) | `gate/lib/handler.php` `gate_origin_ok` |
| Password check, timing equalisation | `gate/lib/handler.php` `gate_login`, `gate/lib/users.php` `gate_verify_password`, `GATE_DUMMY_HASH` |
| Rate limit | `gate/lib/ratelimit.php` |
| Open redirect | `gate/lib/next.php` `gate_safe_next` (mirror: `src/lib/safe-next.ts`) |
| Path to file | `gate/lib/paths.php` `gate_parse_path`, `gate_resolve_file`, `gate_confine` |
| Response headers, redirect and header-injection guards | `gate/lib/http.php` |
| Configuration and weak-secret refusal | `gate/lib/config.php` |
| Routing | `gate/htaccess` (read by `gate/dev/rewrite.php` locally) |
| Argon2id hashes, users, revocation | `scripts/gate-lib/users-store.ts` |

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
- **Lockout by an attacker.** Five wrong tries for a login lock that login for 15 minutes for
  everyone, the owner included; the address limit stops one machine, not a distributed attempt. The
  cost is a short wait; the alternative (never locking) is worse.
- **Shared hosting.** Other accounts on the same server may be able to read files the web server can
  (`users.json` holds hashes, `config.php` the secret) unless permissions are tight; the files are
  written with mode 600 and the private folder is outside the docroot, but the host's isolation is
  not under our control. Anyone with FTP or hPanel access to the account is outside the model.
- **PHP version and extensions** come from the host (the code targets PHP 8.1 and needs `hash`, and
  `password_verify` with Argon2id or `sodium`); a change of version in hPanel can break the gate. It
  fails closed (a 500, never the full site).
- **Rate-limit state is files** on a shared disk: enough for one family, not a defence against a
  flood. Typing many random logins creates small files; they are swept after a window.
- **Time of check, time of use.** The gate resolves a path and then reads it; someone who can write
  inside the roots could swap a link in between. Only the owner can write there.
- **`Origin` and `Sec-Fetch-Site`** are enforced by browsers. A scripted client can send anything,
  which is no CSRF risk (it has no victim's cookie).
- **Unlisted media** (`/media/u/<slug>/`) stays public static files, secret by its address as before;
  signed-in visitors reach those photos through the same URLs. Phase 3 does not change that.
- **A cache in front of the site** (a CDN, a server-level page cache) must honour `Cache-Control:
  private, no-store` and `Vary: Cookie`; the gate cannot know that one does not. Do not switch on a
  caching layer for the site without testing a signed-in and an anonymous request against it.
- **File permissions after an FTP upload** are the client's default (often 644), not the 600 the CLI
  writes; set `config.php` and `users.json` to 600 and `chronicle-private/` to 700 on the server.
- **The client address** is `REMOTE_ADDR`. Behind a proxy that makes it the proxy's address, set
  `CHRONICLE_GATE_CLIENT_IP_HEADER` to a header the host sets itself; a header a visitor can set
  must never be named there.
- **What only the live host can show** (never run against it): LiteSpeed's handling of the rewrite
  rules, that `Origin` and the cookie reach PHP, the `__Host-` cookie on the real domain, PHP's
  version and `password_verify` there. The checklist in [publishing.md](publishing.md#the-login-gate)
  has the commands.

## Phases

1. **Done:** the public site contains nothing private; unlisted works without a server.
2. **Done: a PHP gate with login** ([above](#the-login-gate-phase-2)): a logged-in owner (or a family
   member) sees the merged site at the same URLs; the private photos are added behind the gate with
   the data of a full audience, and `media-private/` is served by the gate.
3. **Signed share links:** a private photo or album shared by a signed link, by default for 14 days and
   revocable. There are no perpetual links for private content.
