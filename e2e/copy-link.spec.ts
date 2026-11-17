import { expect, test } from "./fixtures/test.ts";
import { eventAlbum, story, timelineOrder } from "./fixtures/content.ts";
import { albumPath, photoPath, storyPath } from "./helpers";

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
});

const clipboard = (page: import("@playwright/test").Page) =>
  page.evaluate(() => navigator.clipboard.readText());

test("the album page copies its canonical link and says so", async ({ page }) => {
  await page.goto(albumPath(eventAlbum));
  const button = page.getByRole("button", { name: "Copy link" });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator("[data-copy-status]")).toHaveText("Link copied");
  expect(new URL(await clipboard(page)).pathname).toBe(albumPath(eventAlbum));
  await expect(page.locator("[data-copy-status]")).toBeEmpty({ timeout: 6000 });
});

test("the story page copies its link from the pinned heading and the button fades out with it", async ({
  page,
}) => {
  await page.goto(storyPath(story));
  const button = page.getByRole("button", { name: "Copy link" });
  // Clickable while the heading veil is showing (the veil lets pointer events through).
  await button.click();
  await expect(page.locator("[data-copy-status]")).toHaveText("Link copied");
  expect(new URL(await clipboard(page)).pathname).toBe(storyPath(story));
  // Scrolled past the fade, the pinned heading and its button are gone (not reachable either).
  await page.evaluate(() => window.scrollTo(0, window.innerHeight));
  await expect(button).toBeHidden();
});

test("a refused clipboard gives a quiet failure message", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
  });
  await page.goto(albumPath(eventAlbum));
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.locator("[data-copy-status]")).toHaveText("Could not copy");
});

test("the photo page's button still works with the shared script", async ({ page }) => {
  await page.goto(photoPath(timelineOrder()[3]?.id ?? ""));
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.locator("[data-copy-status]")).toHaveText("Link copied");
  expect(new URL(await clipboard(page)).pathname).toBe(photoPath(timelineOrder()[3]?.id ?? ""));
});
