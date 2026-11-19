# Publishing

How a new state of the site gets onto the static host without a visitor, or a browser that still
holds the previous state, meeting a half-published one. `pnpm run deploy` ([below](#deploying-with-pnpm-deploy)) does all of this over FTPS; the rest of this file
is the procedure it follows and the one to follow by hand, written for a shared host that takes FTP or rsync, with `dist/` and
`media/` uploaded separately. Nothing here has been run against the live host: the commands and the
`.htaccess` are starting points to try, and are marked where that matters.

- [What is immutable and what is not](#what-is-immutable-and-what-is-not)
- [The upload order](#the-upload-order)
- [Deleting: privacy first, the rest late](#deleting-privacy-first-the-rest-late)
- [Cache headers](#cache-headers)
- [Rollback](#rollback)
- [Unlisted sections and private media](#unlisted-sections-and-private-media)
- [The login gate](#the-login-gate)
- [Share links](#share-links)
- [Deploying with pnpm deploy](#deploying-with-pnpm-deploy)
- [The two env files](#the-two-env-files)
- [Switching to real content](#switching-to-real-content)
- [Inode budget](#inode-budget)
- [Recovery assumptions of the pipeline](#recovery-assumptions-of-the-pipeline)
- [Before publishing: the checklist](#before-publishing-the-checklist)

## What is immutable and what is not

| Class | Where | Changes at the same URL? |
|---|---|---|
| Media | `media/<year>/<id>.w<edge>.<hash8>.<ext>` (poster variants), `<id>.video.<hash8>.mp4` (a video's rendition), `<id>.sprite.<hash8>.jpg` (its scrub sprite), `<id>.full.<hash8>.jpg` (a photo's download) | **Never.** `hash8` comes from the bytes of the source and the encoding settings, so a name always means the same bytes. A changed photo or setting gets new names. |
| Build assets | `_astro/*` (JS, CSS, fonts) | **Never.** Astro puts a content hash in every file name. |
| Pages | `index.html`, `photo/<id>/index.html`, `album/…`, `story/…`, `albums/`, `stories/`, `search/`, `map/` | **Yes.** The same URL shows new content after a rebuild. |
| Data | `data/*.json`: `search`, `map`, `palette`, `timeline/<year>`, `context/album/<id>`, `context/story/<id>`, `downloads/album/<id>`, `downloads/story/<id>`, `downloads/u/<slug>` | **Yes**, and they are *not* versioned: a change of their format reuses the URL. |
| Site files | `sitemap-index.xml`, `sitemap-0.xml`, `favicon.svg` | Yes. |

What follows from this: an immutable file can be uploaded at any time and never conflicts with what
is live; a mutable file is the moment of switching. Every rule below is about doing the
immutable uploads first, the mutable ones in an order that never links to something absent, and
the deletions of anything non-public first and of the rest late.

## The upload order

For an ordinary content change (new photos, edited text, a new album):

1. **New media.** Everything in `.chronicle/media/` the server does not have yet. Nothing refers to
   these files yet, so nothing can break. Add only; do not delete.
2. **New build assets.** The files of `dist/_astro/` the server does not have. The old pages still
   use their own, older names, which stay.
3. **Detail pages.** `dist/photo/`, `dist/album/`, `dist/story/`: the pages that are linked *to*.
4. **Data.** `dist/data/**`.
5. **Index pages.** `dist/index.html`, `dist/albums/`, `dist/stories/`, `dist/search/`,
   `dist/map/`, then the sitemap. These link to the detail pages, which are already there.

With this order a visitor on the old state keeps a working site (the old media and assets are
untouched), one who arrives in the middle sees either the old or the new state of each page, and no
page links to a photo page, an image or a script that does not exist yet.

**A change of a wire format is different.** The decoders in the browser (`src/lib/grid/tuples.ts`
and the records built on it) require exact lengths and the URLs carry no version. Between uploading
new `data/*.json` and a browser having the matching script, an old cached page with old script
would read the new format: it now shows the error states ("could not load", a Retry button)
instead of nothing or a wrong list, but it is still an error until the visitor reloads. Make such a
change in a quiet moment, do steps 2 to 5 in one short pass, and give HTML a short cache time (below)
so the window is minutes. If this ever has to be avoided altogether, the endpoints can get a version
in their path (a constant shared by the encoder and the decoder, `data/v2/…`) so that incompatible
changes use new URLs; it needs the routes under `src/pages/data/` to take a parameter, which is why
it is not done now.

## Deleting: privacy first, the rest late

`pnpm pipeline` prunes the local `.chronicle/media/` at once. On the server deletions come in two
kinds, and `pnpm publish:plan` sorts them for you:

- **Delete NOW**: anything that was public and must not be any more: the page and the old media of a
  photo that became private or unlisted or was removed, a removed unlisted section (also after a
  rotation of `CHRONICLE_SECRET`), obsolete pages and data files. A privacy change must take effect
  immediately; the old content is otherwise still public at its old address.
- **May be deleted later**: ordinary superseded immutable assets: `_astro/*` files no page uses any
  more and the older encodings of a photo that is still published in the same place. Their old pages
  and tabs may still name them, so keep them for about seven days. The same goes for the files of
  `media-private/` that are no longer local (a deleted photo, a re-export under a new hash): deleting
  from the private folder is never a privacy matter, the seven days are only so that a signed-in
  visitor's open page does not lose an image. `pnpm run deploy` removes both kinds by itself once they
  are past the period ([delete later](#delete-later)).
- **A photo that changes side** (public to private, or back) keeps its file names, so `pnpm run deploy`
  *moves* the files on the server instead of uploading them again. Public to private is the privacy
  deletion of the public copy: the move is attempted first, and the public path is removed in the same
  step either way, so a failed move never leaves the public file ([deploying](#what-a-deploy-does)).

### The publish plan

```
pnpm build                        # and pnpm check:leaks
pnpm publish:plan                 # writes .chronicle/publish-plan/: upload*.txt, delete-now.txt,
                                  # delete-later.txt and publish.sh (a dry-run rsync/ssh script)
# ... upload as described below ...
pnpm publish:plan --record        # remember this tree as the published one
```

It compares the public tree (`dist/` and `.chronicle/media/`) with `.chronicle/published-manifest.json`
(the tree you recorded after the last upload; the previous one is kept as
`published-manifest.<time>.json`; the first run has no manifest, so everything is an upload). It exits
with 1 when `delete-now.txt` is not empty, so a script cannot overlook it. It uploads and deletes
nothing: `publish.sh` only prints its commands until you run it with `DRY=` (and `HOST`, `DOCROOT`
set). Do the deletions of `delete-now.txt` **before anything else**, then upload in the order below,
then `--record`. Over plain FTP, work through the lists with your client's delete and upload; do not
use plain FTP over the internet (passwords and cookies in clear): SFTP or rsync over SSH.

Changed pages and data are overwritten by the upload itself. The plan covers the public docroot; the
full site and `media-private/` behind the gate are changed the same way (the files are not public, so
there is no urgency).

- Keep each published `index.json` and `dist/` archived with its manifest (a dated folder outside the
  repository); rollback needs the manifest.
- A bulk change of encoding settings (a new size, a new quality) renames every media file: for the
  retention period the server holds the old *and* the new set (see the inode budget).

## Cache headers

Three classes, three policies:

| Class | `Cache-Control` | Why |
|---|---|---|
| `media/**`, `_astro/**` | `public, max-age=31536000, immutable` | The name changes when the bytes do. |
| HTML pages, `data/*.json` | `no-cache` (revalidate every time; the server answers 304 when unchanged) or `max-age=300` | Same URL, new content after a publication; short or revalidated so a new state reaches visitors within minutes. |
| `sitemap*.xml`, `favicon.svg` | `max-age=3600` | Rarely change; not critical. |

Also compress text (`html`, `json`, `css`, `js`, `svg`, `xml`); do not compress `avif`, `jpg`, `mp4`,
`woff2`. `gate/htaccess` has `AddType video/mp4 .mp4`; the immutable rule above covers every file of
`media/`, so renditions and sprites get it too (byte ranges are the server's own for public files).

**Untested against the live host.** An example for Apache or LiteSpeed (`mod_headers`,
`mod_deflate`), kept as small files per folder so that no `<If>`/`<LocationMatch>` support is
needed. `media/.htaccess` and `_astro/.htaccess`:

```apache
<IfModule mod_headers.c>
  Header set Cache-Control "public, max-age=31536000, immutable"
</IfModule>
```

The site root `.htaccess`:

```apache
<IfModule mod_headers.c>
  <FilesMatch "\.(html|json)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
  <FilesMatch "\.(xml|svg)$">
    Header set Cache-Control "max-age=3600"
  </FilesMatch>
</IfModule>
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json image/svg+xml application/xml
</IfModule>
DirectoryIndex index.html
```

(`photo/<id>/` is a directory with an `index.html`, so `DirectoryIndex` and a host that serves it
without a redirect loop are what the URLs rely on.) After the first upload check the headers of one
file per class with `curl -I`.

## Rollback

A rollback is publishing the previous state again, with the same order, with one rule:
**never restore anything that describes a photo or collection that is not public any more.** An archived
state may contain the page or the media of a photo that you have made private since, and also the shared
files that carry its title, place and hash: the index pages, `data/search.json`, `data/map.json`, the
timeline and context data, the filmstrips of neighbouring photo pages, the album pages and the sitemap.
Putting any of them back would disclose it again.

```
pnpm publish:plan --rollback archive/2026-11-01/published-manifest.json
```

compares the archived manifest with the current index and tree. If the archived state holds **any** path
that is not public now (a photo made private, unlisted or removed, a removed unlisted section), the
rollback by copying files is **refused** (exit code 1): rebuild instead, from the content as it is now
with the change you want to undo reverted (`pnpm pipeline && pnpm build && pnpm check:leaks`), and publish
that as a new state. Otherwise the check passes, and before uploading anything restore the archived `dist/`
into a folder of its own and run `CHRONICLE_DIST_DIR=<that folder> pnpm check:leaks` on it.

1. Upload the archived previous `dist/` pages and data (steps 3 to 5 above).
2. Nothing in `media/` needs to be uploaded, as long as the rollback is inside the retention window.
   Check one photo page and one image.

Past the window the media of the previous state may be gone. Then the only way back is to rebuild
that state from the content it came from (`pnpm pipeline` and `pnpm build`, the media names are
reproducible for the same source bytes and settings) and publish it as a new state. This is why
the content root, not the server, is the backup.

## Unlisted sections and private media

- **Never upload `media-private/`** (`.chronicle/media-private/`) into the docroot or next to
  `media/`: it holds the files of private photos. Upload `.chronicle/media/` there, which includes the
  unlisted photos under `media/u/<slug>/`. The private files have exactly one place on the host, the
  folder outside the docroot that the login gate reads ([below](#the-login-gate)). Run `pnpm check:leaks` on the build first; it also lists any
  file in `media/` that does not belong there.
- The upload order does not change: `media/u/<slug>/` is new media (step 1), `dist/u/` is part of the
  detail pages (step 3).
- `robots.txt` (the endpoint `src/pages/robots.txt.ts`) does **not** disallow `/u/`: a crawler that may not fetch a page cannot see its
  `noindex`. The pages carry `<meta name="robots" content="noindex, nofollow">`, and `gate/htaccess` adds
  `X-Robots-Tag: noindex, nofollow` to everything under `/u/` and `/media/u/` (pages and media), and
  `Cache-Control: no-cache` to the pages under `/u/` (untested against the live host, like the rest of
  this file):

  ```apache
  <IfModule mod_headers.c>
    <If "%{REQUEST_URI} =~ m#^/(u|media/u)/#">
      Header set X-Robots-Tag "noindex, nofollow"
    </If>
    <If "%{REQUEST_URI} =~ m#^/u/#">
      Header set Cache-Control "no-cache"
    </If>
  </IfModule>
  ```
- Private and unlisted media are served by this site: if `PUBLIC_MEDIA_BASE` points to another origin
  (a CDN) while the build has any unlisted or private photo, the build fails. Keep `/media`.
- Make `CHRONICLE_SECRET` with `pnpm secret:new` (32 random bytes); the pipeline refuses a short or
  patterned one.
- Rotating `CHRONICLE_SECRET` renames every unlisted section: the old `u/<slug>/` pages and
  `media/u/<slug>/` files are no longer in the tree, so `pnpm publish:plan` puts them in **delete now**
  ([deleting](#deleting-privacy-first-the-rest-late)): they go before anything is uploaded, and that is when the
  old links stop working.

## The login gate

The owner and family see the private photos at the same URLs as everybody else sees the public site,
by signing in ([how it works and what it does not protect against](access-control.md#the-login-gate-phase-2)).
This needs a second copy of the site (the full build), the private media, a small PHP gate and an
`.htaccess`. Nothing here has been run against the live host: the host-specific steps are marked,
and the checks at the end are how you find out.

### What goes where

```
/home/<user>/domains/<site>/            the website's folder: the FTP root of this account, and the base of
│                                       CHRONICLE_FTP_DOCROOT and CHRONICLE_FTP_PRIVATE (pnpm run deploy)
├── chronicle-private/                  BESIDE public_html, not inside it: the web server serves public_html only
│   ├── config.php                      secret and site origin, mode 600     (pnpm gate:config)
│   ├── users.json                      logins and password hashes, mode 600 (pnpm users)
│   ├── shares.json                     the share links, mode 600            (pnpm share)
│   ├── shares/<id>/site/, media.json   one share's build and its media list (dist-shares/<id>/)
│   ├── site/                           the full build   (dist-full/)
│   ├── media-private/                  private photos' files (.chronicle/media-private/)
│   ├── gate/lib/*.php                  the gate's code  (gate/lib/)
│   └── state/                          rate-limit files; the gate creates it, mode 700
└── public_html/                        the docroot
    ├── index.html, photo/, _astro/ ... the public build (dist/)
    ├── media/                          public and unlisted media (.chronicle/media/), as before
    ├── gate.php                        the entry point (.chronicle-private/gate.php)
    └── .htaccess                       the routing and headers (gate/htaccess)
```

`public_html` holds **one** PHP file, `gate.php`, which only loads the code from `chronicle-private/`.
That keeps the gate's code, the users and the secret out of anything the web server can serve, and
lets you update the gate without touching the docroot. (One file in the docroot would be simpler to
upload, but then every line of it is web-reachable, and a PHP failure that printed source would print
all of it.) The `.htaccess` also refuses `.php` other than `gate.php`, dotfiles, `gate/`,
`users.json` and `config.php` if one is uploaded there by mistake.

### One-time setup

1. **PHP and HTTPS in hPanel.** Websites, Manage, Advanced, **PHP Configuration**: choose PHP 8.1 or
   newer (the code uses nothing newer than 8.1) and check that `sodium` (or Argon2 in the password
   hashing) is enabled. Under **SSL**, turn on **Force HTTPS**: the session cookie is `Secure`, and a
   plain-http login would never stay signed in. Open `https://photos.paulbu.com/` and check the padlock.
2. **Secrets and settings in `.env.production`** ([.env.production.example](../.env.production.example); [the two env files](#the-two-env-files)):
   `CHRONICLE_SESSION_SECRET` (`openssl rand -hex 32`, not the unlisted key `CHRONICLE_SECRET`),
   `CHRONICLE_SITE_URL=https://photos.paulbu.com` (the one setting of the site's origin: the build, the gate's Origin
   check and the share links all use it) and `CHRONICLE_GATE_PRIVATE_DIR` (the absolute
   path of `chronicle-private/` on the server, which is `/home/<user>/domains/<site>/chronicle-private`
   when the FTP root is the site's folder; File Manager or SSH shows the home path). **It must be the
   folder `pnpm run deploy` fills** (`<FTP root>/<CHRONICLE_FTP_PRIVATE>`): a path that differs makes
   `gate.php` fail every request with "Server error". Only if the site
   sits behind a proxy that makes `REMOTE_ADDR` the proxy's: `CHRONICLE_GATE_CLIENT_IP_HEADER` and
   `CHRONICLE_GATE_TRUSTED_PROXIES` together (the header counts only from those addresses, last entry).
   Do not commit `.env.production`. `pnpm secret:new -- --hex` makes the session secret.
3. **Make the two files that belong to this installation:** `pnpm gate:config` writes
   `.chronicle-private/config.php` (mode 600) and `.chronicle-private/gate.php`. It never prints the
   secret.
4. **Make the first user:** `pnpm users add <login>` asks for a password twice without showing it (at
   least 12 characters) and writes `.chronicle-private/users.json`. Use a password manager.
5. **Create the private folder** on the server (SSH or File Manager): `chronicle-private/` with
   permission 700 (`chmod 700 ~/domains/<site>/chronicle-private`), beside `public_html`, not inside it
   (`pnpm run deploy` creates it with 700).
6. **Upload the private files** (`rsync -av` over SSH where the plan has it, SFTP otherwise; `HOST` is
   your SSH target):

   ```
   rsync -av gate/lib/ HOST:chronicle-private/gate/lib/
   rsync -av .chronicle-private/config.php .chronicle-private/users.json HOST:chronicle-private/
   ssh HOST 'chmod 600 ~/chronicle-private/config.php ~/chronicle-private/users.json'
   ```

   Over FTP the permissions are whatever the client sets: set 600 on both files and 700 on
   `chronicle-private/`, `state/` and `media-private/` (File Manager, Permissions) after every upload.
   **Do not use plain FTP over the internet** (the password and the files travel in clear): use SFTP or
   rsync over SSH, or FTPS.
7. **Upload the docroot files:** the public site as in [the upload order](#the-upload-order), plus
   `.chronicle-private/gate.php` as `public_html/gate.php` and `gate/htaccess` as
   `public_html/.htaccess`. The `.htaccess` includes the cache rules of [Cache headers](#cache-headers)
   for pages and data; keep the small `media/.htaccess` and `_astro/.htaccess` files of that section.
8. **Build and upload the full site and the private media** (below), then run the checks.

### Each release

The public build and the media go as before. In addition, with the same pipeline output:

```
pnpm pipeline
pnpm build && pnpm check:leaks          # the public site: nothing private, no gate code, no symlinks, media without metadata
pnpm build:full                         # dist-full/: everything, noindex, no sitemap (only into dist-full/)
pnpm build:shares                       # every active share again, from this index (check:leaks scans them too)
```

1. **Private media** `.chronicle/media-private/` to `chronicle-private/media-private/`: add only, and
   delete late by the same rule as [the public media](#deleting-privacy-first-the-rest-late). The names are
   immutable (`hash8`) just like the public ones.
2. **The full site** `dist-full/` to `chronicle-private/site/`, in the same order as the public one:
   `_astro/` first, then detail pages, then data, then the index pages; delete late. A signed-in
   visitor whose page still names an older `_astro` file is served the public build's copy of it if the
   full one is gone, so the order is forgiving, but keep it.
3. **The public build** to the docroot as in [the upload order](#the-upload-order).

Both builds come from the same index in one sitting; never publish one without the other (a private
photo that appears in the full site's data needs its files in `media-private/` already).

### Users and sessions

| Task | How |
|---|---|
| Add a user | `pnpm users add <login>`, then upload `.chronicle-private/users.json` |
| List users | `pnpm users list` (logins only) |
| Change a password | `pnpm users remove <login>`, `pnpm users add <login>`, upload. The old sessions end with the removal |
| End one user's sessions (a lost phone, a shared computer) | `pnpm users revoke <login>`, upload `users.json`. Cookies issued before stop working at the next request; the user signs in again |
| Remove a user | `pnpm users remove <login>`, upload |
| Sign everybody out | change `CHRONICLE_SESSION_SECRET`, `pnpm gate:config`, upload `config.php` |

`users.json` is the only thing that changes for users: nothing is in a database, and nothing
happens until you upload it. Keep a dated copy outside the repository if you like; it contains
hashes, not passwords. **Never restore an old copy after a revoke:** the session generation ids (`epoch`)
are random per user and per revocation, so an old file brings back the old ids and with them every
cookie that was issued under them. A `users.json` of the earlier format (version 1) is upgraded by the
next `pnpm users` command with fresh ids, which signs everybody out once; `pnpm users` writes the file
with mode 600 and replaces it atomically. Permissions on the server: `chronicle-private/` 700,
`config.php` and `users.json` 600, `state/` 700 (the gate creates it).

### Checks after the first upload and after any change of the gate

Replace the host. Each expected answer is a statement about the gate; a different one is a finding.

```
curl -sI https://photos.paulbu.com/ | head                       # 200, Cache-Control: no-cache, Vary: Cookie (a signed-in page: private, no-cache; private media: private, max-age=31536000, immutable)
curl -si https://photos.paulbu.com/media/private/2025/x.avif      # 404, body "Not found" (PHP answered)
curl -sI https://photos.paulbu.com/gate/lib/handler.php           # 403 or 404, never source
curl -sI https://photos.paulbu.com/.htaccess                      # 403
curl -s https://photos.paulbu.com/_astro/ | head -c 200            # 403 or 404, never a directory listing
curl -sI https://photos.paulbu.com/data/                           # 403 or 404, never a listing
curl -sI https://photos.paulbu.com/notes.json                      # 403 (json outside data/ is refused)
curl -sI https://photos.paulbu.com/users.json                     # 403 or 404
curl -si -X POST https://photos.paulbu.com/login -d login=x -d password=y \
     -H 'Origin: https://evil.example'                           # 403
curl -si -X POST https://photos.paulbu.com/login -d login=x -d password=y \
     -H 'Origin: https://photos.paulbu.com'                       # 303 to /login/?error=1, no Set-Cookie
curl -si -H 'Cookie: __Host-pc_session=garbage' https://photos.paulbu.com/data/search.json
                                                                 # 200 with the PUBLIC data; a Set-Cookie that clears it
```

Then in a browser: sign in; look at the cookie in the developer tools (`__Host-pc_session`, Secure,
HttpOnly, SameSite Lax, about 30 days); open a private photo at its normal URL; reload the timeline
(the private photos are in it); open the settings (Signed in, Sign out); sign out and check that the
photo's URL is a 404 again. In the files of the account, look at the PHP error log for lines
starting `[chronicle-gate]`. What only these steps can show, because it depends on the host and has
never been run there: LiteSpeed's treatment of the rewrite rules (the cookie condition and the
`media/private` rule), that the `Origin` header and the cookie reach PHP, the `__Host-` cookie on the
real domain, the PHP version and Argon2 support, and the file permissions.

### Host cache acceptance test (LiteSpeed)

Hostinger's LiteSpeed may have a page cache (LSCache) on. The gate answers the same URL differently
for a signed-in and an anonymous visitor, so no cache may store or serve those answers. Three layers
([the controls](https://docs.litespeedtech.com/lscache/devguide/controls/)): `[E=cache-control:no-cache]`
on every rewrite rule that routes to PHP, `X-LiteSpeed-Cache-Control: no-cache` on every PHP response
(plus `private, no-cache` or `private, no-store` and `Vary: Cookie`), and `CacheDisable`/`CacheLookup`
in `<IfModule LiteSpeed>`. Nothing here has run on the live host: do this on a **disposable
deployment** (a subdomain with a copy of the site and a test user) before the real one:

```
H=https://test.example.com ; C='__Host-pc_session=<a real cookie from signing in>'
for i in 1 2; do                      # anonymous, signed in, anonymous, again
  curl -s -D- -o /dev/null $H/                     | grep -iE '^(HTTP|x-litespeed-cache|cache-control)'
  curl -s -D- -o /dev/null -H "Cookie: $C" $H/     | grep -iE '^(HTTP|x-litespeed-cache|cache-control)'
done
curl -s $H/data/search.json | head -c 300          # public data
curl -s -H "Cookie: $C" $H/data/search.json | head -c 300   # more records: the private photos
curl -s -o /dev/null -w '%{http_code}\n' $H/media/private/<year>/<a private file>   # 404, anonymous
```

Expected: no response carries `x-litespeed-cache: hit` (a `miss` or no such header is fine), the
signed-in answers always differ from the anonymous ones in the same round, and the anonymous
request after a signed-in one never shows private records. A `hit` on any of them means the cache
is on for those URLs: switch the cache off for the site in hPanel (Caching) and repeat.

### Rollback

- **The gate misbehaves:** put back the previous `.htaccess` (the one without the gate rules). Without
  the rewrite rules nothing reaches PHP: the public site is served as before and nobody can reach the
  private photos (signed-in visitors see the public site until it is fixed). `gate.php` and the
  private folder can stay.
- **A bad full build:** upload the archived previous `dist-full/` to `chronicle-private/site/` in the
  usual order; the private media is immutable and still there under the retention rule.
- **Never** "fix" an incident by copying `dist-full/` or `media-private/` into the docroot.

### If the host refuses `Options`

`gate/htaccess` starts with `Options -Indexes -MultiViews`. A host that does not allow `Options` in
`.htaccess` (`AllowOverride` without `Options`) answers 500 to the whole site: remove that line and
check by hand that `https://photos.paulbu.com/_astro/` and `/data/` are not listed (`curl -s` shows an
index page if they are); ask the host to disable directory listing otherwise. The `<FilesMatch>` and
`<If>` deny rules do not depend on it or on `mod_rewrite`.

## Share links

A share link (`https://photos.paulbu.com/s/<id>`) shows one private or unlisted album, story or photo to
someone without an account, for 14 days by default (90 at most): [how it works and what it does not protect
against](access-control.md#share-links-phase-3). It lives in the same private folder as the gate and uses the
same PHP; nothing in the public docroot changes except `.htaccess` (one rule and the cookie condition).

**First time, or after updating the gate from before share links:** the gate has a new library
(`gate/lib/shares.php`) that `gate.php` loads, and the routing has a new rule. So, once:

```
pnpm gate:config                                   # rewrites gate.php: its list of libraries now has `shares`
rsync -av gate/lib/ HOST:chronicle-private/gate/lib/
# upload .chronicle-private/gate.php as public_html/gate.php and gate/htaccess as public_html/.htaccess
```

Upload the code, `gate.php` and `.htaccess` together and check the gate (the curl commands below) before the
first link; a `gate.php` that names a library the folder lacks answers `Server error` (the gate fails
closed, nothing private is shown). `config.php` needs nothing new: the gate looks for `shares.json` and
`shares/` next to it.

### Make a share

```
pnpm pipeline                                      # if the content changed
pnpm share add album <album id> --days 14 --note "for Anna"      # or: story <id>, photo <id>
```

It builds the share into `dist-shares/<id>/` and prints the link, how many of the shared photos are
private and why (counts only), and warns if the target is already public. Then, **in this order**:

1. **The private media must be on the server** (`chronicle-private/media-private/`, as in
   [each release](#each-release)): the share's `media.json` only lists those files, the gate serves them
   from there.
2. **The share's build:** `dist-shares/<id>/` (it holds `site/` and `media.json`) to
   `chronicle-private/shares/<id>/`, **as a whole folder, never laid over an older one** (below).
3. **The record:** `.chronicle-private/shares.json` to `chronicle-private/shares.json`. The link works from
   this moment. (Permissions 600 on the file, 700 on `chronicle-private/` and `shares/`.)

Never put `dist-shares/` or `shares.json` into the docroot: `pnpm check:leaks` fails on them (and on any share id)
in `dist/`, and the `.htaccess` refuses the private folders' names.

### A share is deployed as a whole folder

A rebuilt share can have fewer pages than the one before it (a photo left the album, a photo became
unlisted). Uploading over the old folder leaves those pages on the host, and the gate would still serve
them. So a share's folder is always **replaced**, never overlaid: upload into `shares/<id>.new/`, then
rename `<id>` to `<id>.old` and `<id>.new` to `<id>`, then delete `<id>.old` (two instant renames: the share is not
valid for a moment between them, and a slow removal of the old copy never runs on the live folder, which is what
would otherwise make the gate clear a guest's cookie); the record is not touched. `pnpm share
extend` and `pnpm build:shares` build into a staging folder and swap it in locally, so `dist-shares/<id>/` is
always a clean copy to upload. A **release that changes who may see what** (a visibility, `people.yaml`, a
keyword) rebuilds and replaces every active share before, or with, the public upload; until a share is
replaced it can be switched off by uploading `shares.json` without its record. `pnpm run deploy` does the
swap for every active share ([below](#deploying-with-pnpm-deploy)).

### After the pipeline changes the index

A share is built from the index of the day it was made. After `pnpm pipeline` (new photos, a changed
visibility) rebuild every active share and upload the folders again:

```
pnpm build:shares                                  # every active share; expired ones are skipped
```

and replace each share's folder on the host as a whole (above); `pnpm build:shares` says so when it ends.

### Extend, revoke, clean up

| Task | How |
|---|---|
| See the shares | `pnpm share list`: id, kind, target, note, expiry, active or expired |
| Extend | `pnpm share extend <id> --days N`: counted from now, at most 90 days from now. It builds the share again (the notice names the date): upload `shares.json` and that share's folder |
| **Revoke** | `pnpm share revoke <id>` removes the record and the local build. **Upload `shares.json`**: that is the step that ends the link (the cookie of a guest stops working at their next request). Then delete `chronicle-private/shares/<id>/` on the host (harmless without its record, but it holds private pages) |
| Clean up | `pnpm share prune` removes expired records and their builds. Upload `shares.json`; on the host delete the folders of `chronicle-private/shares/` that `dist-shares/` no longer has |

`--dev` works on every command: the dev store `.chronicle-private-dev/shares.json` is what `pnpm gate:dev`
serves (its builds are in `dist-shares/` too; `pnpm share --dev` and `pnpm build:shares --dev` never touch
the live store). **A share expires by itself** (the gate refuses it at the second `expires`), so a forgotten
upload of `shares.json` after a revoke is the only way a link outlives its owner's decision.

### Checks

```
curl -si https://photos.paulbu.com/s/AAAAAAAAAAAAAAAAAAAAAA | head -12   # 404 and the small page "This link is not valid or has expired", no-index
curl -si https://photos.paulbu.com/s/<a real id> | head -12              # 303 to the item, Set-Cookie: __Host-pc_share=..., HttpOnly, Secure, SameSite=Lax, Expires
curl -sI -H 'Cookie: __Host-pc_share=<a real id>' https://photos.paulbu.com/data/search.json   # 200, more records than the public one
curl -sI -H 'Cookie: __Host-pc_share=<a real id>' https://photos.paulbu.com/media/private/<year>/<a private file of ANOTHER album>   # 404
```

In a browser: open the link, look at the cookie (`__Host-pc_share`, expires with the share), the shared item
and its private photos, the line "Shared with you until …"; then revoke a test share, upload `shares.json`
and reload: the public site, and the link says it is not valid. What only the live host can show: that the
cookie reaches PHP and the `^s/` rule is honoured by LiteSpeed (they have not been run there).

## Deploying with pnpm deploy

One command builds the site and publishes it to the shared host over FTPS with
[lftp](https://lftp.yar.ru/) (`brew install lftp`), in the order of [the upload order](#the-upload-order)
and with the rules of [deleting](#deleting-privacy-first-the-rest-late). The host has no SSH, so this
replaces the manual uploads above. **Nothing here has been run against the live host**; use `--dry-run`
first and check the result with the curl lists of [the login gate](#checks-after-the-first-upload-and-after-any-change-of-the-gate).

```
pnpm run deploy [--skip-build] [--dry-run [--connect]] [--verbose] [--keep-later] [--force-login] [--check]
```

`pnpm deploy` on its own is a **built-in command of pnpm** (it deploys a workspace package), so the script needs
`pnpm run deploy`; `pnpm ship` is the same script under a name the package manager does not use.

### Set up once

1. In `.env.production` (see [.env.production.example](../.env.production.example) and [the two env files](#the-two-env-files)): `CHRONICLE_FTP_HOST` (today an IP address),
   `CHRONICLE_FTP_USER`, and, if they differ from the defaults, `CHRONICLE_FTP_DOCROOT` (`public_html`) and
   `CHRONICLE_FTP_PRIVATE` (`chronicle-private`). Both are folders of the FTP root, which is the website's
   folder: the docroot is the web-served one, the private folder lies next to it, outside it. The deploy
   refuses a private folder that is inside the docroot. The gate settings of
   [the login gate](#one-time-setup) (`CHRONICLE_SESSION_SECRET`,
   `CHRONICLE_GATE_PRIVATE_DIR`) are needed too, with `CHRONICLE_SITE_URL` and, while the site is being tested,
   `CHRONICLE_NOINDEX=1`: `pnpm run deploy` loads `.env.production` on top of `.env`, so the builds it starts get them.
2. **Put the password in the macOS Keychain**, once, yourself (it asks for the password and does not echo it;
   the password is never in a file, an argument or the output of the deploy):

   ```
   security add-generic-password -s photo-chronicle-ftp -a "$CHRONICLE_FTP_USER" -w
   ```

   (Replace `$CHRONICLE_FTP_USER` with the user if the variable is not in your shell. Without the item the
   deploy stops before it builds anything and prints this command with your user. Change the password later
   with the same command and `-U`.) The deploy reads it with `security find-generic-password ... -w` and hands it
   to lftp through lftp's environment (`LFTP_PASSWORD`, `open --env-password`); the lftp script goes in on
   standard input, so the password and the share ids are on no command line.
3. `pnpm users add <login>` for the first user, as in [the login gate](#one-time-setup). `pnpm gate:config` is
   run by the deploy.

### The connection and the certificate

Port 21 with **explicit TLS**, never plain FTP: `ftp:ssl-force true` (a server that does not offer TLS is an
error, not a fallback), `ftp:ssl-protect-data true` (the file transfers are encrypted too) and
`ftp:ssl-auth TLS`. The certificate **chain is verified** (`ssl:verify-certificate yes`) but the **host name is
not** (`ssl:check-hostname no`): the host is addressed by its IP address, and its certificate is issued for
`*.hstgr.io`, which can never match an IP address. Verifying the chain still rejects an unknown or forged
certificate; what it no longer proves is that the IP is the one in the certificate, which is the case for any
address-based connection. If the host name ever becomes a `*.hstgr.io` name, remove that line. lftp runs with
`--norc` and with its own logs off (`xfer:log`, history), so nothing about the transfers is written to your home
folder. If lftp cannot verify the chain on your Mac, point `ssl:ca-file` at a CA bundle in `lftpSettings`
(`scripts/deploy-lib/lftp.ts`).

### One session, one login

The host's firewall counts logins and connections, so the deploy is gentle on both. The whole upload runs in
**one lftp process with one login** (`startLftp` in `scripts/deploy-lib/lftp.ts`; the step list stays the pure
function of `steps.ts`). Each step is sent as a group, `(a && b && c) && echo OK || echo FAIL`, and the runner reads
the verdict from lftp's output (a marker line with a random token), so the progress is printed per step as it
goes:

- a step that is **tolerant** (`tolerateFailure`, such as the `chmod` of a folder the gate has not made yet) only
  prints a warning, as long as the session is alive;
- any other failed step stops the deploy and prints `step N failed`; the first failing command ends its step;
- the one **login check** is the first thing the session does, before any step: `cd /` (the host logs in inside
  the docroot, and every path is relative to the FTP root) and `cls -1 /`. Not reaching the root is always fatal.
  If the check fails the deploy stops: nothing was uploaded, and nothing is retried;
- `--dry-run --connect` is one session too; the share cleanup lists `chronicle-private/shares` inside the same session.

The session is opened after the build and the plan, right before the first step, so it never sits idle during a
build. A wrong password is therefore found after the build, which is the price of one login.

**Connections and retries.** `mirror --parallel` and lftp's `net:connection-limit` both take
`CHRONICLE_FTP_PARALLEL` (1 to 4, default 3; anything else is an error). The timeouts are modest
(`net:timeout 20`, `net:reconnect-interval-base 10`). lftp **does not retry** (settings in `lftpSettings`; see
`man lftp`): `net:max-retries 1` ("1 means no retries"; 0 would be unlimited; it counts logins and transfers
together, so they cannot be told apart and neither is retried), `net:persist-retries 0`, and `ftp:retry-530` and
`ftp:retry-530-anonymous` set to a pattern that matches nothing (lftp's default retries a `530` whose text says
"too many" or "try later"). A failed deploy is safe to run again; a hammering one gets the IP blocked.

**A refused login stops everything.** The deploy prints that the password in the Keychain item
`photo-chronicle-ftp` is wrong, the exact command to fix it (`security add-generic-password -U -s photo-chronicle-ftp -a '<user>' -w`)
and a warning that repeated failed logins can get your IP blocked by the host's firewall. It records the time in
`last-auth-failure.json` of the deploy state (`.chronicle-deploy/<target>/`). **A deploy that starts within 15 minutes
of that refuses to** (before it builds), unless you pass `--force-login`, which you do after you fixed the password.
A successful login removes the record. A failure that is not a refused password (no network, a timeout) is not recorded.

### What a deploy does

0. **Only committed code.** The deploy refuses a dirty git tree: any change to a tracked file, or an untracked
   file under `src/`, `pipeline/`, `gate/`, `scripts/`, `integrations/` or `public/` (untracked
   files elsewhere are fine; `--dry-run` only warns). It prints the short commit hash it deploys and records it in
   `last-deploy.json` of the deploy state, so a deployed site can always be tied to its code.
1. **Build** (not with `--skip-build`): `pnpm pipeline`, `pnpm build`, `pnpm check:leaks` (a failure aborts, nothing is
   uploaded), `pnpm build:full`, `pnpm build:shares`, `pnpm gate:config`. Any failure aborts. It prints one
   line with the site URL and whether `noindex` is on, before anything is uploaded. **With or without
   `--skip-build`, before anything is uploaded** it refuses a `dist/` that is not the build the settings ask
   for: `dist/robots.txt`, the noindex meta and the canonical host of `dist/index.html` must match
   `CHRONICLE_NOINDEX` and `CHRONICLE_SITE_URL`. `CHRONICLE_SITE_URL` is also the gate's origin (`pnpm gate:config`)
   and the base of the share links, so there is no second setting to disagree; the retired `CHRONICLE_SITE_ORIGIN`
   stops every tool with an error while it is set. `pnpm build` and `astro dev` read these two
   settings from the process environment only: the deploy starts with `.env.production` loaded, a plain `pnpm build` does not
   (it is a local build).
   Every live share build must come from the current index (`media.json` records its hash) and, like `dist/`, is
   scanned for leaks (`pnpm check:leaks` does the same): otherwise nothing is uploaded.
2. **Plan**, with [the publish plan](#the-publish-plan): the tree is compared with the manifest of the last
   deploy **to this target** (host and docroot) for the "delete now" (privacy) and "delete later" lists. It
   prints counts only (`--verbose` lists). The state of each target is in `.chronicle-deploy/<host>__<docroot>/`
   (outside `.chronicle/`, so cleaning the pipeline output forgets nothing; git-ignored): a deletion done on the
   demo is still due on the real site. The first run after targets were introduced moved the old
   `.chronicle/published-manifest.json` and its companions to the target in use; a second target starts
   with no manifest. A manifest that cannot be read (not just a missing one) aborts the deploy; five backups
   are kept.
   With **no recorded manifest** the remote is treated as unknown: no privacy deletion can be computed, and
   stale files in public media are never deleted (media and `_astro/` are add-only in every case). The pages
   and data folders are still mirrored with deletion, but only inside the folders this build has.
3. **Upload**, every step in **one lftp session** (see [one session, one login](#one-session-one-login)), with `mirror -R --parallel=3 --no-perms` (new or changed files only; `CHRONICLE_FTP_PARALLEL`):
   1. Privacy deletions: first the **moves** of files that went from public to private (`mv` from
      `media/<year>/<file>` to `media-private/<year>/<file>`; the target year folder is created), then
      "delete now" from the docroot, which also lists those public paths, so a move that failed (the
      file was not on the server) still leaves no public copy and the file comes with the normal upload.
      Then the folders of **revoked and expired shares**
      (those of `chronicle-private/shares/` that `shares.json` does not list as live; without a local
      `shares.json` nothing is removed, and a listing that fails for any reason but a missing folder aborts the deploy).
   2. Files that went from private to public are **moved** into `media/` (no retention for the private copy; a
      failed move falls back to the upload and the private copy is removed anyway). The public media and
      assets (item 3) go up next, and then the private side: `media-private/` (add only), the full site to
      `chronicle-private/site/` (mirror with deletion), each live share to `chronicle-private/shares/<id>.new`,
      then two renames, `<id>` to `<id>.old` and `<id>.new` to `<id>`, and only then the removal of `<id>.old`
      ([a share is deployed as a whole folder](#a-share-is-deployed-as-a-whole-folder): every deploy replaces every
      live share, and the share is missing only between the two renames, a moment), `gate/lib/`, then
      `config.php`, `users.json` and `shares.json` from `.chronicle-private/` (each only if it exists).
   3. The public side: `media/` and `_astro/` (add only; each with the small cache `.htaccess` of
      [cache headers](#cache-headers), kept as `gate/htaccess-immutable`), then the folders of `dist/` in the order
      detail pages, data, index pages (each mirrored with deletion, so a removed page goes), then the files of
      its top level (the sitemap last), and last `gate.php` and `.htaccess`. Only the folders the build
      has are mirrored: whatever else is in the docroot (the host's own files, `.well-known/`) is left alone. A
      top-level folder of the last deploy that this build no longer has (an unlisted section, say) is removed.
      A page is re-sent whenever its modification time is newer, which after a rebuild is all of them: **a known
      limitation**, the pages that did not change are uploaded again every time (uploading only the changed
      files would need the modification times kept across builds; it is not done).
   4. Permissions are set where the files go up: 700 on `chronicle-private` when it is made and on `media-private`
      before its files, 600 on each private file right after it is put, 644 on `gate.php` right after it is put;
      afterwards 700 on `chronicle-private/state` if the gate has made it.

   The order of the steps, in short: privacy deletions, the private folder (700), **public media and assets (add
   only) before the full site and the shares that name them**, the private side, the pages, the gate last.
4. **Record** (only after every step went through): the tree becomes the published manifest, as with
   `pnpm publish:plan --record`, the private media is recorded in `published-private.json` next to it (what
   `media-private/` held; the first deploy after this was added has no such record, so files that left it
   before then are not pruned and moves from private to public are not detected), and the "delete later" paths
   are remembered in `deploy-later.json` there.

A step that fails stops the run with its number; nothing is recorded, and running the deploy again is safe (the
steps are idempotent). `--verbose` shows what lftp reports. After a successful deploy, `--check` runs
[the live check](#the-live-check).

**Never uploaded**, enforced by a check on every step (`checkSteps` in `scripts/deploy-lib/steps.ts`, with tests):
the content root, `.chronicle/` except `media/` (and `media-private/` into the private folder), `dist-full/`
anywhere but `chronicle-private/site/`, `media-private/` anywhere but `chronicle-private/media-private/`, a share's
build anywhere but its own folder, and any deletion inside `media/`, `_astro/` or the root of the docroot, any `mv` of media except one media file with an
identical `<year>/<file>` path between `media/` and `media-private/`, and any removal in the private folder except single
media files of `media-private/` (and a share's whole folder).
`dist/` holding a private name at its top level (`dist-full`, `shares`, `users.json`, a `.php` file ...) aborts the deploy.

### Dry run

`--dry-run` lists the steps and what each would do and **does not connect** (it needs no Keychain item and
changes nothing, including the record). `--dry-run --connect` connects read-only and lets lftp print what each
mirror would transfer or delete; other operations (removals, renames, permissions) are only described.

### Media types and partial uploads

Every file of a record comes from `artifactsOf` (`src/lib/media-spec.ts`): the poster variants (AVIF and
JPEG), the photo's download (`.full.<hash8>.jpg`) and, for a video, its rendition (`.video.<hash8>.mp4`) and sprite (`.sprite.<hash8>.jpg`). The plan, the
completeness check, the moves, the delete-later list, the share allowlist and the leak check use that list
or its name pattern (`MEDIA_FILE_TAIL`; the gate's PHP pattern for a share's `media.json` mirrors it), so a video's files and a download are treated exactly like image variants: the names are
immutable, a re-encode puts the old files in **delete later**, and a file that is no longer public is **delete
now** (a public video that becomes private is moved on the server like a photo).

A partial upload never appears under its real name, but not because of lftp: the host's FTP server
(Pure-FTPd) writes every upload to `.in.<name>.` and renames it when the transfer is complete. lftp's own
`xfer:use-temp-file` is **off**: its temporary name collided with the server's ("Temporary hidden file
... already exists", seen on the first video deploy on 2026-11-18). The docroot's dotfile rule
(`gate/htaccess`) answers 403 for such a name, so a leftover is never served. This cannot be tested
locally (lftp's `file:` protocol has no such server); `lftp.test.ts` tests the sweep below.

The media mirrors keep `--ignore-time` (the names are immutable). A leftover for a name that is never uploaded again would stay for
good, so the media step of every deploy **sweeps** first: `glob -f rm -f` of `media/*/.in.*` and
`media/u/*/*/.in.*` (and the same under `media-private/`), that is, only names that start with `.in.` inside the year
folders. Nothing else matches (a real file, a name that merely contains `in.`, anything outside those folders); a
sweep with nothing to remove is not an error. `checkSteps` allows this operation only for `media/` and
`media-private/`.

### Download budget

Every photo has a full-size download (`<id>.full.<hash8>.jpg`, JPEG q80, the source's own size), a seventh media
file. Measured on the owner's set: about **1.3 MB per photo**, about **170 MB for 133 photos**, on top of the
poster variants (the media roughly double). One more inode per photo. A change of the download settings
(quality) renames every download once: the old ones wait seven days in **delete later**, so the server briefly
holds both sets. A private photo's download is in `media-private/` and is never uploaded; a share's guests get it
from the gate like the other private files, because `media.json` lists it. The public ones carry only the capture time, `Artist` and `Copyright`,
which `pnpm check:leaks` enforces. "Download all" adds no file: it fetches the downloads above, and the small lists
(`data/downloads/…`, about 60 bytes an item) travel like the other data files: the public build's name only public files,
a signed-in visitor's the full build's, a share's the shared item's (see [architecture.md](architecture.md#56-wire-formats)).
The archive is built in the visitor's browser, so a big album costs the host the bandwidth of its files and nothing more.

### Video budget

- About **61 MB a minute** of 1080p at the cap, often less; 10 GB is about 2.5 to 3 hours of video.
- Traffic of 100 GB a month is about 1,600 one-minute views.
- Inodes: one rendition, one sprite and 6 to 7 poster variants per video, the same order as a photo.

### Delete later

Superseded files stay on the server for **seven days**, because old pages and open tabs name them: `_astro/*`
that no page uses, older encodings of a published photo or video (renditions and sprites included), and files of `media-private/` that are no longer in the
local `.chronicle/media-private/` and were not moved. Each deploy remembers them in
`deploy-later.json` of the target's state folder with the day it first saw them. **Every deploy removes** those that are at least
seven days old and still unused, public and private alike, without a flag; a file that is back in the tree (or
still local) is dropped from the list instead. `--keep-later` skips the removal for one run. (`--delete-later`
is still accepted and does nothing: it was the opt-in for what now always happens.) The only removals from
`media-private/` are single media files (`<year>/<name>.w<edge>.<hash8>.avif|jpg`, `.full.<hash8>.jpg`, `.video.<hash8>.mp4` or `.sprite.<hash8>.jpg`), never folders or anything else
in the private folder; nothing in `media/` is ever deleted by a mirror.

**The queue is checked against the current index on every deploy.** A public file that waits here belongs to a
record (the id is in the file name). If that record is no longer published in that place (it became private,
moved to an unlisted section, or was removed for privacy), waiting out the seven days would leave a public copy of
a hidden photo or video, so the file is taken off the list and deleted **now**, in the privacy-deletions step (the
first step of the deploy), together with the plan's own "delete now" paths. Files of records that are still public,
`_astro/*` and private media (never public) keep waiting. The deploy then prints the paths and a reminder: the
host's CDN may hold a cached copy that outlives the deletion, so **purge the CDN cache for those paths** (hPanel,
CDN, purge cache) after the deploy.

The summary line of a deploy counts: moved (to private, to public), deleted now (privacy; the queue's reclassified
files are included), deleted later (past the retention period) and waiting.

### The live check

`pnpm check:live` (also `pnpm run deploy --check`, after a successful deploy; it is not run by default) makes **at
most seven requests, one after the other with a second between them**, to `CHRONICLE_SITE_URL` from `.env.production`,
with the user agent `photo-chronicle-check`, no redirects followed and no retries:

| Request | Expected |
|---|---|
| `/` | 200, the `noindex` meta exactly when `CHRONICLE_NOINDEX=1`, canonical = the site URL, `X-Frame-Options`, HSTS |
| `/robots.txt` | 200, the file the environment asks for |
| `/login/` | 200 |
| the first public video's rendition (`/media/<year>/<id>.video.<hash8>.mp4`) with `Range: bytes=0-1` | 206, `Content-Range` `bytes 0-1/<size>`, `Content-Type` `video/mp4`, a 2-byte body (skipped when the index has no public video; only the label and status are printed) |
| one private photo's page and one private media file, picked from `.chronicle/index.json` | 404 without a cookie (only the status is printed, never the path or the id; skipped when the index has no private photo). The media file is the first private video's rendition, asked with `Range: bytes=0-1`, when there is one; otherwise the photo's JPEG: still one request |
| `/gate.php` | 404 |

It prints a short PASS/FAIL table and exits 1 on a failure. It never asks for `.htaccess`, `chronicle-private`,
cross-origin POSTs or anything else that looks like an attack: bursts of such probes by hand were one of the likely
causes of a firewall block (see [if the host blocks your IP](#if-the-host-blocks-your-ip)); for anything more, use
the curl lists of [the login gate](#checks-after-the-first-upload-and-after-any-change-of-the-gate), a few at a time.

### If the host blocks your IP

**Symptoms.** The site and FTP time out (no answer, not an error page) from one network, while it works from a
VPN or mobile data, and an external checker such as [check-host.net](https://check-host.net/) sees the site up.
Every site on the account is affected together. The likely causes are several failed FTP logins (a wrong password
in the Keychain), many FTP connections (a login for each step, `mirror --parallel=8`) and bursts of HTTP requests
to protected paths.

**What to do.** Stop all attempts (each one can extend the block) and wait, or ask Hostinger support to unblock the
IP. The Allow list of the hosting panel's IP Manager works at `.htaccess` level and **does not lift a firewall
block**, and the deploy overwrites `.htaccess` anyway. Do not keep retrying the deploy or the checks to see
whether it works; test from a VPN or mobile data instead.

**How the deploy avoids it.** One FTP login per deploy, checked first and never retried; at most
`CHRONICLE_FTP_PARALLEL` (3) connections; a refused password stops at once and the next deploy waits 15 minutes
unless you pass `--force-login` ([one session, one login](#one-session-one-login)); and the live check is a
fixed handful of ordinary requests, a second apart.

### After the first deploy

Run the checks of [the login gate](#checks-after-the-first-upload-and-after-any-change-of-the-gate) and
[the share checks](#checks), and look at `curl -I` of one file per class ([cache headers](#cache-headers)).
Not verified against the live host, in the order they might surprise: that lftp can verify the chain, that
`mkdir -p` and `rm -f` on an existing or missing folder are quiet on this FTP server, that it sets the
modification times of uploaded files (if not, files are re-sent more often than needed), and the permissions
(look at them in the File Manager).

## The two env files

- **`.env` is for local development only** ([.env.example](../.env.example)): `CHRONICLE_CONTENT_DIR`,
  `CHRONICLE_OUT_DIR`, `PUBLIC_MEDIA_BASE` and `CHRONICLE_SECRET` (the unlisted links' key, which the local pipeline
  needs so that the paths it makes are the live ones). Nothing about the live site is in it. `pnpm dev`, `pnpm build`,
  `pnpm pipeline`, `pnpm gate:dev` and the tests read this file only, and `src/lib/build/chronicle-paths.ts`
  never takes a key of the live site from it, even if one is put there.
- **`.env.production` holds everything about the live site** ([.env.production.example](../.env.production.example);
  git-ignored): `CHRONICLE_SITE_URL=https://photos.paulbu.com`, `CHRONICLE_NOINDEX=1` (while the site is being
  tested), `CHRONICLE_SESSION_SECRET`, `CHRONICLE_GATE_PRIVATE_DIR`, optionally `CHRONICLE_GATE_CLIENT_IP_HEADER` and
  `CHRONICLE_GATE_TRUSTED_PROXIES`, and `CHRONICLE_FTP_HOST`, `CHRONICLE_FTP_USER`, `CHRONICLE_FTP_DOCROOT`,
  `CHRONICLE_FTP_PRIVATE`.
- `pnpm run deploy` and `pnpm gate:config` load `.env` and then `.env.production` on top, and **refuse to run without
  `.env.production`** (or without `CHRONICLE_SITE_URL` in it). The builds the deploy starts inherit that
  environment, so they have the production URL and noindex. `pnpm share` (the link it prints), `pnpm build:shares`,
  `pnpm check:leaks` (it also looks for the session secret) and `pnpm publish:plan` load it when it exists; `pnpm share`
  prints a localhost link without it (and with `--dev`).
- The site URL and noindex are read by `astro build` from the process environment only: a plain `pnpm build` is a
  local build (default URL, no noindex) and `pnpm run deploy --skip-build` checks that `dist/` matches the production
  settings. `CHRONICLE_NOINDEX=1` puts `<meta name="robots" content="noindex, nofollow">` on every page, writes no
  sitemap, and makes `robots.txt` `User-agent: *` / `Disallow: /`; only `1` is accepted. `CHRONICLE_SITE_URL` goes
  into the canonical and `og:` URLs, the gate's Origin check and the share links (https, no path; default
  `https://photos.paulbu.com`).
- **One-time migration** from a single `.env`: move `CHRONICLE_SITE_URL`, `CHRONICLE_NOINDEX`,
  `CHRONICLE_SESSION_SECRET`, `CHRONICLE_GATE_*` and `CHRONICLE_FTP_*` from `.env` into a new `.env.production`
  (copy the example), delete `CHRONICLE_SITE_ORIGIN` (it is retired: a tool stops while it is set, in either file),
  and keep the content, output and media settings and `CHRONICLE_SECRET` in `.env`.

## Switching to real content

The site at photos.paulbu.com is the live site; while it carries test content it is noindex. To put the real
content on it:

1. Replace the content in the content root, then check `people.yaml` and the visibility of everything (a photo
   with a person who is not on the allowlist is private, `pnpm pipeline` lists the names it does not know).
2. `pnpm pipeline`, `pnpm build` and `pnpm check:leaks`, then look at the result with `pnpm gate:dev` (the whole site
   behind the gate, on this machine).
3. Commit, then `pnpm run deploy` (still noindex) and review the site on the domain. The test photos disappear from
   the server through the normal deletion rules ([deleting](#deleting-privacy-first-the-rest-late)), which compare with
   what the last deploy recorded: **never delete `.chronicle-deploy/`**, or the deploy forgets what is on the server.
4. Clear the Hostinger CDN cache in hPanel, so that nothing of the old content is served from it.
5. Remove `CHRONICLE_NOINDEX` from `.env.production` and deploy again: the sitemap and the open robots.txt come
   back and search engines may index the site.

## Inode budget

The host allows about 200,000 inodes (files and directories) and 50 GB; the inodes bind first.

| Per photo | Inodes |
|---|---|
| Media: five AVIF sizes, one JPEG and the download (fewer AVIF sizes for a small source) | 7 |
| The photo page: the directory `photo/<id>/` and its `index.html` | 2 |
| **Total** | **about 9** |

On top of that, the private side of the same host counts: the full site `chronicle-private/site/` (about 2
per photo, private ones included), the private photos' media (7 per private photo, in the total above if you
count them as photos), and **every active share**, which is a whole copy of the public site plus the shared
item (about 2 inodes per public photo, 20,000 at 10,000 photos), and one more copy while its `<id>.new` is
being uploaded. At 10,000 photos: about 100,000 with the full site, and 20,000 for each share, so about 4
shares exhaust the limit, and, during a re-encode window (140,000 plus the full site), about 2. Keep shares
few and short, and `pnpm share prune` often.

At 10,000 photos: about 80,000, 40% of the limit, plus a few hundred for albums, stories, data,
assets and year folders (the current build has 189 files and 134 directories in `dist/` for 116
photos, which is mostly photo pages). The retention rule can double the media part for a while: after a
re-encode of everything the server holds 60,000 old and 60,000 new media files plus 20,000 for the
pages, 140,000, still inside the limit with room for the host's own files and a second re-encode
only after the first retention window is over. A size change is a decision to take with this
number in front of you.

## Recovery assumptions of the pipeline

What `pnpm pipeline` assumes, and what that means when something is wrong
([architecture.md](architecture.md#cache-and-incrementality) has the mechanism):

- **The fast path trusts size and modification time.** A source whose size and mtime equal the
  cached ones is not read; its cached hash stands. A file changed in place without changing either
  (restored from a backup that keeps mtimes, say) is not noticed. `pnpm pipeline --force` ignores the
  cache and the fast path and re-encodes everything.
- **Presence of media is checked, integrity is not.** A variant file that exists counts as good. A
  truncated or corrupt one (a full disk, an interrupted copy) stays until it is deleted by hand, which
  makes the next run re-encode that photo, or until `--force`.
- **Deleting `cache.json` re-encodes every photo** (a photo without a cache entry is new). Deleting a
  media file re-encodes that one photo.
- **One writer.** The output folder has no lock: two pipeline runs at once, or a run while the output
  is being copied, can interleave writes of `cache.json` and `index.json`. Run one at a time, and
  upload after it finished.
- **Completed exports.** The pipeline reads the content root as it finds it. A Lightroom export
  that is still writing leaves a half-written JPEG: if it cannot be decoded the photo fails the run
  (the run exits with an error and the previous `index.json` stays); if it happens to decode, it is
  encoded as it is and re-encoded on the next run once its size and mtime change. Publish after the
  export is complete and a run reports no failures.
- **A failed run changes nothing that is published.** `index.json` is not rewritten and nothing is
  pruned, so the last good state stays.

## Before publishing: the checklist

- [ ] `pnpm pipeline`: no failures, and every warning read (unsupported files, unknown photo names
      in a story, invalid coordinates). A second run reports `0 processed`.
- [ ] `pnpm lint && pnpm check && pnpm test` pass, and `pnpm build` succeeds.
- [ ] **`pnpm check:leaks` passes** on that build, and `people.yaml` lists the people you allow. The
      pipeline's "people not in people.yaml" list is reviewed. A face without a name does not make a
      photo private, so photos with unnamed faces need your own look.
- [ ] `.chronicle/media-private/` is **not** among what goes into the docroot (it goes to
      `~/chronicle-private/media-private/`, [the login gate](#the-login-gate), or nowhere).
- [ ] `pnpm preview:local`: open the timeline, a photo, an album, a story, the map and a search with
      the media linked in.
- [ ] **Location privacy decided.** Coordinates are published: the photo page shows them to four
      decimals (about 11 m) and links to OpenStreetMap with the full six-decimals values in the link,
      `data/map.json` carries six decimals (about 11 cm) for every photo that has GPS, and
      story captions link to the map. There is no hide-location feature: a photo taken at home shows
      the home. Decide per export: remove the location in Lightroom (export with location
      removed, or clear GPS on the photos in question) before it reaches the content root. The site
      cannot do it afterwards, and published coordinates are already in the data files of everyone who
      loaded the map.
- [ ] Alt texts and titles of the new photos are what you want public (the descriptions, titles and
      tags are searchable and published in `data/search.json`).
- [ ] The media set is complete: the number of files in `.chronicle/media/` matches the index
      (`jq '[.photos[] | select(.visibility != "private") | (.variants.avif | length) + 1] | add' index.json`).
- [ ] `pnpm publish:plan` is run; `delete-now.txt` is done first; the previous `dist/`, `index.json` and manifest are archived; `--record` after the upload.
- [ ] Upload in the order above; open one new and one old page and one image from each state;
      check the headers with `curl -I`.
