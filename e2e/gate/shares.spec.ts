import { readFileSync } from "node:fs";
import { expect, test } from "../fixtures/test.ts";
import {
  allPhotos,
  hiddenPhotos,
  otherLoosePhoto,
  photos,
  privateAlbum,
  sharedLoosePhoto,
  unlistedAlbum,
  notesStory,
  visibilityOf,
} from "../fixtures/content.ts";
import { E2E_SHARES_ENV } from "../env.ts";
import { GATE_SHARES, GATE_SHARE_COOKIE } from "../gate-env.ts";
import { collectProblems, grid, photoId } from "../helpers.ts";
import { clientIp, header, privateMediaPathOf, raw, signIn } from "./helpers.ts";

/**
 * Share links (docs/access-control.md, phase 3): the link sets a cookie and lands on the shared
 * item; the guest sees the public site plus that item, private photos of it included, and nothing
 * else private. The shares of the test server are made by `e2e/prepare.ts` (fictitious ids).
 */

function shareNamed(name: (typeof GATE_SHARES)[number]["name"]): (typeof GATE_SHARES)[number] {
  const found = GATE_SHARES.find((share) => share.name === name);
  if (found === undefined) throw new Error(`no share ${name}`);
  return found;
}
const albumShare = shareNamed("album");
const photoShare = shareNamed("photo");
const storyShare = shareNamed("story");
const expiredShare = shareNamed("expired");

/** The expiry of a share, from the store `e2e/prepare.ts` wrote (unix seconds). */
function expiryOf(id: string): number {
  const store = JSON.parse(readFileSync(E2E_SHARES_ENV.CHRONICLE_SHARES_FILE, "utf8")) as {
    shares: { id: string; expires: number }[];
  };
  const found = store.shares.find((share) => share.id === id);
  if (found === undefined) throw new Error("no such share in the store");
  return found.expires;
}

const dateOf = (unix: number): string =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(unix * 1000));

const closedPhotos = allPhotos.filter((photo) => photo.folder === privateAlbum.folder);
const storyPhotos = allPhotos.filter((photo) => photo.folder === notesStory.folder);
const storyHidden = storyPhotos.filter((photo) => visibilityOf(photo) !== "public");
const NOTICE = /Shared with you until/;

/** The records of a data file, as the ids they mention (a record is a tuple or an object; the id is text in it). */
async function search(shareCookie?: string, cookie?: string): Promise<string> {
  const response = await raw("/data/search.json", {
    ...(shareCookie ? { shareCookie } : {}),
    ...(cookie ? { cookie } : {}),
  });
  expect(response.status).toBe(200);
  return response.body;
}
const recordsIn = (body: string): number => (JSON.parse(body) as unknown[]).length;

