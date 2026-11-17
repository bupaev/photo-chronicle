import { expect, test as base } from "@playwright/test";

/**
 * The `test` every spec uses (a lint rule forbids importing it from `@playwright/test`). It makes
 * the run hermetic: every network request of every page of the test is looked at, and
 *
 * - requests to this machine (`localhost`, `127.0.0.1`, `[::1]`: the preview server) go through;
 * - requests for OpenStreetMap tiles, the one third-party request the site makes, are answered
 *   with a 1x1 PNG instead of reaching the network;
 * - anything else is blocked and fails the test, with the URLs listed.
 *
 * `data:` and `blob:` URLs never touch the network and are not seen here.
 */

/** A 1x1 transparent PNG. */
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const TILE_HOST = "tile.openstreetmap.org";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** What the fixture does with a URL: let it through, answer it, or block it. */
export function networkPolicy(url: string): "local" | "tile" | "blocked" | "ignored" {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "ignored";
  if (LOCAL_HOSTS.has(parsed.hostname)) return "local";
  return parsed.hostname === TILE_HOST ? "tile" : "blocked";
}

export const test = base.extend<{ hermetic: undefined }>({
  hermetic: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      await context.route(
        (url) => networkPolicy(url.href) !== "local" && networkPolicy(url.href) !== "ignored",
        async (route) => {
          const url = route.request().url();
          if (networkPolicy(url) === "tile") {
            await route.fulfill({ status: 200, contentType: "image/png", body: TILE });
            return;
          }
          blocked.push(url);
          await route.abort();
        },
      );
      await use(undefined);
      expect(blocked, "requests to a non-local origin").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
