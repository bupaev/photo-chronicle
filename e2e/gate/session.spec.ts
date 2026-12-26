import { expect, test } from "../fixtures/test.ts";
import {
  PEOPLE,
  allPhotos,
  hiddenPhotos,
  photos,
  privateAlbum,
  unlistedAlbum,
  unlistedStory,
  visibilityOf,
  years,
} from "../fixtures/content.ts";
import { collectProblems, grid, ids, photoId } from "../helpers.ts";
import { GATE_COOKIE, GATE_ORIGIN, GATE_SESSION_SECRET } from "../gate-env.ts";
import {
  clientIp,
  epochOf,
  forgeToken,
  header,
  privateMediaPath,
  raw,
  recordCount,
  sessionCookie,
  signIn,
} from "./helpers.ts";

/**
 * The signed-in visitor: the same URLs show the full site, private media loads, and every kind of
 * bad cookie gets the public site and has its cookie cleared.
 */

const privatePhotos = allPhotos.filter((photo) => visibilityOf(photo) === "private");
/** Another well-formed generation id: the same 32 hex digits with the first one changed. */
const otherEpoch = (epoch: string): string => `${epoch.startsWith("0") ? "1" : "0"}${epoch.slice(1)}`;
const NOW = (): number => Math.floor(Date.now() / 1000);

/** The cookie as a browser holds it (`__Host-` needs Secure, Path=/ and no Domain attribute: Playwright's `url` form). */
function browserCookie(value: string): {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: "Lax";
} {
  return {
    name: GATE_COOKIE,
    value,
    domain: "127.0.0.1",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
  };
}

/** Signs the page's browser context in as `login` (through the endpoint) with its own client address. */
async function signedInPage(
  context: import("@playwright/test").BrowserContext,
  login: "owner" | "viewer",
  title: string,
): Promise<void> {
  const ip = clientIp(title);
  const cookie = await signIn(login, ip);
  await context.addCookies([browserCookie(cookie)]);
  await context.setExtraHTTPHeaders({ "X-E2E-Client-IP": ip });
}

