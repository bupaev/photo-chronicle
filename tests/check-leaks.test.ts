import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { encodeDownload } from "../pipeline/photo-encode.ts";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACCESS_POLICY_VERSION,
  INDEX_FORMAT_VERSION,
  type ChronicleIndex,
  type PhotoRecord,
} from "../src/lib/schema";

/**
 * `pnpm check:leaks` must catch each kind of leak. Each case plants one into a temporary dist (or
 * media folder) next to a clean build of a small fictitious index, and runs the real script.
 * Names are fictitious; the NFD and Cyrillic cases prove the matching is not byte-for-byte.
 */

const SCRIPT = join(import.meta.dirname, "../scripts/check-leaks.ts");
const SLUG_A = "AAAAAAAAAAAAAAAAAAAAAA";
const SLUG_B = "BBBBBBBBBBBBBBBBBBBBBB";
const CYRILLIC = "Цветана Пример";
/** Fictitious share ids (canonical spelling): one in the live store, one in the dev store. */
const SHARE_LIVE = "k9NkWBaxXkC-T2hFfg81ag";
const SHARE_DEV = "GhKUtXjv5aChySZ3XKHu1w";

function photo(
  id: string,
  hash: string,
  visibility: "public" | "unlisted" | "private",
  slug?: string,
  extra: Partial<PhotoRecord> = {},
): PhotoRecord {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${slug}/` : "";
  const variant = { width: 1, height: 1, bytes: 1 };
  return {
    kind: "photo",
    id,
    file: `${id}.jpg`,
    albumId: null,
    width: 1,
    height: 1,
    aspectRatio: 1,
    takenAt: "2026-01-01T10:00:00",
    utcOffset: null,
    tags: [],
    people: [],
    visibility,
    visibilityReasons: [],
    thumbhash: "AAAA",
    sourceHash: "0".repeat(64),
    variants: {
      avif: [{ ...variant, path: `${prefix}2026/${id}.w1.${hash}.avif` }],
      jpeg: { ...variant, path: `${prefix}2026/${id}.w1.${hash}.jpg` },
    },
    download: { ...variant, path: `${prefix}2026/${id}.full.${hash}.jpg` },
    ...extra,
  };
}

const index: ChronicleIndex = {
  version: INDEX_FORMAT_VERSION,
  accessPolicy: ACCESS_POLICY_VERSION,
  photos: [
    photo("pub-one", "11111111", "public"),
    photo("secret-photo", "22222222", "private", undefined, {
      people: ["ada-testova"],
      visibilityReasons: ["person:ada-testova"],
    }),
    photo("shared-one", "33333333", "unlisted", SLUG_A, { albumId: "shared-2026-01-01" }),
    photo("other-one", "44444444", "unlisted", SLUG_B, { storyId: "other-2026-01-01" }),
  ],
  albums: [
    {
      id: "shared-2026-01-01",
      dirName: "x",
      title: "Shared",
      date: "2026-01-01",
      photoIds: ["shared-one"],
      coverId: "shared-one",
      visibility: "unlisted",
      unlistedSlug: SLUG_A,
      type: "event",
    },
  ],
  stories: [
    {
      id: "other-2026-01-01",
      dirName: "y",
      title: "Other",
      date: "2026-01-01",
      photoIds: ["other-one"],
      coverId: "other-one",
      visibility: "unlisted",
      unlistedSlug: SLUG_B,
      blocks: [],
    },
  ],
  people: [
    { id: "ada-testova", name: "Ada Testova", public: true },
    { id: "tsvetana-primer", name: CYRILLIC, public: false },
  ],
};

let root: string;

function write(base: "dist" | "out", file: string, text: string | Buffer): void {
  const path = join(root, base, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function run(extraEnv: Record<string, string> = {}, args: string[] = []): { code: number; output: string } {
  try {
    const output = execFileSync(process.execPath, [SCRIPT, ...args], {
      env: {
        ...extraEnv,
        PATH: process.env["PATH"] ?? "",
        CHRONICLE_OUT_DIR: join(root, "out"),
        CHRONICLE_DIST_DIR: join(root, "dist"),
      },
      // The stores of the share links are looked for relative to the folder it runs in: the test's own.
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, output };
  } catch (error) {
    const failure = error as { status: number; stderr: string };
    return { code: failure.status, output: failure.stderr };
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "chronicle-leaks-"));
  write("out", "index.json", JSON.stringify(index));
  write("out", "media/2026/pub-one.w1.11111111.avif", "x");
  write("out", `media/u/${SLUG_A}/2026/shared-one.w1.33333333.avif`, "x");
  write("dist", "index.html", '<a href="/photo/pub-one/"><img src="/media/2026/pub-one.w1.11111111.avif"></a>');
  write("dist", "data/search.json", '[["pub-one",1,1,"11111111","aaaaaa","2026-01-01T10:00","",["street"]]]');
  write("dist", "robots.txt", "User-agent: *\nDisallow: /u/\n");
  write(
    "dist",
    `u/${SLUG_A}/index.html`,
    `<a href="/u/${SLUG_A}/photo/shared-one/"><img src="/media/u/${SLUG_A}/2026/shared-one.w1.33333333.avif"></a>`,
  );
  write("dist", `u/${SLUG_B}/index.html`, `<a href="/u/${SLUG_B}/">other</a>`);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("check:leaks", () => {
  it("passes a clean build, with an unlisted slug inside its own section", () => {
    const { code, output } = run();
    console.log(output);
    expect(output).toContain("nothing leaks");
    expect(code).toBe(0);
  });

  const cases: [string, () => void, RegExp][] = [
    ["a private photo id", () => write("dist", "index.html", '<a href="/photo/secret-photo/">x</a>'), /index\.html: photo-id/],
    ["a private photo id inside a json file", () => write("dist", "data/x.json", '["SECRET-PHOTO"]'), /x\.json: photo-id/],
    ["a person's name", () => write("dist", "photo/pub-one/index.html", "<p>Photo of Ada Testova</p>"), /person-name/],
    ["a name in another case and in the NFD form", () => write("dist", "a.html", "ЦВЕТАНА ПРИМЕР".normalize("NFD")), /a\.html: person-name/],
    ["a name transliterated", () => write("dist", "b.html", "tsvetana primer"), /b\.html: person-name/],
    ["a name as a slug", () => write("dist", "c.html", '<a href="/search/?q=ada-testova">'), /c\.html: person-name|person-id/],
    ["a name percent-encoded", () => write("dist", "d.html", `?q=${encodeURIComponent(CYRILLIC)}`), /d\.html: person-name/],
    ["a name JSON-escaped", () => write("dist", "e.json", JSON.stringify(CYRILLIC).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)), /e\.json: person-name/],
    ["a person id", () => write("dist", "f.json", '{"who":"tsvetana-primer"}'), /f\.json: person-id/],
    ["a media-private path", () => write("dist", "g.js", 'img.src="/media-private/2026/x.avif"'), /g\.js: private-media-path/],
    ["a private/ media path", () => write("dist", "g2.json", '"private/2026/x.w1.99999999.avif"'), /g2\.json: private-media-path/],
    ["a faces key", () => write("dist", "h.json", '{"faces":[{"x":0.1}]}'), /h\.json: access-key/],
    ["a visibilityReasons key", () => write("dist", "i.js", "p.visibilityReasons"), /i\.js: access-key/],
    ["a non-public hash8", () => write("dist", "sitemap-0.xml", "<loc>x.22222222.avif</loc>"), /sitemap-0\.xml: photo-hash/],
    ["an unlisted slug on the public site", () => write("dist", "j.html", `<a href="/u/${SLUG_A}/">`), /j\.html: unlisted-slug/],
    ["an unlisted slug in the search data", () => write("dist", "data/search.json", `["${SLUG_B}"]`), /search\.json: unlisted-slug/],
    ["a slug in another section's page", () => write("dist", `u/${SLUG_B}/index.html`, `<a href="/u/${SLUG_A}/">`), new RegExp(`u/${SLUG_B}/index\\.html: unlisted-slug`)],
    ["a private photo's file in the public media folder", () => write("out", "media/2026/secret-photo.w1.22222222.avif", "x"), /media\/2026\/secret-photo\.w1\.22222222\.avif: media-file/],
    ["a stray file in the public media folder", () => write("out", "media/2026/stray.avif", "x"), /stray\.avif: media-file/],
    ["a private file in a real dist/media folder", () => write("dist", "media/2026/secret-photo.w1.22222222.jpg", "x"), /dist\/media\/2026\/secret-photo\.w1\.22222222\.jpg: media-file/],
    ["a media-private folder inside dist", () => write("dist", "media-private/2026/x.avif", "x"), /media-private\/2026\/x\.avif: private-root/],
    ["a php file of the gate", () => write("dist", "gate.php", "<?php echo 1;"), /gate\.php: gate-code/],
    ["a php file in a folder, any case", () => write("dist", "a/b/x.PHP", "x"), /x\.PHP: gate-code/],
    ["an .htaccess", () => write("dist", ".htaccess", "RewriteEngine On"), /\.htaccess: gate-code/],
    ["the users file", () => write("dist", "data/users.json", "{}"), /users\.json: gate-code/],
    ["php code inside a text file", () => write("dist", "m.txt", "<?php password_verify($a, $b);"), /m\.txt: gate-code/],
    ["the sign-out form of the full build", () => write("dist", "n.html", '<form method=post action=/logout><button>Sign out</button></form>'), /n\.html: gate-code/],
    ["the sign-out form with quotes", () => write("dist", "n2.html", '<form action="/logout" method="post">'), /n2\.html: gate-code/],
    ["the session cookie's name", () => write("dist", "o.js", 'document.cookie="__Host-pc_session=x"'), /o\.js: gate-code/],
    ["a reference to the private folder", () => write("dist", "p.json", '"~/chronicle-private/users"'), /p\.json: gate-code/],
    ["a page that says it is from dist-full", () => write("dist", "q.html", "<!-- dist-full/index.html -->"), /q\.html: gate-code/],
  ];

  it.each(cases)("fails on %s", (_name, plant, expected) => {
    plant();
    const { code, output } = run();
    expect(output).toMatch(expected);
    expect(code).toBe(1);
  });

  describe("share links", () => {
    const store = (...ids: string[]): string =>
      JSON.stringify({ version: 1, shares: ids.map((id) => ({ id, kind: "album", target: "x", path: "/album/x/", created: 1, expires: 2 })) });
    beforeEach(() => {
      mkdirSync(join(root, ".chronicle-private"), { recursive: true });
      mkdirSync(join(root, ".chronicle-private-dev"), { recursive: true });
      writeFileSync(join(root, ".chronicle-private", "shares.json"), store(SHARE_LIVE));
      writeFileSync(join(root, ".chronicle-private-dev", "shares.json"), store(SHARE_DEV));
    });

    it("passes a clean build with stores of shares next to it", () => {
      expect(run()).toMatchObject({ code: 0 });
    });

    const shareCases: [string, () => void, RegExp][] = [
      ["a live share id in a page", () => write("dist", "k.html", `<a href="/s/${SHARE_LIVE}">`), /k\.html: share-id/],
      ["a dev share id in a data file", () => write("dist", "data/k.json", `["${SHARE_DEV}"]`), /k\.json: share-id/],
      ["a share id in a file name", () => write("dist", `s/${SHARE_LIVE}/index.html`, "x"), /share-id/],
      ["a share id in the name of a media file", () => write("dist", `media/2026/${SHARE_DEV}.avif`, "x"), /share-id/],
      ["a share id in a script", () => write("dist", "_astro/a.js", `var s="${SHARE_LIVE}"`), /a\.js: share-id/],
      ["the shares store", () => write("dist", "shares.json", store(SHARE_LIVE)), /shares\.json: gate-code/],
      ["the allowlist of a share", () => write("dist", "media.json", '{"version":1,"files":[]}'), /media\.json: gate-code/],
      ["the folder of the share builds", () => write("dist", "dist-shares/x/site/index.html", "x"), /share-build/],
      ["a mention of the share builds' folder", () => write("dist", "n.txt", "see dist-shares/"), /n\.txt: gate-code/],
      ["the share cookie's name", () => write("dist", "o.js", 'document.cookie="__Host-pc_share=x"'), /o\.js: gate-code/],
    ];
    it.each(shareCases)("fails on %s", (_name, plant, expected) => {
      plant();
      const { code, output } = run();
      expect(output).toMatch(expected);
      expect(code).toBe(1);
    });

    it("finds an id in a store that is not valid JSON any more", () => {
      writeFileSync(join(root, ".chronicle-private", "shares.json"), `{ "shares": [ {"id": "${SHARE_LIVE}", `);
      write("dist", "k.html", SHARE_LIVE);
      expect(run().output).toMatch(/k\.html: share-id/);
    });

    it("never prints the id unless asked", () => {
      write("dist", "k.html", SHARE_LIVE);
      expect(run().output).not.toContain(SHARE_LIVE);
    });

    it("fails on a page that carries the mark of a share build, and passes the public login page", () => {
      write("dist", "login/index.html", '<!doctype html><meta name="robots" content="noindex, nofollow"><form action="/login"></form>');
      expect(run().code).toBe(0);
      write("dist", "album/x/index.html", '<!doctype html><meta name="chronicle-build" content="share"><h1>Shared album</h1>');
      const { code, output } = run();
      expect(output).toMatch(/album\/x\/index\.html: share-build/);
      expect(code).toBe(1);
    });

    it("reads the store named by CHRONICLE_SHARES_FILE too", () => {
      const other = "Zm9vYmFyYmF6cXV4MTIzNA".slice(0, 21) + "A";
      writeFileSync(join(root, "elsewhere.json"), store(other));
      write("dist", "k.html", other);
      expect(run().code).toBe(0);
      expect(run({ CHRONICLE_SHARES_FILE: join(root, "elsewhere.json") })).toMatchObject({ code: 1 });
    });

    it("finds an id that is escaped or percent-encoded, and never prints one, a file name included", () => {
      write("dist", "e1.html", SHARE_LIVE.replace("k9", "\\u006b9"));
      write("dist", "e2.html", `?s=${SHARE_DEV.replace("Gh", "%47h")}`);
      write("dist", "e3.html", `&#${SHARE_LIVE.charCodeAt(0)};${SHARE_LIVE.slice(1)}`);
      write("dist", `s/${SHARE_LIVE}/index.html`, "x");
      const { code, output } = run();
      expect(code).toBe(1);
      for (const name of ["e1", "e2", "e3"]) expect(output).toMatch(new RegExp(`${name}\\.html: share-id`));
      expect(output).not.toContain(SHARE_LIVE);
      expect(output).not.toContain(SHARE_DEV);
      expect(output).toContain("<share id>");
    });
  });

  it("passes the public login page, which names /login and nothing of the gate's code", () => {
    write("dist", "login/index.html", '<form method="post" action="/login"><input name="password" type="password" autocomplete="current-password"></form>');
    expect(run().code).toBe(0);
  });

  it("fails on a secret of .env in the public site, and never prints it", () => {
    const secret = "s3cret-value-that-is-long-enough-0123456789";
    write("dist", "r.js", `var k="${secret}"`);
    write("dist", "s.txt", "an unrelated short text");
    for (const name of ["CHRONICLE_SECRET", "CHRONICLE_SESSION_SECRET"]) {
      try {
        execFileSync(process.execPath, [SCRIPT], {
          env: { PATH: process.env["PATH"] ?? "", CHRONICLE_OUT_DIR: join(root, "out"), CHRONICLE_DIST_DIR: join(root, "dist"), [name]: secret },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        });
        expect.unreachable(`${name} in dist must fail`);
      } catch (error) {
        const failure = error as { status: number; stderr: string };
        expect(failure.status).toBe(1);
        expect(failure.stderr).toContain("r.js: secret");
        expect(failure.stderr).not.toContain(secret);
      }
    }
  });

  it("does not follow the media symlink of preview:local and does not report it", () => {
    symlinkSync(join(root, "out", "media"), join(root, "dist", "media"), "dir");
    expect(run().code).toBe(0);
  });

  it("masks names, ids and slugs in the report unless asked", () => {
    write("dist", "k.html", "Ada Testova and secret-photo");
    const { output } = run();
    expect(output).not.toContain("Ada Testova");
    expect(output).not.toContain("secret-photo");
  });

  it("does not take a public id that merely contains a private one for a leak", () => {
    write("dist", "l.html", "secret-photo-2 and mysecret-photo");
    expect(run().code).toBe(0);
  });

  it("rejects a symlink and a special file in dist, and a file the site never produces", () => {
    writeFileSync(join(root, "target.html"), "x");
    symlinkSync(join(root, "target.html"), join(root, "dist", "linked.html"));
    expect(run().output).toMatch(/dist\/linked\.html: symlink/);

    rmSync(join(root, "dist", "linked.html"));
    execFileSync("mkfifo", [join(root, "dist", "pipe.html")]);
    expect(run().output).toMatch(/dist\/pipe\.html: file-type/);
    rmSync(join(root, "dist", "pipe.html"));

    write("dist", "dump.sql", "select 1");
    expect(run().output).toMatch(/dump\.sql: unexpected-file/);
  });

  it("rejects a symlink in the public media folder, and allows the one preview:local makes", () => {
    writeFileSync(join(root, "elsewhere.avif"), "x");
    symlinkSync(join(root, "elsewhere.avif"), join(root, "out", "media", "2026", "l.avif"));
    expect(run().output).toMatch(/media\/2026\/l\.avif: symlink/);
    rmSync(join(root, "out", "media", "2026", "l.avif"));

    symlinkSync(join(root, "out", "media"), join(root, "dist", "media"), "dir");
    expect(run().code).toBe(0);
    rmSync(join(root, "dist", "media"));
    mkdirSync(join(root, "other"));
    symlinkSync(join(root, "other"), join(root, "dist", "media"), "dir");
    expect(run().output).toMatch(/dist\/media: symlink/);
  });

  it("finds EXIF in a public media file, and passes one without metadata", async () => {
    const plain = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#888" } }).jpeg().toBuffer();
    write("out", "media/2026/pub-one.w1.11111111.jpg", plain);
    expect(run().code).toBe(0);
    const tagged = await sharp(plain).withExif({ IFD0: { Artist: "Somebody" } }).jpeg().toBuffer();
    write("out", "media/2026/pub-one.w1.11111111.jpg", tagged);
    const { code, output } = run();
    expect(code).toBe(1);
    expect(output).toMatch(/media\/2026\/pub-one\.w1\.11111111\.jpg: media-metadata: IFD0:/);
  });

  it("lets a public download carry its date and credit, and fails one with a place or a camera in it", async () => {
    const plain = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#888" } }).jpeg().toBuffer();
    const sourceFile = join(root, "plain.jpg");
    writeFileSync(sourceFile, plain);
    const { data } = await encodeDownload(sourceFile, { takenAt: "2026-01-01T10:00:00", utcOffset: "+01:00", artist: "Ada Fictitious", copyright: "(c) Ada Fictitious" });
    write("out", "media/2026/pub-one.full.11111111.jpg", data);
    expect(run().code).toBe(0);
    const tagged = await sharp(plain).withExif({ IFD0: { Make: "TESTCAM", Artist: "Somebody" } }).jpeg().toBuffer();
    write("out", "media/2026/pub-one.full.11111111.jpg", tagged);
    const { code, output } = run();
    expect(code).toBe(1);
    expect(output).toMatch(/media\/2026\/pub-one\.full\.11111111\.jpg: media-metadata: IFD0:Make/);
    // The same tags in a file that is not a download fail whatever they are.
    write("out", "media/2026/pub-one.full.11111111.jpg", data);
    write("out", "media/2026/pub-one.w1.11111111.jpg", data);
    expect(run().output).toMatch(/pub-one\.w1\.11111111\.jpg: media-metadata/);
  });

  it("refuses an index without the access-policy version or without an explicit visibility", () => {
    write("out", "index.json", JSON.stringify({ ...index, accessPolicy: undefined }));
    expect(run().code).toBe(2);

    const noVisibility = structuredClone(index);
    delete (noVisibility.photos[1] as Partial<PhotoRecord>).visibility;
    write("out", "index.json", JSON.stringify(noVisibility));
    expect(run().code).toBe(2);
  });

  it("fails clearly when there is nothing to scan", () => {
    rmSync(join(root, "dist"), { recursive: true });
    const { code, output } = run();
    expect(code).toBe(2);
    expect(output).toContain("pnpm build");
  });
});

