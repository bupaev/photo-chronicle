import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Download, Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { allPhotos, eventAlbum, notesStory, openAlbum, photoById, photosIn, publicClip, sectionPhotosIn, story, timelineOrder, visibilityOf } from "./fixtures/content.ts";
import { E2E_ENV } from "./env.ts";
import { downloadOnDisk, readZip, sizeLabel } from "./download-files.ts";
import { albumPath, ids, photoPath, storyPath } from "./helpers.ts";

/**
 * Downloads (docs/ui-spec.md, "Downloads"): the photo page's button saves the full JPEG, or the MP4 of a
 * video, under a clean name; the album and story pages' "Download all" builds one ZIP of what the page
 * shows, in the page's order. Chromium has `showSaveFilePicker` (the archive is streamed to the chosen
 * file) and the other browsers do not (the archive is collected and saved at the end): both are driven here,
 * the first with a fake picker that keeps what it is given.
 */

const photo = timelineOrder()[3] ?? photoById("fx-001");

const downloadAll = (page: Page) => page.getByRole("button", { name: "Download all" });
const label = (page: Page) => page.locator("[data-download-label]");
const status = (page: Page) => page.locator("[data-download-status]");

/** The ids of the photos a grid page shows, in order. */
async function gridIds(page: Page): Promise<string[]> {
  const hrefs = await page.locator("a.tl-item").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  return hrefs.map((href) => /\/photo\/([^/?]+)/.exec(href)?.[1] ?? "");
}

/** The ids of the photos of a story page, in the order of its text, each once. */
async function storyIds(page: Page): Promise<string[]> {
  const hrefs = await page.locator(".story a[href*='/photo/']").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  return [...new Set(hrefs.map((href) => /\/photo\/([^/?]+)/.exec(href)?.[1] ?? ""))];
}

async function savedZip(download: Download): Promise<Buffer> {
  const path = await download.path();
  return readFileSync(path);
}

/** A picker that behaves like the browser's: it remembers the options and every byte written to the file. */
async function fakePicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const saved: { options: unknown; chunks: number[][]; closed: boolean; aborted: boolean }[] = [];
    Object.assign(window, { __saved: saved });
    Object.assign(window, {
      showSaveFilePicker: (options: unknown) => {
        const file = { options, chunks: [] as number[][], closed: false, aborted: false };
        saved.push(file);
        return Promise.resolve({
          createWritable: () =>
            Promise.resolve({
              write: (chunk: Uint8Array) => {
                file.chunks.push(Array.from(chunk));
                return Promise.resolve();
              },
              close: () => {
                file.closed = true;
                return Promise.resolve();
              },
              abort: () => {
                file.aborted = true;
                return Promise.resolve();
              },
            }),
        });
      },
    });
  });
}

/** Without a picker, as in Safari and Firefox. */
async function noPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showSaveFilePicker");
  });
}

type Saved = { options: { suggestedName: string }; bytes: number[]; closed: boolean; aborted: boolean };

async function pickedFile(page: Page): Promise<Saved> {
  return page.evaluate(() => {
    const saved = (window as unknown as { __saved: { options: { suggestedName: string }; chunks: number[][]; closed: boolean; aborted: boolean }[] }).__saved;
    const file = saved[0];
    if (!file) throw new Error("the picker was not asked");
    return { options: file.options, bytes: file.chunks.flat(), closed: file.closed, aborted: file.aborted };
  });
}

/** Holds every request for a full-size JPEG until `release()`; counts how many are open at once. */
async function holdDownloads(page: Page): Promise<{ release: () => void; open: () => number; peak: () => number; requested: () => number }> {
  let open = 0;
  let peak = 0;
  let requested = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/media/**/*.full.*.jpg", async (route) => {
    requested += 1;
    open += 1;
    peak = Math.max(peak, open);
    await gate;
    try {
      await route.fulfill({ response: await route.fetch() });
    } catch {
      // The visitor cancelled while the request was held.
    }
    open -= 1;
  });
  return { release, open: () => open, peak: () => peak, requested: () => requested };
}

