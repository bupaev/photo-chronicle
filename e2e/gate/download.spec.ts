import { readFileSync } from "node:fs";
import type { Download, Page } from "@playwright/test";
import { expect, test } from "../fixtures/test.ts";
import { allPhotos, notesStory, openAlbum, privateAlbum, photosIn, visibilityOf } from "../fixtures/content.ts";
import { downloadOnDisk, readZip, sizeLabel } from "../download-files.ts";
import { GATE_SHARES } from "../gate-env.ts";
import { ids } from "../helpers.ts";
import { asSession, raw } from "./helpers.ts";

/**
 * Downloads behind the login gate: the page's own fetches carry the session cookie, so a signed-in
 * visitor's "Download all" and Download button reach the private files, a share's guest gets the files
 * of the shared item and an anonymous visitor's list holds the public ones only (`e2e/download.spec.ts`
 * covers the public site).
 */

const oldestFirst = (a: { takenAt: string; id: string }, b: { takenAt: string; id: string }) =>
  a.takenAt.localeCompare(b.takenAt) || a.id.localeCompare(b.id);

/** Every photo of a folder, private ones too, oldest first: what a signed-in visitor's album page shows. */
const folderPhotos = (folder: "open" | "closed" | "notes") =>
  allPhotos.filter((photo) => photo.folder === folder).sort(oldestFirst);

const downloadAll = (page: Page) => page.getByRole("button", { name: "Download all" });

async function zipOf(download: Download): Promise<ReturnType<typeof readZip>> {
  return readZip(readFileSync(await download.path()));
}

async function gridIds(page: Page): Promise<string[]> {
  const hrefs = await page.locator("a.tl-item").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  return hrefs.map((href) => /\/photo\/([^/?]+)/.exec(href)?.[1] ?? "");
}

test.beforeEach(async ({ page }) => {
  // The archive is collected and saved through a link: what a download looks like in Safari and Firefox.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showSaveFilePicker");
  });
});

test.describe("signed in", () => {
  test("Download all of a public album also holds its private photos, in the page's order", async ({ page, context }, info) => {
    await asSession(context, info.title);
    await page.goto(`/album/${openAlbum.id}/`);
    const visible = await gridIds(page);
    expect(visible).toEqual(ids(folderPhotos("open")));
    expect(visible.length).toBeGreaterThan(photosIn("open").length);
    const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
    expect(download.suggestedFilename()).toBe(`${openAlbum.id}.zip`);
    const files = await zipOf(download);
    expect(files.map((file) => file.name)).toEqual(visible.map((id, index) => `${openAlbum.id}/${String(index + 1).padStart(2, "0")}-${id}.jpg`));
    for (const [index, file] of files.entries()) {
      expect(file.data.equals(downloadOnDisk(visible[index] ?? "").bytes), file.name).toBe(true);
    }
    const privateOnes = folderPhotos("open").filter((photo) => visibilityOf(photo) === "private");
    expect(privateOnes.length).toBeGreaterThan(0);
    expect(files.some((file) => file.name.includes(privateOnes[0]?.id ?? "?"))).toBe(true);
  });

  test("a private photo's Download button saves its file from the private folder", async ({ page, context }, info) => {
    await asSession(context, info.title);
    const photo = folderPhotos("closed")[0];
    if (!photo) throw new Error("the fixture has no private album");
    const file = downloadOnDisk(photo.id);
    expect(file.url).toContain("/media/private/");
    await page.goto(`/photo/${photo.id}/`);
    const button = page.getByRole("link", { name: `Download JPEG, ${sizeLabel(file.bytes.length)}` });
    await expect(button).toHaveAttribute("href", file.url);
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(download.suggestedFilename()).toBe(`${photo.id}.jpg`);
    expect(readFileSync(await download.path()).equals(file.bytes)).toBe(true);
  });
});

test.describe("a guest of a share", () => {
  test("Download all of the shared private album has its photos", async ({ page }) => {
    const share = GATE_SHARES.find((entry) => entry.name === "album");
    await page.goto(`/s/${share?.id}`);
    await expect(page).toHaveURL(new RegExp(`/album/${privateAlbum.id}/`));
    const visible = await gridIds(page);
    expect(visible).toEqual(ids(folderPhotos("closed")));
    const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
    const files = await zipOf(download);
    expect(files).toHaveLength(visible.length);
    for (const [index, file] of files.entries()) {
      expect(file.data.equals(downloadOnDisk(visible[index] ?? "").bytes), file.name).toBe(true);
    }
  });

  test("Download all of a shared public story brings its private photo too", async ({ page }) => {
    const share = GATE_SHARES.find((entry) => entry.name === "story");
    await page.goto(`/s/${share?.id}`);
    await expect(page).toHaveURL(new RegExp(`/story/${notesStory.id}/`));
    const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
    const names = (await zipOf(download)).map((file) => file.name);
    const hidden = folderPhotos("notes").filter((photo) => visibilityOf(photo) === "private");
    expect(hidden.length).toBeGreaterThan(0);
    for (const photo of hidden) expect(names.some((name) => name.includes(photo.id))).toBe(true);
    expect(names).toHaveLength(folderPhotos("notes").length);
  });
});

test.describe("anonymous", () => {
  test("the public album's list names no private file, and a private album has none", async () => {
    const list = await raw(`/data/downloads/album/${openAlbum.id}.json`);
    expect(list.status).toBe(200);
    expect(list.body).not.toContain("private/");
    expect((JSON.parse(list.body) as { items: string[][] }).items.map(([id]) => id)).toEqual(ids(photosIn("open")));
    const closed = await raw(`/data/downloads/album/${privateAlbum.id}.json`);
    expect(closed.status).not.toBe(200);
    expect(closed.body).not.toContain("private/");
  });
});