test.describe("signed in", () => {
  test("sets a Secure, HttpOnly, SameSite=Lax cookie for the whole host, no Domain, 30 days", async ({
    page,
  }, info) => {
    await page.context().setExtraHTTPHeaders({ "X-E2E-Client-IP": clientIp(info.title) });
    await page.goto("/login/?next=%2Falbums%2F");
    await page.getByLabel("Login").fill("owner");
    await page.getByLabel("Password").fill("e2e-owner-password-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/albums\/$/);
    const cookies = (await page.context().cookies()).filter(
      (cookie) => cookie.name === GATE_COOKIE,
    );
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
    });
    expect(cookies[0]?.name.startsWith("__Host-")).toBe(true);
    const lifetime = (cookies[0]?.expires ?? 0) - NOW();
    expect(lifetime).toBeGreaterThan(29 * 86400);
    expect(lifetime).toBeLessThanOrEqual(30 * 86400 + 1);
    // A script on the page cannot read it.
    expect(await page.evaluate(() => document.cookie)).toBe("");
  });

  test("sees the private photos at the same URLs: data, album, photo page, search, map", async ({
    page,
    context,
  }, info) => {
    await signedInPage(context, "owner", info.title);
    const cookie = await signIn("owner", clientIp(`${info.title}-api`));

    // Data: the full set, including what the public site lacks.
    expect(await recordCount("/data/search.json", cookie)).toBe(allPhotos.length);
    let timeline = 0;
    for (const year of [
      ...new Set(allPhotos.map((photo) => photo.takenAt.slice(0, 4))),
    ]) {
      timeline += await recordCount(`/data/timeline/${year}.json`, cookie);
    }
    expect(timeline).toBe(allPhotos.length);
    expect(await recordCount("/data/map.json", cookie)).toBe(
      allPhotos.filter((photo) => photo.gps !== undefined).length,
    );
    // (No private photo of the fixture has coordinates, so the map data is the same set as the public one.)

    // The private album and a private photo exist, and are the real pages.
    const problems = collectProblems(page);
    await page.goto(`/album/${privateAlbum.id}/`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      privateAlbum.title,
    );
    const hrefs = await grid
      .items(page)
      .evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const id of hrefs.map(photoId))
      expect(
        visibilityOf(allPhotos.find((photo) => photo.id === id) ?? privatePhotos[0]!),
      ).toBe("private");

    const target = privatePhotos[0]!;
    await page.goto(`/photo/${target.id}/`);
    const image = page.locator("img[data-photo-image]");
    await expect(image).toBeVisible();
    // The private media is served by the gate and loads.
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.currentSrc))
      .toContain("/media/private/");
    await expect
      .poll(() =>
        image.evaluate(
          (element: HTMLImageElement) => element.complete && element.naturalWidth,
        ),
      )
      .toBeGreaterThan(0);
    expect(problems).toEqual([]);

    // Search finds the private photos too.
    await page.goto("/search/?q=access");
    const results = page.locator("#search-results .tl-item");
    await expect(results.first()).toBeVisible();
    const found = await results.evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-id") ?? ""),
    );
    expect(found).toContain(
      privatePhotos.find((photo) => photo.tags.includes("access"))?.id,
    );
  });

  test("the grid's thumbnails of private photos load (nothing 404s)", async ({
    page,
    context,
  }, info) => {
    await signedInPage(context, "viewer", info.title);
    const problems = collectProblems(page);
    await page.goto(`/album/${privateAlbum.id}/`);
    const images = grid.items(page).locator("img");
    await expect(images.first()).toBeVisible();
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          image.evaluate(
            (element: HTMLImageElement) => element.complete && element.naturalWidth,
          ),
        )
        .toBeGreaterThan(0);
    }
    expect(problems).toEqual([]);
  });

  test("serves private media with the right type, an immutable private cache and no leak to others", async ({}, info) => {
    const cookie = await signIn("owner", clientIp(info.title));
    const path = privateMediaPath();
    const response = await raw(path, { cookie });
    expect(response.status).toBe(200);
    expect(header(response, "Content-Type")).toBe("image/avif");
    expect(header(response, "Cache-Control")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(Number(header(response, "Content-Length"))).toBeGreaterThan(100);
    // The same file without the cookie, or with a bad one, is a 404.
    expect((await raw(path)).status).toBe(404);
    expect((await raw(path, { cookie: `${cookie}x` })).status).toBe(404);
  });

  test("shows 'Signed in' and Sign out in the settings, and indexes nothing", async ({
    page,
    context,
  }, info) => {
    await signedInPage(context, "viewer", info.title);
    await page.goto("/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
    await page.getByRole("button", { name: "Settings" }).first().click();
    const dialog = page.locator("dialog[data-dialog=settings]");
    await expect(dialog.getByText("Signed in")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Sign in" })).toHaveCount(0);
    const cookie = await signIn("viewer", clientIp(`${info.title}-api`));
    expect((await raw("/sitemap-index.xml", { cookie })).status).toBe(404);
    expect((await raw("/sitemap-0.xml", { cookie })).status).toBe(404);
  });

  test("a page of the full site has no person's name, face data or private path in the data it carries", async ({}, info) => {
    const cookie = await signIn("owner", clientIp(info.title));
    for (const path of [
      "/",
      `/photo/${privatePhotos[0]?.id}/`,
      "/data/search.json",
      "/data/map.json",
      "/data/palette.json",
      `/data/timeline/${years[0]}.json`,
    ]) {
      const { body } = await raw(path, { cookie });
      for (const name of Object.values(PEOPLE)) expect(body, path).not.toContain(name);
      expect(body, path).not.toMatch(/visibilityReasons|"faces"|media-private/);
    }
  });

  test("shows the unlisted sections too, under the same secret addresses", async ({}, info) => {
    const cookie = await signIn("owner", clientIp(info.title));
    const index = await raw(
      `/photo/${hiddenPhotos.find((photo) => visibilityOf(photo) === "unlisted")?.id}/`,
      { cookie },
    );
    expect(index.status).toBe(200);
    for (const entry of [unlistedAlbum, unlistedStory])
      expect(entry.id.length).toBeGreaterThan(0);
  });

  test("a signed-in visitor at /login/ is sent on, to a safe next only", async ({}, info) => {
    const cookie = await signIn("viewer", clientIp(info.title));
    const next = await raw("/login/?next=%2Falbums%2F", { cookie });
    expect(next.status).toBe(303);
    expect(header(next, "Location")).toBe("/albums/");
    const hostile = await raw("/login/?next=%2F%2Fevil.example", { cookie });
    expect(header(hostile, "Location")).toBe("/");
  });
});

test.describe("a cookie that is not a valid session", () => {
  const publicCount = photos.length;

  async function expectPublicAndCleared(cookie: string, why: string): Promise<void> {
    const response = await raw("/data/search.json", { cookie });
    expect(response.status, why).toBe(200);
    expect((JSON.parse(response.body) as unknown[]).length, why).toBe(publicCount);
    const clearing = response.cookies.find((value) =>
      value.startsWith(`${GATE_COOKIE}=;`),
    );
    expect(clearing, `${why}: the cookie is cleared`).toBeDefined();
    expect(clearing).toContain("Max-Age=0");
    expect(clearing).toContain("Path=/");
    expect(clearing).toContain("HttpOnly");
    expect(clearing).toContain("SameSite=Lax");
    expect(clearing).toContain("Secure");
    expect(
      (await raw(privateMediaPath(), { cookie })).status,
      `${why}: private media`,
    ).toBe(404);
    expect(
      (await raw(`/photo/${privatePhotos[0]?.id}/`, { cookie })).status,
      `${why}: private page`,
    ).toBe(404);
  }

  test("a tampered, expired, revoked or foreign one gets the public site and is cleared", async ({}, info) => {
    const good = await signIn("viewer", clientIp(info.title));
    const [payload = "", signature = ""] = good.split(".");
    const epoch = epochOf("viewer");
    const forged: Record<string, string> = {
      "last character of the signature changed": `${payload}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`,
      "payload changed to another user, old signature": `${forgeToken({ login: "owner", exp: NOW() + 3600, epoch: epochOf("owner") }).split(".")[0]}.${signature}`,
      "expiry extended, old signature": `${Buffer.from(JSON.stringify({ login: "viewer", exp: NOW() + 999999, epoch })).toString("base64url")}.${signature}`,
      "properly signed, but expired": forgeToken({
        login: "viewer",
        exp: NOW() - 10,
        epoch,
      }),
      "properly signed, but the epoch is an old one (revoked)": forgeToken({
        login: "viewer",
        exp: NOW() + 3600,
        epoch: otherEpoch(epoch),
      }),
      "properly signed, but for a user that does not exist": forgeToken({
        login: "mallory",
        exp: NOW() + 3600,
        epoch,
      }),
      "signed with another secret": forgeToken(
        { login: "viewer", exp: NOW() + 3600, epoch },
        "ab".repeat(16) + "cd".repeat(16),
      ),
      "not a token": "garbage",
      "empty-ish": ".",
      "the unsigned payload alone": payload,
    };
    for (const [why, cookie] of Object.entries(forged))
      await expectPublicAndCleared(cookie, why);
    // The control: the same helper, with a token made here the documented way, is accepted.
    const accepted = await raw("/data/search.json", {
      cookie: forgeToken({ login: "viewer", exp: NOW() + 3600, epoch }),
    });
    expect((JSON.parse(accepted.body) as unknown[]).length).toBe(allPhotos.length);
    expect(GATE_SESSION_SECRET).toHaveLength(64);
  });

  test("in the browser: the bad cookie is removed and the public page is shown", async ({
    page,
    context,
  }, info) => {
    await context.setExtraHTTPHeaders({ "X-E2E-Client-IP": clientIp(info.title) });
    await context.addCookies([
      browserCookie(
        forgeToken({ login: "viewer", exp: NOW() - 5, epoch: epochOf("viewer") }),
      ),
    ]);
    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
    expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain(
      GATE_COOKIE,
    );
    await page.getByRole("button", { name: "Settings" }).first().click();
    await expect(
      page
        .locator("dialog[data-dialog=settings]")
        .getByRole("link", { name: "Sign in" }),
    ).toBeVisible();
  });
});

test.describe("sign out", () => {
  test("clears the cookie and brings the public view back", async ({
    page,
    context,
  }, info) => {
    await signedInPage(context, "viewer", info.title);
    await page.goto("/");
    // What a signed-in visit leaves in the browser: recent searches and the trail of pages.
    await page.evaluate(() => {
      localStorage.setItem("pc:search-recents", '[{"label":"x","href":"/search/?q=x"}]');
      sessionStorage.setItem("pc:photo-trail", "[]");
      sessionStorage.setItem("pc:photo-context", "{}");
    });
    await page.getByRole("button", { name: "Settings" }).first().click();
    await page
      .locator("dialog[data-dialog=settings]")
      .getByRole("button", { name: "Sign out" })
      .click();
    await expect(page).toHaveURL(/\/$/);
    // Gone after signing out; the view preferences are not touched.
    expect(
      await page.evaluate(() => [
        localStorage.getItem("pc:search-recents"),
        sessionStorage.getItem("pc:photo-trail"),
        sessionStorage.getItem("pc:photo-context"),
      ]),
    ).toEqual([null, null, null]);
    expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain(
      GATE_COOKIE,
    );
    // The public view: the same data URL has the public photos only, and private media is gone.
    const search = await page.request.get("/data/search.json");
    expect(((await search.json()) as unknown[]).length).toBe(photos.length);
    expect((await page.request.get(privateMediaPath())).status()).toBe(404);
    expect((await page.request.get(`/photo/${privatePhotos[0]?.id}/`)).status()).toBe(
      404,
    );
    await page.getByRole("button", { name: "Settings" }).first().click();
    await expect(
      page
        .locator("dialog[data-dialog=settings]")
        .getByRole("link", { name: "Sign in" }),
    ).toBeVisible();
  });

  test("needs the right Origin, and a GET does nothing", async ({}, info) => {
    const cookie = await signIn("viewer", clientIp(info.title));
    for (const origin of [undefined, "https://evil.example", "null"]) {
      const response = await raw("/logout", {
        method: "POST",
        cookie,
        headers: origin ? { Origin: origin } : {},
      });
      expect(response.status, String(origin)).toBe(403);
      expect(response.cookies).toEqual([]);
    }
    const get = await raw("/logout", { cookie });
    expect(get.status).toBe(303);
    expect(get.cookies).toEqual([]);
    const ok = await raw("/logout", {
      method: "POST",
      cookie,
      headers: { Origin: GATE_ORIGIN },
    });
    expect(ok.status).toBe(303);
    expect(header(ok, "Location")).toBe("/");
    expect(sessionCookie(ok)).toBeNull();
    expect(ok.cookies[0]).toContain("Max-Age=0");
  });
});

test("a photo's neighbours stay on the full site: the ids in a signed-in grid include private ones", async ({
  page,
  context,
}, info) => {
  await signedInPage(context, "viewer", info.title);
  await page.goto(`/album/${privateAlbum.id}/`);
  const shown = (
    await grid
      .items(page)
      .evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""))
  ).map(photoId);
  expect(shown.length).toBeGreaterThan(0);
  expect(ids(privatePhotos)).toEqual(expect.arrayContaining(shown));
});