function expectArchive(zip: Buffer, folder: string, expected: readonly string[]): void {
  const files = readZip(zip);
  const width = Math.max(2, String(expected.length).length);
  expect(files.map((file) => file.name)).toEqual(
    expected.map((id, index) => `${folder}/${String(index + 1).padStart(width, "0")}-${id}.${downloadOnDisk(id).extension}`),
  );
  for (const [index, file] of files.entries()) {
    expect(file.data.equals(downloadOnDisk(expected[index] ?? "").bytes), file.name).toBe(true);
  }
}

test.describe("the photo page's Download button", () => {
  test("saves the full JPEG as <id>.jpg, and its name says the size", async ({ page }) => {
    const file = downloadOnDisk(photo.id);
    await page.goto(photoPath(photo.id));
    const button = page.getByRole("link", { name: `Download JPEG, ${sizeLabel(file.bytes.length)}` });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("href", file.url);
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(download.suggestedFilename()).toBe(`${photo.id}.jpg`);
    expect(readFileSync(await download.path()).equals(file.bytes)).toBe(true);
  });

  test("saves a video's MP4 as <id>.mp4", async ({ page }) => {
    const file = downloadOnDisk(publicClip.id);
    expect(file.kind).toBe("video");
    await page.goto(photoPath(publicClip.id));
    const button = page.getByRole("link", { name: `Download video, ${sizeLabel(file.bytes.length)}` });
    await expect(button).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(download.suggestedFilename()).toBe(`${publicClip.id}.mp4`);
    expect(readFileSync(await download.path()).equals(file.bytes)).toBe(true);
  });

  test("sits between zoom and copy link in the toolbar, with the same size as them", async ({ page }) => {
    await page.goto(photoPath(photo.id));
    const order = await page.locator("[data-photo-controls] .tool").evaluateAll((tools) =>
      tools.filter((tool) => getComputedStyle(tool).display !== "none").map((tool) => tool.getAttribute("aria-label") ?? ""),
    );
    const names = order.map((name) => name.replace(/,.*$/, "").replace(/ \(.*\)$/, ""));
    expect(names.indexOf("Download JPEG")).toBe(names.indexOf("Zoom") + 1);
    expect(names.indexOf("Copy link")).toBe(names.indexOf("Download JPEG") + 1);
    const download = await page.getByRole("link", { name: /^Download JPEG/ }).boundingBox();
    const copy = await page.getByRole("button", { name: "Copy link" }).boundingBox();
    expect(download?.width).toBe(copy?.width);
    expect(download?.height).toBe(copy?.height);
  });
});

