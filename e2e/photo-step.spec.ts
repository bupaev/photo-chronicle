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
