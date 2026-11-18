import { join } from "node:path";
import { E2E_ENV, ROOT } from "./env.ts";
import { notesStory, privateAlbum, sharedClip, sharedLoosePhoto } from "./fixtures/content.ts";

/**
 * The login gate under test: `php -S` with `gate/dev-router.php` over the e2e public build, the
 * e2e full build as the private site (`e2e/gate-server.ts` sets it up). Everything here is test
 * data: the users and the secret exist only in this run and protect nothing.
 */
export const GATE_PORT = 4401;
/** 127.0.0.1, not localhost: it must equal the configured origin character for character. */
export const GATE_ORIGIN = `http://127.0.0.1:${GATE_PORT}`;
/** Where the server's private folder (config, users, rate-limit state) is made; rebuilt on every run. */
export const GATE_DIR = join(ROOT, ".chronicle-e2e", "gate");

export const GATE_SESSION_SECRET =
  "c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f708192a3b4c5d6e7f80912";

/** Fictitious accounts of the test server, with test-only passwords. */
export const GATE_USERS = {
  owner: "e2e-owner-password-1",
  viewer: "e2e-viewer-password-2",
  /** Only the sign-in error test fails against this one, so its count cannot lock the others. */
  wrongpass: "e2e-wrongpass-password-3",
  /** Only the lockout test fails against this one. */
  lockout: "e2e-lockout-password-4",
} as const;

/**
 * The tests run in parallel from one address, and a rate limit that counted that address would let
 * one test lock out the rest. The test server therefore reads the client address from this header
 * (the gate's `client_ip_header` option, also what a proxied live host would use) and each test
 * sends its own. The default of REMOTE_ADDR is covered by the PHP tests.
 */
export const GATE_IP_HEADER = "X-E2E-Client-IP";

/**
 * Whether the test server sets `Secure` cookies (and uses the `__Host-` name). Chromium treats
 * http://127.0.0.1 as a secure context and stores them; the specs run in Chromium only.
 */
export const GATE_COOKIE_SECURE = true;
export const GATE_COOKIE = GATE_COOKIE_SECURE ? "__Host-pc_session" : "pc_session";
export const GATE_SHARE_COOKIE = GATE_COOKIE_SECURE ? "__Host-pc_share" : "pc_share";

/** The private media folder of the pipeline output, which the test server serves to signed-in visitors. */
export const GATE_PRIVATE_MEDIA = join(E2E_ENV.CHRONICLE_OUT_DIR, "media-private");

/**
 * The share links of the test server: fictitious ids (22 characters of base64url, the canonical
 * spelling), made by `e2e/prepare.ts` with the code of `pnpm share`. The expired one is built while
 * it is active and its expiry is moved into the past afterwards (a build of an expired share fails).
 * The shared photo is a private photo of no album, so it is shown without its album.
 */
export const GATE_SHARES = [
  { name: "album", id: "k9NkWBaxXkC-T2hFfg81ag", kind: "album", target: privateAlbum.id },
  { name: "photo", id: "GhKUtXjv5aChySZ3XKHu1w", kind: "photo", target: sharedLoosePhoto.id },
  { name: "story", id: "SSn9AskP7XWv1tfGVR7yPg", kind: "story", target: notesStory.id },
  { name: "expired", id: "bqYL4dGMMbiq_dx6KGOpiA", kind: "album", target: privateAlbum.id },
  /** A private clip: the Range specs of the share guest (inside the allowlist: this clip; outside: the other private clip). */
  { name: "clip", id: "tPz7Ls0eQd5rWm3XyV8hNA", kind: "photo", target: sharedClip.id },
] as const;

/** The days a share of the test server lasts. */
export const GATE_SHARE_DAYS = 14;