test.describe("Download all, without a file picker (Safari, Firefox)", () => {
  test.beforeEach(async ({ page }) => noPicker(page));

  test("an album: one ZIP of the visible photos in the page's order, in a folder named after the album", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const visible = await gridIds(page);
    expect(visible).toEqual(ids(photosIn(eventAlbum.folder)));
    const button = downloadAll(page);
    await expect(button).toHaveAttribute("title", /^\d+ files, /);
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    expect(download.suggestedFilename()).toBe(`${eventAlbum.id}.zip`);
    expectArchive(await savedZip(download), eventAlbum.id, visible);
    await expect(status(page)).toHaveText(/^Done · \d+ files, /);
    await expect(label(page)).toHaveText("Download all");
  });

  test("a story: the photos of its text, each once, in order", async ({ page }) => {
    await page.goto(storyPath(story));
    const visible = await storyIds(page);
    expect(visible.length).toBeGreaterThan(1);
    const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
    expect(download.suggestedFilename()).toBe(`${story.id}.zip`);
    expectArchive(await savedZip(download), story.id, visible);
  });

  test("a public album's page does not offer what only the signed-in see", async ({ page }) => {
    await page.goto(albumPath(openAlbum));
    expect(await gridIds(page)).toEqual(ids(photosIn("open")));
    const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
    const names = readZip(await savedZip(download)).map((file) => file.name);
    expect(names).toHaveLength(photosIn("open").length);
    expect(names.join()).not.toContain("fx-119");
  });

  test("an unlisted album's section has its own button and its own photos", async ({ page, request }) => {
    // A section's slug is secret and its link is on no page: the slugs are read from the files the build wrote.
    const slugs = readdirSync(join(E2E_ENV.CHRONICLE_DIST_DIR, "data", "downloads", "u")).map((name) => name.replace(/\.json$/, ""));
    expect(slugs.length).toBeGreaterThan(0);
    let found = 0;
    for (const slug of slugs) {
      const data = await request.get(`/data/downloads/u/${slug}.json`);
      expect(data.status()).toBe(200);
      const file = (await data.json()) as { name: string; items: [string, string, number][] };
      const folder = file.name.includes("hidden") ? "hidden" : file.name.includes("quiet") ? "quiet" : undefined;
      if (folder === undefined) continue;
      found += 1;
      expect(file.items.map(([id]) => id)).toEqual(ids(sectionPhotosIn(folder)));
      await page.goto(`/u/${slug}/`);
      const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
      expect(download.suggestedFilename()).toBe(`${file.name}.zip`);
      expect(readZip(await savedZip(download)).map((entry) => entry.data.length)).toEqual(
        file.items.map(([, , bytes]) => bytes),
      );
    }
    expect(found).toBe(2);
  });

  test("shows the progress, at most three files at a time, and finishes", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const total = (await gridIds(page)).length;
    const held = await holdDownloads(page);
    await downloadAll(page).click();
    await expect(label(page)).toHaveText(new RegExp(`^Downloading 0 of ${total} · `));
    await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect.poll(() => held.open()).toBe(3);
    const [download] = await Promise.all([page.waitForEvent("download"), Promise.resolve(held.release())]);
    expect(held.peak()).toBe(3);
    expect(held.requested()).toBe(total);
    expect(readZip(await savedZip(download))).toHaveLength(total);
  });

  test("Cancel stops the download and nothing is saved", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const held = await holdDownloads(page);
    let saved = false;
    page.on("download", () => {
      saved = true;
    });
    await downloadAll(page).click();
    await expect.poll(() => held.open()).toBe(3);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(status(page)).toHaveText("Download cancelled");
    await expect(label(page)).toHaveText("Download all");
    await expect(page.getByRole("button", { name: "Cancel" })).toBeHidden();
    await expect(downloadAll(page)).toBeEnabled();
    held.release();
    // No further file was asked for after the cancel, and nothing was saved.
    await expect.poll(() => held.open()).toBe(0);
    expect(held.requested()).toBe(3);
    expect(saved).toBe(false);
    // It can be started again.
    await page.unroute("**/media/**/*.full.*.jpg");
    const [download] = await Promise.all([page.waitForEvent("download"), downloadAll(page).click()]);
    expect(readZip(await savedZip(download)).length).toBeGreaterThan(0);
  });

  test("a file that cannot be had stops the archive and says which", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const visible = await gridIds(page);
    const second = downloadOnDisk(visible[1] ?? "");
    await page.route(`**${second.url}`, (route) => route.fulfill({ status: 404, body: "gone" }));
    let saved = false;
    page.on("download", () => {
      saved = true;
    });
    await downloadAll(page).click();
    await expect(status(page)).toHaveText(`Could not download 02-${visible[1]}.jpg`);
    await expect(label(page)).toHaveText("Download all");
    expect(saved).toBe(false);
  });

  test("a failed list of files says so", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    await page.route("**/data/downloads/**", (route) => route.fulfill({ status: 500, body: "no" }));
    await downloadAll(page).click();
    await expect(status(page)).toHaveText("Could not get the list of files");
    await expect(label(page)).toHaveText("Download all");
  });

  test("asks first above 500 MB, showing the total, and starts only when told to", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const visible = await gridIds(page);
    await page.route("**/data/downloads/album/*.json", async (route) => {
      const file = (await (await route.fetch()).json()) as { items: [string, string, number][] };
      const first = file.items[0];
      if (first) first[2] = 700_000_000;
      await route.fulfill({ json: file });
    });
    let mediaRequests = 0;
    page.on("request", (request) => {
      if (/\.full\.[0-9a-f]{8}\.jpg$/.test(request.url())) mediaRequests += 1;
    });
    await downloadAll(page).click();
    await expect(status(page)).toHaveText(new RegExp(`^${visible.length} files, 700(\\.\\d)? MB\\. Download\\?$`));
    await expect(label(page)).toHaveText("Download");
    expect(mediaRequests).toBe(0);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(label(page)).toHaveText("Download all");
    expect(mediaRequests).toBe(0);
    await downloadAll(page).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download", exact: true }).click()]);
    expect(readZip(await savedZip(download))).toHaveLength(visible.length);
  });
});