test.describe("a share link, in the browser", () => {
  test("lands on the shared private album with all its photos, a quiet notice, and a cookie that lasts as long as the share", async ({
    page,
    context,
  }) => {
    const problems = collectProblems(page);
    await page.goto(`/s/${albumShare.id}`);
    await expect(page).toHaveURL(new RegExp(`/album/${privateAlbum.id}/$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(privateAlbum.title);

    // Every photo of the album, the private ones included.
    const hrefs = await grid.items(page).evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
    expect(hrefs.map(photoId).sort()).toEqual(closedPhotos.map((photo) => photo.id).sort());
    for (const photo of closedPhotos) expect(visibilityOf(photo)).toBe("private");

    // The notice: one line, the day the link stops working.
    const notice = page.locator(".share-notice");
    await expect(notice).toHaveCount(1);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText(`Shared with you until ${dateOf(expiryOf(albumShare.id))}`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");

    const cookies = (await context.cookies()).filter((cookie) => cookie.name === GATE_SHARE_COOKIE);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatchObject({ value: albumShare.id, httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
    expect(cookies[0]?.name.startsWith("__Host-")).toBe(true);
    expect(Math.abs((cookies[0]?.expires ?? 0) - expiryOf(albumShare.id))).toBeLessThanOrEqual(1);
    // A script on the page cannot read it.
    expect(await page.evaluate(() => document.cookie)).toBe("");

    // The thumbnails of the private photos load (the gate serves them: they are in the share's list).
    const images = grid.items(page).locator("img");
    await expect(images.first()).toBeVisible();
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth))
        .toBeGreaterThan(0);
    }
    expect(problems).toEqual([]);

    // A photo page of the album: the private photo and its big image, and no notice (it is the album's page that has one).
    const first = closedPhotos[0];
    await page.goto(`/photo/${first?.id}/`);
    const image = page.locator("img[data-photo-image]");
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.currentSrc))
      .toContain("/media/private/");
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth))
      .toBeGreaterThan(0);
    await expect(page.getByText(NOTICE)).toHaveCount(0);
  });

  test("the public site is there too: its albums, and the photos of the share in the timeline's data", async ({ page }) => {
    await page.goto(`/s/${albumShare.id}`);
    await page.goto("/albums/");
    await expect(page.getByRole("link", { name: new RegExp(privateAlbum.title) }).first()).toBeVisible();
    // The data of the site: the public photos and the album's, nothing more.
    const body = await search(albumShare.id);
    expect(recordsIn(body)).toBe(photos.length + closedPhotos.length);
    await page.goto("/");
    await expect(grid.items(page).first()).toBeVisible();
    await expect(page.getByText(NOTICE)).toHaveCount(0);
  });

  test("a shared photo opens on its own page, with the notice, though its album is not visible", async ({ page }) => {
    await page.goto(`/s/${photoShare.id}`);
    await expect(page).toHaveURL(new RegExp(`/photo/${sharedLoosePhoto.id}/$`));
    await expect(page.locator(".share-notice")).toBeVisible();
    await expect(page.locator(".share-notice")).toHaveText(`Shared with you until ${dateOf(expiryOf(photoShare.id))}`);
    const image = page.locator("img[data-photo-image]");
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth))
      .toBeGreaterThan(0);
    // Just that photo: the private album and the other private photo are not in this share.
    const body = await search(photoShare.id);
    expect(recordsIn(body)).toBe(photos.length + 1);
    expect(body).toContain(sharedLoosePhoto.id);
    expect(body).not.toContain(otherLoosePhoto.id);
    expect((await raw(`/album/${privateAlbum.id}/`, { shareCookie: photoShare.id })).status).toBe(404);
  });

  test("a shared story opens on the story page with the notice and all its photos, a private one included", async ({ page }) => {
    await page.goto(`/s/${storyShare.id}`);
    await expect(page).toHaveURL(new RegExp(`/story/${notesStory.id}/$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(notesStory.title);
    await expect(page.locator(".share-notice")).toBeVisible();
    await expect(page.locator(".share-notice")).toHaveText(`Shared with you until ${dateOf(expiryOf(storyShare.id))}`);
    const body = await search(storyShare.id);
    for (const photo of storyPhotos) expect(body).toContain(photo.id);
    expect(storyHidden.length).toBeGreaterThan(0);
    expect(recordsIn(body)).toBe(photos.length + storyHidden.length);
  });

  test("an expired link shows the not-valid page, and leaves the guest with the public site", async ({ page, context }) => {
    // First a valid share, so there is a cookie for the dead link to clear.
    await page.goto(`/s/${albumShare.id}`);
    expect((await context.cookies()).some((cookie) => cookie.name === GATE_SHARE_COOKIE)).toBe(true);
    const response = await page.goto(`/s/${expiredShare.id}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This link is not valid or has expired." })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    expect((await context.cookies()).some((cookie) => cookie.name === GATE_SHARE_COOKIE)).toBe(false);
    await page.getByRole("link", { name: "Go to the photo chronicle" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(grid.items(page).first()).toBeVisible();
    expect(recordsIn(await search())).toBe(photos.length);
  });

  test("after the cookie is cleared, the guest has the public site: the shared album is gone", async ({ page, context }) => {
    await page.goto(`/s/${albumShare.id}`);
    await expect(page.locator(".share-notice")).toBeVisible();
    await context.clearCookies();
    const response = await page.goto(`/album/${privateAlbum.id}/`);
    expect(response?.status()).toBe(404);
    await page.goto("/albums/");
    await expect(page.getByRole("link", { name: new RegExp(privateAlbum.title) })).toHaveCount(0);
    expect(recordsIn(await search())).toBe(photos.length);
  });
});

test.describe("a share link, over HTTP", () => {
  test("answers 303 to the item with a cookie of every attribute, for GET and HEAD alike; other methods are 405", async () => {
    const get = await raw(`/s/${albumShare.id}`);
    expect(get.status).toBe(303);
    expect(header(get, "Location")).toBe(`/album/${privateAlbum.id}/`);
    const expires = expiryOf(albumShare.id);
    expect(get.cookies).toHaveLength(1);
    const cookie = get.cookies[0] ?? "";
    const parts = cookie.split("; ");
    expect(parts[0]).toBe(`${GATE_SHARE_COOKIE}=${albumShare.id}`);
    expect(parts).toContain("Path=/");
    expect(parts).toContain("HttpOnly");
    expect(parts).toContain("SameSite=Lax");
    expect(parts).toContain("Secure");
    expect(cookie).not.toContain("Domain");
    expect(parts).toContain(`Expires=${new Date(expires * 1000).toUTCString()}`);
    const maxAge = Number(/Max-Age=(\d+)/.exec(cookie)?.[1]);
    expect(Math.abs(maxAge - (expires - Math.floor(Date.now() / 1000)))).toBeLessThanOrEqual(5);
    expect(header(get, "X-Robots-Tag")).toBe("noindex, nofollow");
    expect(header(get, "Referrer-Policy")).toBe("no-referrer");
    expect(header(get, "Vary")).toContain("Cookie");
    expect(header(get, "Cache-Control")).toBe("private, no-store");

    const head = await raw(`/s/${albumShare.id}`, { method: "HEAD" });
    expect(head.status).toBe(303);
    expect(header(head, "Location")).toBe(header(get, "Location"));
    for (const method of ["POST", "PUT", "DELETE"]) {
      const refused = await raw(`/s/${albumShare.id}`, { method });
      expect(refused.status, method).toBe(405);
      expect(refused.cookies, method).toEqual([]);
    }
  });

  test("answers an unknown, expired or malformed link that reaches PHP with the same small 404 page, and clears the cookie", async () => {
    const id = albumShare.id;
    const links = [
      expiredShare.id,
      "AAAAAAAAAAAAAAAAAAAAAA",
      id.slice(0, 21),
      `${id}A`,
      `${id}==`,
      `${id.slice(0, 21)}B`,
      id.toLowerCase(),
      `${id}/`,
      `${id}/x`,
      `${id.slice(0, 21)}%41`,
      "",
    ];
    for (const link of links) {
      const response = await raw(`/s/${link}`, { shareCookie: id });
      expect(response.status, link).toBe(404);
      expect(response.body, link).toContain("This link is not valid or has expired.");
      expect(response.body, link).toContain('<meta name="robots" content="noindex, nofollow">');
      expect(response.body, link).not.toContain(id);
      expect(response.cookies.join("\n"), link).toMatch(new RegExp(`^${GATE_SHARE_COOKIE}=; .*Max-Age=0`));
    }
  });

  test("a link the host itself may refuse (an encoded slash) is a 404, and never a share", async () => {
    // Apache may answer %2F with a plain 404 before PHP runs (AllowEncodedSlashes); the test server's router passes
    // it to PHP, which answers the small page. Either is right: what must hold is a 404 and no share cookie set.
    const response = await raw("/s/x%2fy", { shareCookie: albumShare.id });
    expect(response.status).toBe(404);
    expect(response.cookies.some((cookie) => /^[^=]+=[^;]+/.test(cookie) && !/Max-Age=0/.test(cookie))).toBe(false);
    if (response.body.includes("This link is not valid")) {
      expect(response.cookies.join("\n")).toMatch(new RegExp(`^${GATE_SHARE_COOKIE}=; .*Max-Age=0`));
    }
  });

  test("a signed-in visitor is sent on without a cookie, and a session wins over the share cookie", async ({}, info) => {
    const session = await signIn("viewer", clientIp(info.title));
    const response = await raw(`/s/${albumShare.id}`, { cookie: session });
    expect(response.status).toBe(303);
    expect(response.cookies).toEqual([]);
    // Both cookies: the full site, not the share's, and the share cookie is left alone.
    const both = await raw("/data/search.json", { cookie: session, shareCookie: photoShare.id });
    expect(recordsIn(both.body)).toBe(allPhotos.length);
    expect(both.cookies).toEqual([]);
  });

  test("the guest gets nothing private beyond the share: other private pages, unlisted sections and their media are 404", async () => {
    const shareCookie = albumShare.id;
    for (const path of [
      `/photo/${otherLoosePhoto.id}/`,
      `/album/${unlistedAlbum.id}/`,
      ...hiddenPhotos
        .filter((photo) => !closedPhotos.includes(photo))
        .slice(0, 6)
        .map((photo) => `/photo/${photo.id}/`),
    ]) {
      expect((await raw(path, { shareCookie })).status, path).toBe(404);
    }
    const body = await search(shareCookie);
    for (const photo of hiddenPhotos.filter((hidden) => !closedPhotos.includes(hidden))) {
      expect(body, photo.id).not.toContain(photo.id);
    }
    // The album's own private media loads; any other private media does not, and neither does a path out of the list.
    const own = await raw(privateMediaPathOf(closedPhotos[0]?.id ?? ""), { shareCookie });
    expect(own.status).toBe(200);
    expect(header(own, "Content-Type")).toBe("image/avif");
    expect(header(own, "Cache-Control")).toBe("private, max-age=31536000, immutable");
    const elsewhere = privateMediaPathOf(otherLoosePhoto.id);
    expect((await raw(elsewhere, { shareCookie })).status).toBe(404);
    expect((await raw(elsewhere)).status).toBe(404);
    expect((await raw(elsewhere, { shareCookie: photoShare.id })).status, "another share's list").toBe(404);
    const own2 = privateMediaPathOf(closedPhotos[0]?.id ?? "");
    for (const path of [`${own2}/`, own2.toUpperCase()]) {
      expect((await raw(path, { shareCookie })).status, path).toBe(404);
    }
    // Dot segments and the like: the host's rules refuse them (403) before PHP, or PHP answers 404; never a file.
    for (const path of [
      own2.replace("/media/private/", "/media/private/../private/"),
      own2.replace("/media/private/", "/media/private/%2e%2e/private/"),
      "/media/private/../../users.json",
      "/media/private/%2e%2e/%2e%2e/config.php",
    ]) {
      const response = await raw(path, { shareCookie });
      expect([403, 404], path).toContain(response.status);
      expect(response.body, path).not.toContain("AVIF");
    }
  });

  test("an expired, revoked or forged share cookie gets the public site and is cleared; its media is 404", async () => {
    for (const shareCookie of [expiredShare.id, "AAAAAAAAAAAAAAAAAAAAAA", "garbage", `${albumShare.id}x`]) {
      const home = await raw("/data/search.json", { shareCookie });
      expect(recordsIn(home.body), shareCookie).toBe(photos.length);
      expect(home.cookies.join("\n"), shareCookie).toMatch(new RegExp(`^${GATE_SHARE_COOKIE}=; .*Max-Age=0`));
      expect((await raw(privateMediaPathOf(closedPhotos[0]?.id ?? ""), { shareCookie })).status, shareCookie).toBe(404);
      expect((await raw(`/album/${privateAlbum.id}/`, { shareCookie })).status, shareCookie).toBe(404);
    }
  });

  test("the lists of shares and the allowlists are not served by any URL", async () => {
    // (Unlike a page that is not there, these are refused by name: json outside data/ is a 403.)
    for (const path of ["/shares.json", "/media.json", `/shares/${albumShare.id}/media.json`, "/../media.json", "/%2e%2e/shares.json"]) {
      for (const shareCookie of [albumShare.id, undefined]) {
        const response = await raw(path, shareCookie ? { shareCookie } : {});
        // 403 from the host's rules (json outside data/, dot segments), 404 from the gate; never the file.
        expect([403, 404], path).toContain(response.status);
        expect(response.body, path).not.toContain(albumShare.id);
      }
    }
  });
});
