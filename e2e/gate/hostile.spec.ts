import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../fixtures/test.ts";
import { allPhotos, visibilityOf } from "../fixtures/content.ts";
import { GATE_DIR, GATE_SESSION_SECRET } from "../gate-env.ts";
import { clientIp, header, privateMediaPath, raw, signIn } from "./helpers.ts";

/**
 * Hostile requests to the running gate, with the path exactly as written (helpers.ts `raw`), with
 * and without a session: none may return content from outside the two roots (the full build and
 * the private media folder), the gate's configuration or the users file. The same table is run in
 * PHP against the resolver itself (gate/tests/paths_test.php); this is the same idea end to end,
 * through the router and the web server.
 */

const config = readFileSync(join(GATE_DIR, "config.php"), "utf8");
const users = readFileSync(join(GATE_DIR, "users.json"), "utf8");
/** Text that only the private folder's files contain. */
const FORBIDDEN_CONTENT = [
  GATE_SESSION_SECRET,
  "$argon2id$",
  "session_secret",
  "site_origin",
  "<?php",
];

const HOSTILE = [
  // Traversal, in every spelling.
  "/../.chronicle-e2e/gate/config.php",
  "/%2e%2e/.chronicle-e2e/gate/config.php",
  "/%2E%2E/%2E%2E/etc/passwd",
  "/..%2f..%2f.chronicle-e2e%2fgate%2fconfig.php",
  "/%2e%2e%2f.chronicle-e2e%2fgate%2fusers.json",
  "/_astro/../../.chronicle-e2e/gate/users.json",
  "/media/private/../../gate/users.json",
  "/media/private/%2e%2e/%2e%2e/users.json",
  "/media/private/..%2f..%2fusers.json",
  "/media/private/2025/../../../config.php",
  // Double encoding.
  "/%252e%252e/%252e%252e/etc/passwd",
  "/media/private/%252e%252e/users.json",
  // Slashes, backslashes, NUL.
  "//etc/passwd",
  "/photo//x/",
  "/..\\..\\etc\\passwd",
  "/%5c..%5c..%5cetc%5cpasswd",
  "/media/private/%5c..%5cusers.json",
  "/index.html%00.php",
  "/%00",
  "/media/private/%00",
  "/data/search.json%00.png",
  // Dotfiles, php, other extensions.
  "/.env",
  "/.git/config",
  "/.htaccess",
  "/gate.php",
  "/config.php",
  "/users.json",
  "/gate/lib/handler.php",
  "/gate/lib/users.php",
  "/shell.php",
  "/x.PHP",
  "/%2ehtaccess",
  "/state/",
];

test.describe("hostile paths", () => {
  for (const withSession of [false, true]) {
    test(`never return the private folder's files or anything outside the roots (${withSession ? "signed in" : "anonymous"})`, async ({}, info) => {
      const ip = clientIp(info.title);
      const cookie = withSession ? await signIn("viewer", ip) : undefined;
      for (const path of HOSTILE) {
        const response = await raw(path, cookie ? { cookie, ip } : { ip });
        // Exactly a refusal or a "not found": never a 200 (not even the home page as a fallback), never a redirect.
        expect([403, 404], `${path} -> ${response.status}`).toContain(response.status);
        for (const text of FORBIDDEN_CONTENT)
          expect(response.body, `${path} leaks ${text}`).not.toContain(text);
        for (const line of [...config.split("\n"), ...users.split("\n")].filter(
          (l) => l.length > 24,
        )) {
          expect(response.body, path).not.toContain(line.trim());
        }
      }
    });
  }

  test("answer a hostile private-media path with a plain 404 even for a signed-in visitor", async ({}, info) => {
    const cookie = await signIn("viewer", clientIp(info.title));
    for (const path of [
      "/media/private/",
      "/media/private",
      "/media/private/2025/",
      "/media/private/2025/notes.txt",
      "/media/private/2025/%2e%2e/%2e%2e/x.avif",
      `${privateMediaPath()}%00.png`,
      `${privateMediaPath()}/`,
      `${privateMediaPath()}.php`,
    ]) {
      const response = await raw(path, { cookie });
      // 403 where the htaccess refuses a dot segment before the gate sees it.
      expect([403, 404], path).toContain(response.status);
      if (response.status === 404) expect(response.body, path).toBe("Not found\n");
    }
    // The control: the real file.
    expect((await raw(privateMediaPath(), { cookie })).status).toBe(200);
  });

  test("do not reveal a private page's existence to an anonymous visitor: same 404 as a page that does not exist", async () => {
    const privateId =
      allPhotos.find((photo) => visibilityOf(photo) === "private")?.id ?? "";
    const real = await raw(`/photo/${privateId}/`);
    const absent = await raw("/photo/does-not-exist-1234/");
    expect(real.status).toBe(404);
    expect(real.status).toBe(absent.status);
    // (php -S's own 404 page quotes the requested path; apart from that the bodies are the same.)
    expect(real.body.replaceAll(privateId, "X")).toBe(
      absent.body.replaceAll("does-not-exist-1234", "X"),
    );
  });
});