test.describe("Download all, with a file picker (Chromium)", () => {
  test.beforeEach(async ({ page }) => fakePicker(page));

  test("writes the archive to the chosen file as the bytes arrive, named after the album", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const visible = await gridIds(page);
    await downloadAll(page).click();
    await expect(status(page)).toHaveText(/^Done · /);
    const file = await pickedFile(page);
    expect(file.options.suggestedName).toBe(`${eventAlbum.id}.zip`);
    expect(file.closed).toBe(true);
    expect(file.aborted).toBe(false);
    expectArchive(Buffer.from(file.bytes), eventAlbum.id, visible);
  });

  test("Cancel discards the file", async ({ page }) => {
    await page.goto(albumPath(eventAlbum));
    const held = await holdDownloads(page);
    await downloadAll(page).click();
    await expect.poll(() => held.open()).toBe(3);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(status(page)).toHaveText("Download cancelled");
    const file = await pickedFile(page);
    expect(file.aborted).toBe(true);
    expect(file.closed).toBe(false);
    held.release();
  });

  test("a visitor who closes the picker is left as they were", async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, {
        showSaveFilePicker: () => Promise.reject(new DOMException("The user aborted a request.", "AbortError")),
      });
    });
    await page.goto(albumPath(eventAlbum));
    await downloadAll(page).click();
    await expect(label(page)).toHaveText("Download all");
    await expect(downloadAll(page)).toBeEnabled();
    await expect(page.getByRole("button", { name: "Cancel" })).toBeHidden();
  });
});

test.describe("the public data files", () => {
  /** What a list names: id, path and size of each file. */
  type List = { name: string; items: [string, string, number][] };

  test("a public album's list has its public photos only, with the files' own paths and sizes", async ({ request }) => {
    const album = (await (await request.get(`/data/downloads/album/${openAlbum.id}.json`)).json()) as List;
    expect(album.name).toBe(openAlbum.id);
    expect(album.items.map(([id]) => id)).toEqual(ids(photosIn("open")));
    const body = JSON.stringify(album);
    expect(body).not.toContain("private/");
    for (const photo of allPhotos.filter((entry) => entry.folder === "open" && visibilityOf(entry) !== "public")) {
      expect(body).not.toContain(photo.id);
    }
    for (const [id, path, bytes] of album.items) {
      expect(path).toBe(downloadOnDisk(id).path);
      expect(bytes).toBe(downloadOnDisk(id).bytes.length);
    }
  });

  test("a public story's list leaves out its private photo", async ({ request }) => {
    const list = (await (await request.get(`/data/downloads/story/${notesStory.id}.json`)).json()) as List;
    const hidden = allPhotos.filter((entry) => entry.folder === "notes" && visibilityOf(entry) !== "public");
    expect(hidden.length).toBeGreaterThan(0);
    expect(list.items.map(([id]) => id)).toEqual(ids(photosIn("notes")));
    expect(JSON.stringify(list)).not.toContain("private/");
    for (const photo of hidden) expect(JSON.stringify(list)).not.toContain(photo.id);
  });

  test("a private album has no list at all", async ({ request }) => {
    expect((await request.get("/data/downloads/album/closed-circle-2025-07-20.json")).status()).toBe(404);
  });
});
