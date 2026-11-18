import { expect, test } from "../fixtures/test.ts";
import {
  allPhotos,
  hiddenPhotos,
  photos,
  privateAlbum,
  visibilityOf,
  PEOPLE,
} from "../fixtures/content.ts";
import { header, privateMediaPath, raw, recordCount } from "./helpers.ts";

/**
 * The gate, seen by someone who is not signed in: the public site, and nothing private anywhere,
 * including the one URL the gate itself answers for them (`/media/private/`).
 */

const privateIds = allPhotos
  .filter((photo) => visibilityOf(photo) === "private")
  .map((photo) => photo.id);

test.describe("anonymous visitor", () => {
  test("gets the public site: the data has the public photos only", async () => {
    expect(await recordCount("/data/search.json")).toBe(photos.length);
    const all = (await raw("/data/search.json")).body;
    for (const photo of hiddenPhotos) expect(all).not.toContain(photo.id);
    expect(await recordCount("/data/search.json")).toBeLessThan(allPhotos.length);
  });

  test("gets 404 for every private page and for the private album", async () => {
    for (const id of privateIds)
      expect((await raw(`/photo/${id}/`)).status, id).toBe(404);
    expect((await raw(`/album/${privateAlbum.id}/`)).status).toBe(404);
  });

  test("gets 404, and a body that says nothing, for private media", async () => {
    const path = privateMediaPath();
    const response = await raw(path);
    expect(response.status).toBe(404);
    expect(response.body).toBe("Not found\n");
    expect(header(response, "Content-Type")).toContain("text/plain");
    // Not 401 or 403: nothing tells that the file exists. Same answer for a file that does not.
    expect((await raw("/media/private/2025/nothing-here.avif")).status).toBe(404);
    expect((await raw(path.replace("/media/private/", "/media/private//"))).status).toBe(
      404,
    );
  });

  test("gets no Set-Cookie from the public pages and no session from a visit", async () => {
    const response = await raw("/");
    expect(response.status).toBe(200);
    expect(response.cookies).toEqual([]);
  });

  test("sees a Sign in link in the settings, and nothing of an account", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Settings" }).first().click();
    const dialog = page.locator("ui-dialog[data-settings-dialog] ui-dialog-content");
    await expect(dialog.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login/",
    );
    await expect(dialog.getByText("Signed in")).toHaveCount(0);
    // Only in the settings: the rail has no sign-in entry.
    await expect(
      page.locator(".rail").getByRole("link", { name: "Sign in" }),
    ).toHaveCount(0);
  });

  test("never sees a person's name or a private path in any page of the public site", async () => {
    for (const path of [
      "/",
      "/albums/",
      "/search/",
      "/map/",
      "/data/map.json",
      "/data/palette.json",
    ]) {
      const { body } = await raw(path);
      for (const name of Object.values(PEOPLE)) expect(body, path).not.toContain(name);
      expect(body, path).not.toMatch(/media\/private|media-private|visibilityReasons/);
    }
  });
});