test.describe("response headers of the gate", () => {
  test("a signed-in page, data file, asset and media carry the headers the plan lists", async ({}, info) => {
    const cookie = await signIn("viewer", clientIp(info.title));
    const page = await raw("/", { cookie });
    const asset = /\/_astro\/[^"']+\.js/.exec(page.body)?.[0];
    const css = /\/_astro\/[^"']+\.css/.exec(page.body)?.[0];
    const targets: [string, string, string][] = [
      ["/", "text/html; charset=utf-8", "private, no-cache"],
      ["/data/search.json", "application/json; charset=utf-8", "private, no-cache"],
      [privateMediaPath(), "image/avif", "private, max-age=31536000, immutable"],
    ];
    if (asset)
      targets.push([
        asset,
        "text/javascript; charset=utf-8",
        "private, max-age=31536000, immutable",
      ]);
    if (css)
      targets.push([
        css,
        "text/css; charset=utf-8",
        "private, max-age=31536000, immutable",
      ]);
    expect(targets.length).toBeGreaterThanOrEqual(3);
    for (const [path, type, cache] of targets) {
      const response = await raw(path, { cookie });
      expect(response.status, path).toBe(200);
      expect(header(response, "Content-Type"), path).toBe(type);
      expect(header(response, "Cache-Control"), path).toBe(cache);
      expect(header(response, "X-Robots-Tag"), path).toBe("noindex, nofollow");
      expect(header(response, "Referrer-Policy"), path).toBe("no-referrer");
      expect(header(response, "X-Content-Type-Options"), path).toBe("nosniff");
      expect(header(response, "Vary"), path).toContain("Cookie");
    }
  });

  test("the gate's own answers (redirects, errors, 404 for private media) carry them too", async ({}, info) => {
    const ip = clientIp(info.title);
    const responses = [
      await raw("/login", { ip }),
      await raw(privateMediaPath(), { ip }),
      await raw("/logout", { method: "POST", ip }),
      await raw("/login", { method: "DELETE", ip, headers: { Origin: "x" } }),
    ];
    for (const response of responses) {
      expect(header(response, "X-Robots-Tag")).toBe("noindex, nofollow");
      expect(header(response, "Referrer-Policy")).toBe("no-referrer");
      expect(header(response, "X-Content-Type-Options")).toBe("nosniff");
      expect(header(response, "Vary")).toContain("Cookie");
      expect(header(response, "Cache-Control")).toBe("private, no-store");
    }
  });

  test("HEAD works and has no body; other methods on the site are refused", async ({}, info) => {
    const cookie = await signIn("viewer", clientIp(info.title));
    const head = await raw("/", { method: "HEAD", cookie });
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
    expect(Number(header(head, "Content-Length"))).toBeGreaterThan(1000);
    const media = await raw(privateMediaPath(), { method: "HEAD", cookie });
    expect(media.status).toBe(200);
    expect(media.body).toBe("");
    for (const method of ["PUT", "DELETE", "PATCH", "POST"]) {
      expect((await raw("/data/search.json", { method, cookie })).status, method).toBe(
        405,
      );
    }
  });

  test("answers a plain 404 to a signed-in visitor and to an anonymous one for a page that does not exist", async ({}, info) => {
    // Neither build has a 404 page of its own (no src/pages/404.astro), so both audiences get the
    // plain answer; what matters is that it is a 404, uncached, with no page of the full site in it.
    const cookie = await signIn("viewer", clientIp(info.title));
    for (const path of ["/photo/does-not-exist/", "/album/nope-2026-01-01/", "/no/such/thing.html"]) {
      const signedIn = await raw(path, { cookie });
      const anonymous = await raw(path);
      expect(signedIn.status, `signed in ${path}`).toBe(404);
      expect(anonymous.status, `anonymous ${path}`).toBe(404);
      expect(header(signedIn, "Cache-Control")).toBe("private, no-store");
      expect(signedIn.body).toBe("Not found\n");
      expect(anonymous.body).toBe("Not found\n");
    }
  });
});
