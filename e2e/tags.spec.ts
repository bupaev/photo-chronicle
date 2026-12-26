import type { Page } from "@playwright/test";
import { COVER, photos, timelineOrder } from "./fixtures/content.ts";
import { expect, test } from "./fixtures/test.ts";
import { arrivedAt, grid, ids, paletteShortcut, photoId } from "./helpers";

const names = [...new Set(photos.flatMap((photo) => photo.tags))].toSorted();
/** Ids of the photos with every one of the tags, newest first. */
const tagged = (...tags: string[]): string[] =>
  ids(timelineOrder().filter((photo) => tags.every((tag) => photo.tags.includes(tag))));
const shownIds = async (page: Page): Promise<string[]> =>
  (await grid.items(page).evaluateAll((items) => items.map((item) => item.getAttribute("href") ?? ""))).map(photoId);

const first = COVER.tag;
/** A tag that some, not all, photos with the first also have. */
const second = names.find((name) => tagged(first, name).length > 0 && tagged(first, name).length < tagged(first).length) ?? "";

test("the tags are cards half the size of the albums', each with its number of photos", async ({ page }) => {
  const width = async () => (await page.locator(".card").first().boundingBox())?.width ?? 0;
  const inRow = () =>
    page.locator(".cards").evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(" ").length);
  await page.goto("/albums/");
  const album = await width();
  expect(await inRow()).toBe(3);
  await page.goto("/tags/");
  expect(await inRow()).toBe(6);
  expect((await width()) / album).toBeCloseTo(0.5, 1);
  await expect(page.locator(".card")).toHaveText(names.map((name) => `${name} / ${tagged(name).length}`));
});

test("the cover is the photo that has the tag twice, else the newest one", async ({ page }) => {
  await page.goto("/tags/");
  const cover = (tag: string) => page.locator(`.card[href="/tag/${tag}/"] img`).getAttribute("src");
  const marked = await cover(first);
  const newest = await cover(second);
  const source = (id: string) => page.locator(`.tl-item[href*="/photo/${id}/"] img`).getAttribute("src");
  const markedId = photos.find((photo) => photo.n === COVER.n)?.id ?? "";
  expect(tagged(first)[0]).not.toBe(markedId);
  await page.goto(`/tag/${first}/`);
  expect(await source(markedId)).toBe(marked);
  await page.goto(`/tag/${second}/`);
  expect(await source(tagged(second)[0] ?? "")).toBe(newest);
});

test("a card opens the tag's photos; a photo steps through them and Back returns", async ({ page }) => {
  await page.goto("/tags/");
  await page.locator(`.card[href="/tag/${first}/"]`).click();
  await expect(page).toHaveURL(`/tag/${first}/`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(first);
  expect(await shownIds(page)).toEqual(tagged(first));

  await grid.items(page).first().click();
  await arrivedAt(page, new RegExp(`/photo/${tagged(first)[0]}/\\?in=tag:`));
  await expect(page.locator("[data-context-label]")).toHaveText(`${first} · 1 / ${tagged(first).length}`);
  await page.keyboard.press("ArrowRight");
  await arrivedAt(page, new RegExp(`/photo/${tagged(first)[1]}/\\?in=tag:`));
  await page.locator("[data-back]").click();
  await arrivedAt(page, new RegExp(`/tag/${first}/$`));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/tags/");
});

test("tags combine: from the tag's page to the results, and one by one there", async ({ page }) => {
  await page.goto(`/tag/${first}/`);
  await page.locator(".tag-link", { hasText: second }).click();
  await expect(page).toHaveURL(`/search/?tags=${first},${second}`);
  await expect(page.locator("#search-chips .chip")).toHaveText([`Tag: ${first}`, `Tag: ${second}`]);
  await expect.poll(() => shownIds(page)).toEqual(tagged(first, second));

  await page.goto(`/search/?tags=${first}`);
  await page.locator(".tag-link", { hasText: second }).click();
  await expect(page).toHaveURL(`/search/?tags=${first},${second}`);
  await expect.poll(() => shownIds(page)).toEqual(tagged(first, second));
  await page.goBack();
  await expect.poll(() => shownIds(page)).toEqual(tagged(first));
});

test("the first tags to combine with are shown, 10 or 5 on a phone, and a button shows all", async ({ page }) => {
  // Every photo with a generated id: the search with the most tags.
  await page.goto("/search/?q=fx");
  const links = page.locator(".tag-link");
  const shown = links.filter({ visible: true });
  await expect(shown).toHaveCount(10);
  const total = await links.count();
  expect(total).toBeGreaterThan(10);

  const list = page.locator(".tag-links");
  const label = page.locator(".tag-links-label");
  const top = async (of: typeof list) => (await of.boundingBox())?.y ?? -1;
  expect(Math.abs((await top(label)) - (await top(list)))).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: `Show all ${total}` }).click();
  await expect(shown).toHaveCount(total);
  await page.getByRole("button", { name: "Show fewer" }).click();
  await expect(shown).toHaveCount(10);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(shown).toHaveCount(5);
  await page.getByRole("button", { name: `Show all ${total}` }).click();
  await expect(shown).toHaveCount(total);

  // Between the two limits the button is for phones only.
  await page.goto("/tag/berlin/");
  await expect(shown).toHaveCount(5);
  await expect(page.locator("[data-tags-all]")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(shown).toHaveCount(await links.count());
  await expect(page.locator("[data-tags-all]")).toBeHidden();
});

test("the palette collects several tags before it searches", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press(await paletteShortcut(page));
  const palette = page.locator("dialog[data-dialog=palette]");
  const input = palette.getByRole("combobox");
  const chips = palette.locator("[data-chip]");
  await expect(palette.locator("[data-palette-message]")).toBeHidden();
  await expect(chips).toHaveCount(0);

  await input.fill(first);
  await palette.locator(`[data-value="tag:${first}"]`).click();
  await expect(chips).toHaveText([`Tag: ${first}`]);
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(palette.getByRole("option").first()).toHaveText(`Show ${tagged(first).length} photos`);

  // Once a tag is chosen, tags are what typing finds first.
  await input.fill(second);
  await page.keyboard.press("Enter");
  await expect(chips).toHaveText([`Tag: ${first}`, `Tag: ${second}`]);
  await page.keyboard.press("Backspace");
  await expect(chips).toHaveText([`Tag: ${first}`]);
  await palette.locator(`[data-value="tag:${second}"]`).click();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/search/?tags=${first},${second}`);
  await expect.poll(() => shownIds(page)).toEqual(tagged(first, second));
});

test("a tag's photo does not flash the timeline's neighbours while the tag loads", async ({ page }) => {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/data/context/tag/**", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/photo/${tagged(first)[0]}/?in=tag:${first}`);
  await expect(page.locator("html")).toHaveAttribute("data-context-pending", "");
  release();
  await expect(page.locator("html")).not.toHaveAttribute("data-context-pending", "");
  await expect(page.locator("[data-context-label]")).toContainText(first);
});
