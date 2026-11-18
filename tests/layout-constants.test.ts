import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_GAP_INDEX, GAP_BASES, gridGap } from "../src/lib/grid/gap";
import { GRID_COLUMNS } from "../src/lib/grid/sizes";
import {
  COMPACT_QUERY,
  CONTENT_PADDING,
  GRID_MAX_WIDTH,
  MOBILE_QUERY,
  RAIL_WIDTH,
  STORY_MAX_WIDTH,
} from "../src/lib/layout";
import { PHOTO_LAYOUT } from "../src/lib/photo/sizes";
import { ZOOM_EASE_MS } from "../src/lib/photo/zoom";

/**
 * Numbers that TypeScript needs (`sizes` attributes, media queries) and that the styles also
 * write. Where the two could not be one, this reads the style sources and fails when they differ.
 */

const SRC = join(import.meta.dirname, "../src");
const read = (path: string): string => readFileSync(join(SRC, path), "utf8");
const numbers = (text: string, pattern: RegExp): number[] =>
  [...text.matchAll(pattern)].map((match) => Number(match[1]));

const variables = read("styles/variables.scss");
const tokens = read("styles/tokens.scss");
const timeline = read("styles/timeline.scss");
const photoPage = read("components/photo/photo-page.astro");
const toolbar = read("components/photo/photo-toolbar.astro");

/** The declarations of the first rule that starts with `selector`. */
function rule(text: string, selector: string): string {
  const start = text.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return text.slice(start, text.indexOf("\n}", start));
}

describe("breakpoints", () => {
  it("has media queries one pixel below the SCSS breakpoints", () => {
    const [md] = numbers(variables, /\$breakpoint-md:\s*(\d+)px/g);
    const [xl] = numbers(variables, /\$breakpoint-xl:\s*(\d+)px/g);
    expect(MOBILE_QUERY).toBe(`(max-width: ${(md ?? 0) - 1}px)`);
    expect(COMPACT_QUERY).toBe(`(max-width: ${(xl ?? 0) - 1}px)`);
  });
});

describe("rail and content widths", () => {
  it("has the rail widths of the tokens", () => {
    const widths = numbers(tokens, /--rail-width:\s*(\d+)px/g).filter((width) => width > 0);
    expect(new Set(widths)).toEqual(
      new Set([RAIL_WIDTH.full.compact, RAIL_WIDTH.full.wide, RAIL_WIDTH.compact.compact]),
    );
    expect(RAIL_WIDTH.compact.wide).toBe(RAIL_WIDTH.compact.compact);
  });

  it("has the content column of the tokens", () => {
    const [max] = numbers(tokens, /--content-max-width:\s*(\d+)px/g);
    expect(numbers(tokens, /--content-padding:\s*(\d+)px/g)).toContain(CONTENT_PADDING);
    expect(GRID_MAX_WIDTH).toBe((max ?? 0) - 2 * CONTENT_PADDING);
  });

  it("has the story column of the story page", () => {
    expect(numbers(read("components/collection/story-page.astro"), /max-width:\s*(\d+)px/g)).toContain(
      STORY_MAX_WIDTH,
    );
  });
});

describe("photo page", () => {
  const { PANEL_WIDTH, ARROWS_WIDTH, DESKTOP_CHROME_HEIGHT, MOBILE_CHROME_HEIGHT } = PHOTO_LAYOUT;
  const page = rule(photoPage, ".page");
  const [toolbarDesktop, toolbarMobile] = numbers(page, /--toolbar-h:\s*(\d+)px/g);
  const [stripDesktop, stripMobile] = numbers(page, /--strip-h:\s*(\d+)px/g);
  const [bottomBar] = numbers(tokens, /--bottom-bar-height:\s*calc\((\d+)px/g);

  it("has the panel width of the page", () => {
    expect(numbers(photoPage, /flex:\s*0 0 (\d+)px/g)).toContain(PANEL_WIDTH);
  });

  it("has the stage padding as the arrow columns", () => {
    const [side] = numbers(rule(photoPage, "  .stage"), /padding:\s*0 (\d+)px/g);
    expect(2 * (side ?? 0)).toBe(ARROWS_WIDTH);
  });

  it("has the toolbar, filmstrip and bottom bar heights as the chrome", () => {
    const [bottomPadding] = numbers(rule(photoPage, "  .stage"), /padding:\s*0 \d+px (\d+)px/g);
    expect((toolbarDesktop ?? 0) + (stripDesktop ?? 0) + (bottomPadding ?? 0)).toBe(
      DESKTOP_CHROME_HEIGHT,
    );
    expect((toolbarMobile ?? 0) + (stripMobile ?? 0) + (bottomBar ?? 0)).toBe(
      MOBILE_CHROME_HEIGHT,
    );
    expect(toolbar).toContain("var(--toolbar-h)");
  });
});

describe("grid", () => {
  const columns = (selector: string): number[] => numbers(rule(timeline, selector), /--n:\s*(\d+)/g);

  it("has the columns per breakpoint of grid/sizes.ts (wide, mobile, compact in the styles)", () => {
    const { medium, small } = GRID_COLUMNS;
    expect(columns(".tl-root")).toEqual([medium.wide, medium.mobile, medium.compact]);
    expect(columns('[data-grid-scale="small"] .tl-root')).toEqual([
      small.wide,
      small.mobile,
      small.compact,
    ]);
  });

  it("has the spacing positions and the default of grid/gap.ts", () => {
    const bases = GAP_BASES.map((_, index) => {
      const [base] = numbers(rule(timeline, `[data-grid-gap="${index}"]`), /--gap-base:\s*(\d+)px/g);
      return base;
    });
    expect(bases).toEqual([...GAP_BASES]);
    const [fallback] = numbers(rule(timeline, ":root"), /--gap-base:\s*(\d+)px/g);
    expect(fallback).toBe(GAP_BASES[DEFAULT_GAP_INDEX]);
  });

  it("has the gap multipliers per scale and breakpoint of grid/gap.ts", () => {
    const base = GAP_BASES[DEFAULT_GAP_INDEX];
    const multiplier = (text: string): number[] => numbers(text, /\* (\d+)\)/g);
    const medium = rule(timeline, ".tl-root");
    const large = rule(timeline, '[data-grid-scale="large"] .tl-root');
    expect(multiplier(medium)[0]).toBe(gridGap(DEFAULT_GAP_INDEX, "medium", "wide") / base);
    expect(multiplier(large)).toEqual([
      gridGap(DEFAULT_GAP_INDEX, "large", "wide") / base,
      gridGap(DEFAULT_GAP_INDEX, "large", "mobile") / base,
    ]);
    // A phone caps the base for small and medium.
    expect(medium).toContain("min(var(--gap-base), 8px)");
    expect(gridGap(GAP_BASES.length - 1, "medium", "mobile")).toBe(8);
  });
});

describe("zoom", () => {
  it("has the easing duration of the photo's transition", () => {
    expect(numbers(read("components/photo/photo-image.astro"), /transform (\d+)ms/g)).toContain(
      ZOOM_EASE_MS,
    );
  });
});