describe("check:leaks and the share builds", () => {
  const OTHER_SHARE = SHARE_DEV;
  const record = (id: string, target: string) => ({ id, kind: "photo", target, path: `/photo/${target}/`, created: 1, expires: 4_000_000_000 });
  const SITE = join("dist-shares", SHARE_LIVE, "site");

  beforeEach(() => {
    // A second private photo, which the share does not show.
    const more: ChronicleIndex = { ...index, photos: [...index.photos, photo("hidden-two", "55555555", "private", undefined, { visibilityReasons: ["keyword"] })] };
    write("out", "index.json", JSON.stringify(more));
    mkdirSync(join(root, ".chronicle-private"), { recursive: true });
    writeFileSync(join(root, ".chronicle-private", "shares.json"), JSON.stringify({ version: 1, shares: [record(SHARE_LIVE, "secret-photo"), record(OTHER_SHARE, "pub-one")] }));
    write("dist", `../${SITE}/index.html`, '<a href="/photo/pub-one/">pub-one</a><img src="/media/private/2026/secret-photo.w1.22222222.avif"><p>secret-photo</p>');
  });

  it("passes a share build that shows its own private photo", () => {
    const { code, output } = run();
    expect(output).toMatch(/1 share build included/);
    expect(code).toBe(0);
  });

  const cases: [string, string, RegExp][] = [
    ["another private photo's id", "<p>hidden-two</p>", /photo-id/],
    ["another private photo's hash", '<img src="/media/private/2026/x.w1.55555555.avif">', /photo-hash/],
    ["a person's name in a caption", `<p>${CYRILLIC}</p>`, /person-name/],
    ["an unlisted slug", `<a href="/u/${SLUG_A}/">x</a>`, /unlisted-slug/],
    ["another share's id", `<a href="/s/${OTHER_SHARE}">x</a>`, /share-id/],
    ["the media-private folder", "<p>media-private/2026/x</p>", /private-media-path/],
    ["the keys of the access data", '{"faces": []}', /access-key/],
  ];
  it.each(cases)("fails on %s", (_name, text, expected) => {
    write("dist", `../${SITE}/page.html`, text);
    const { code, output } = run();
    expect(output).toMatch(expected);
    expect(output).not.toContain(SHARE_LIVE);
    expect(output).not.toContain(OTHER_SHARE);
    expect(code).toBe(1);
  });

  it("fails on a share whose target is gone, and says to revoke it", () => {
    writeFileSync(join(root, ".chronicle-private", "shares.json"), JSON.stringify({ version: 1, shares: [record(SHARE_LIVE, "deleted-photo")] }));
    const { code, output } = run();
    expect(output).toMatch(/pnpm share revoke/);
    expect(code).toBe(1);
  });

  it("never prints a share id, also with --verbose", () => {
    write("dist", `../${SITE}/page.html`, "<p>hidden-two</p>");
    const { output } = run({}, ["--verbose"]);
    expect(output).not.toContain(SHARE_LIVE);
  });
});

describe("check:leaks and the site's own copy", () => {
  it("lets a name stand in a sentence of the site's dictionary, nowhere else", async () => {
    const { buildNeedles, scanText } = await import("../scripts/leaks");
    const copy = "A personal photo chronicle by Ada Testova.";
    const needles = buildNeedles(index, [], [copy, "Nothing here"]);
    expect(scanText("index.html", `<meta content="${copy}">`, needles)).toEqual([]);
    expect(scanText("index.html", `<p>${copy}</p><p>Photo of Ada Testova</p>`, needles).map((leak) => leak.kind)).toEqual([
      "person-name",
    ]);
    expect(scanText("a.html", "Photo of Ada Testova", needles)).toHaveLength(1);
    // Not the attribution's exact string: reported, whatever the context.
    expect(scanText("x.json", '{"alt":"A personal photo chronicle by Ada Testova"}', needles)).toHaveLength(1);
    expect(scanText("x.json", '{"title":"Ada Testova","tags":["ada testova"]}', needles)).toHaveLength(1);
  });
});
