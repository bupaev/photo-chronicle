import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, photosIn } from "./fixtures/content.ts";
import { albumPath, grid, ids } from "./helpers";

const photos = ids(photosIn(eventAlbum.folder));
const path = (index: number) => `/photo/${photos[index]}/?in=album:${eventAlbum.id}`;

/** Marks the document: a real navigation would lose the mark. */
const mark = (page: Page) =>
  page.evaluate(() => document.documentElement.setAttribute("data-e2e-mark", ""));
const sameDocument = (page: Page) =>
  expect(page.locator("html")).toHaveAttribute("data-e2e-mark", "");

async function shows(page: Page, index: number): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`/photo/${photos[index]}/`));
  await expect(page.locator(".page")).toHaveCount(1);
  await expect(page.locator(".page")).toHaveAttribute("data-photo-id", photos[index] ?? "");
  await expect(page.locator("[data-context-label]")).toContainText(`${index + 1} / ${photos.length}`);
  await expect(page.locator("[data-filmstrip] ul:visible [aria-current]")).toHaveCount(1);
}

const last = photos.length - 1;

/** Keeps the page of a photo on its way until the returned function is called. */
async function holdPage(page: Page, index: number): Promise<() => void> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/photo/${photos[index]}/**`, async (route) => {
    if (route.request().resourceType() === "fetch") await released;
    await route.continue();
  });
  return release;
}

test("steps between photos stay in one document and ask for the album's list once", async ({
  page,
}) => {
  let lists = 0;
  page.on("request", (request) => {
    if (request.url().includes("/data/context/")) lists += 1;
  });
  await page.goto(path(1));
  await shows(page, 1);
  await mark(page);
  const title = await page.title();

  await page.locator("a[rel=next]").click();
  await shows(page, 2);
  expect(await page.title()).not.toBe(title);
  await expect(page.locator("[data-step-status]")).toHaveText(
    (await page.locator("h1").textContent()) ?? "",
  );
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    new RegExp(`/photo/${photos[2]}/$`),
  );
  await page.keyboard.press("ArrowRight");
  await shows(page, 3);
  await grid.filmstripLinks(page).first().click();
  await expect(page).not.toHaveURL(new RegExp(`/photo/${photos[3]}/`));
  await sameDocument(page);
  expect(lists).toBe(1);
});

test("Back and Forward go through the photos, and the Back link to the album", async ({ page }) => {
  await page.goto(albumPath(eventAlbum));
  await grid.items(page).nth(1).click();
  await shows(page, 1);
  await mark(page);
  await page.locator("a[rel=next]").click();
  await shows(page, 2);
  await page.locator("a[rel=next]").click();
  await shows(page, 3);

  await page.goBack();
  await shows(page, 2);
  await page.goForward();
  await shows(page, 3);
  await sameDocument(page);

  const entries = await page.evaluate(() => history.length);
  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(new RegExp(`${albumPath(eventAlbum)}$`));
  // Through history, not a new entry.
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("Back pressed while the next photo is still on its way leads to the album", async ({ page }) => {
  await page.goto(albumPath(eventAlbum));
  await grid.items(page).nth(1).click();
  await shows(page, 1);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("a[rel=next]")?.click();
    document.querySelector<HTMLElement>("[data-back]")?.click();
  });
  await expect(page).toHaveURL(new RegExp(`${albumPath(eventAlbum)}$`));
});

for (const { name, keys, from, held, to } of [
  { name: "forward", keys: ["ArrowRight", "ArrowRight"], from: 1, held: 2, to: 3 },
  { name: "back", keys: ["ArrowLeft", "ArrowLeft"], from: 3, held: 2, to: 1 },
  { name: "past the last photo", keys: ["ArrowRight", "ArrowRight"], from: last, held: 0, to: 1 },
  { name: "past the first photo", keys: ["ArrowLeft", "ArrowLeft"], from: 0, held: last, to: last - 1 },
  { name: "three times", keys: ["ArrowRight", "ArrowRight", "ArrowRight"], from: 0, held: 1, to: 3 },
  { name: "there and back", keys: ["ArrowRight", "ArrowLeft"], from: 1, held: 2, to: 1 },
]) {
  test(`arrows pressed while the next photo is still on its way all count: ${name}`, async ({ page }) => {
    const release = await holdPage(page, held);
    await page.goto(path(from));
    await shows(page, from);
    await mark(page);
    const entries = await page.evaluate(() => history.length);

    for (const key of keys) await page.keyboard.press(key);
    await expect(page).toHaveURL(new RegExp(`/photo/${photos[held]}/`));
    // The photo on screen stays until the next one is ready.
    await expect(page.locator(".page")).toHaveAttribute("data-photo-id", photos[from] ?? "");
    release();
    await shows(page, to);
    expect(await page.evaluate(() => history.length)).toBe(entries + keys.length);

    // Every press is an entry of its own.
    await page.goBack();
    await shows(page, keys.length === 3 ? 2 : held);
    await sameDocument(page);
  });
}

test("a held arrow key does not run ahead of the photos", async ({ page }) => {
  const release = await holdPage(page, 2);
  await page.goto(path(1));
  await shows(page, 1);
  const entries = await page.evaluate(() => history.length);
  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  release();
  await shows(page, 2);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
});

test("a double click on an arrow is two steps, and Back still leads to the album", async ({ page }) => {
  const release = await holdPage(page, 2);
  await page.goto(albumPath(eventAlbum));
  await grid.items(page).nth(1).click();
  await shows(page, 1);
  await page.locator("a[rel=next]").dblclick();
  release();
  await shows(page, 3);
  const entries = await page.evaluate(() => history.length);
  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(new RegExp(`${albumPath(eventAlbum)}$`));
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("a step taken again after the browser's Back keeps the way to the album", async ({ page }) => {
  const release = await holdPage(page, 2);
  await page.goto(albumPath(eventAlbum));
  await grid.items(page).nth(1).click();
  await shows(page, 1);
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(`/photo/${photos[2]}/`));
  await page.goBack();
  await shows(page, 1);
  await page.keyboard.press("ArrowRight");
  release();
  await shows(page, 2);
  const entries = await page.evaluate(() => history.length);
  await page.locator("[data-back]").click();
  await expect(page).toHaveURL(new RegExp(`${albumPath(eventAlbum)}$`));
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("the controls of a photo that was stepped to work, once each", async ({ page }) => {
  await page.goto(path(1));
  await shows(page, 1);
  await page.locator("a[rel=next]").click();
  await shows(page, 2);
  const html = page.locator("html");
  await page.keyboard.press("z");
  await expect(html).toHaveAttribute("data-zoomed", "");
  await page.keyboard.press("Escape");
  await expect(html).not.toHaveAttribute("data-zoomed", "");
  const info = page.locator("button[data-preference=infoPanel]").first();
  await info.click();
  await expect(html).toHaveAttribute("data-info-panel", "open");
  await expect(info).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("i");
  await expect(html).toHaveAttribute("data-info-panel", "closed");
});

test("a page that cannot be fetched is opened the ordinary way", async ({ page }) => {
  await page.route("**/photo/**", async (route) => {
    if (route.request().resourceType() === "fetch") await route.abort();
    else await route.continue();
  });
  await page.goto(path(1));
  await shows(page, 1);
  await mark(page);
  await page.locator("a[rel=next]").click();
  await shows(page, 2);
  await expect(page.locator("html")).not.toHaveAttribute("data-e2e-mark", "");
});
