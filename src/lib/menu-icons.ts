import { svgElement } from "@/lib/icons";

/**
 * Menu illustrations: the drawings of the navigation rail and the bottom bar. They follow the
 * hand-drawn line icons on paulbu.com: one line weight, slightly irregular geometry, a few small
 * details (photo sun and peaks, sprocket holes, two roads). They are drawn on a 48 unit grid with a
 * 1.5 unit stroke (about 1.2 px at the rail's 40 px, 0.9 px at the bar's 30 px; the paulbu.com icons
 * are about 2.8 % of their size), every element with that one stroke: no dash patterns or
 * transforms. Only `currentColor`, so themes apply. The current section's drawing gets a second
 * `<svg>` under its lines, with the areas to fill: apart, so that the lines can cast a shadow on it.
 * The 24 px UI icons (toolbar, palette, dialogs) stay in `icons.ts`.
 */
const MENU_ICON_VIEWBOX = 48;
const MENU_ICON_STROKE = 1.5;

const menuIconPaths = {
  search:
    '<circle cx="20" cy="20" r="14.5"/><path d="M30.6 30.8 42.7 42.9a2.3 2.3 0 0 1 0 3.2l-.6.6a2.3 2.3 0 0 1-3.2 0L26.8 34.6"/><circle cx="25.4" cy="14.4" r="2"/><path d="M10 27 15 20.5 19 25 22.4 21 29 27"/><path d="M10.6 11.4A12 12 0 0 1 16.4 8"/>',
  timeline:
    '<path d="M37.2 3.8L7.6 8.2Q9.9 24.2 10.3 42.3L40.3 41.7Q39.9 21.8 37.2 3.8z"/><path d="M14.4 11.7Q14.2 10.5 15.5 10.3L30.2 8.3Q31.5 8.2 31.7 9.4L32.8 19.5Q32.9 20.9 31.6 21L16.8 22.3Q15.5 22.4 15.4 21.1zM15.9 27.2Q15.8 25.9 17.1 25.8L31.9 24.7Q33.2 24.6 33.3 26L33.8 36.6Q33.9 38 32.6 38L17.8 38.5Q16.5 38.5 16.5 37.2z"/><path d="M12.2 11.8L10.4 12M33.8 9L35.6 8.7M13.1 20.1L11.3 20.3M34.8 18L36.6 17.8M13.8 28.7L12 28.8M35.6 27.3L37.4 27.2M14.3 37.6L12.5 37.7M36.1 36.8L37.9 36.8"/><path d="M15.3 19.7 20.6 14.6 24.2 17.5 26.2 15.4 32.7 18.5"/><circle cx="24.8" cy="30.0" r="2.1"/><path d="M20.6 38.4Q20.6 34.4 25 34.2Q29.4 34 29.8 38.1"/>',
  albums:
    '<path d="M5.6 38.4V10.8Q5.6 9 7.4 9H10.3Q11.4 9 12 9.9L13.5 12"/><path d="M15.4 20.6 13.4 13.6Q13 12.2 14.4 11.8L33.2 6.4Q34.6 6 35 7.4L38.8 20.6"/><circle cx="30.2" cy="12.5" r="2.7"/><path d="M17.6 20.6 21.7 15.5 26.2 18.4 27.9 16.5 35.5 20.6"/><path d="M9.8 22.2Q10.2 20.6 11.8 20.6H41.2Q42.8 20.6 42.5 22.2L38.9 38.4Q38.6 40 37 40H7.2Q5.6 40 5.6 38.4z"/>',
  stories:
    '<path d="M9.6 5.4Q24 5 38.4 5.6Q40.2 5.6 40.2 7.4V40.4Q40.2 42.2 38.4 42.2Q24 42.6 9.6 42.2Q7.8 42.2 7.8 40.4V7.2Q7.8 5.4 9.6 5.4z"/><rect x="11.6" y="9.8" width="14.6" height="12.2" rx="1.2"/><rect x="21.8" y="25.8" width="14.6" height="12.2" rx="1.2"/><path d="M11.6 19.5 16 14.7 19.3 18.1 21.5 16.2 26.2 19.9"/><circle cx="29.1" cy="30.2" r="2.1"/><path d="M24.5 38Q24.7 34.3 29.1 34.3Q33.5 34.3 33.7 38"/><path d="M30 11.4H36.4M30 16H36.4M30 20.6H34M11.6 27.4H18M11.6 32H18M11.6 36.6H15.6"/>',
  tags: '<path d="M5.9 23.1 20.4 8.4Q21.5 7.3 23 7.3L36.3 6.9Q38.3 6.9 38.3 8.9L38 22.2Q38 23.7 36.9 24.8L22.4 39.2Q20.8 40.6 19.3 39.1L6 26Q4.5 24.6 5.9 23.1z"/><circle cx="31.4" cy="14" r="2.7"/><path d="M38.3 9.1 41.3 9Q43.3 9 43.3 11L43 24.3Q43 25.8 41.9 26.9L27.4 41.3Q25.8 42.7 24.3 41.2L22.3 39.3"/><path d="M13.2 24.7 21.8 16.2M17.7 29 27.2 19.7"/>',
  map: '<path d="M18.4 26.4H10.6Q9.6 26.4 9.2 27.4L4.6 40.6Q4.2 42 5.6 42H42.4Q43.8 42 43.4 40.6L38.8 27.4Q38.4 26.4 37.4 26.4H29.6"/><path d="M6.9 34.2Q20.6 35 26.6 42M21.5 37.9Q28.4 33.2 40.2 30.6"/><path d="M24 32.2C24 32.2 16.6 20.1 16.6 13.4a7.4 7.4 0 0 1 14.8 0C31.4 20.1 24 32.2 24 32.2z"/><circle cx="24" cy="13.4" r="2.8"/>',
  settings:
    '<path d="M4.6 8.4v5.6M4.6 11.6Q14 10.4 26.4 11.2M37.6 11.2Q41 11 43.4 11.4M43.4 8.4v5.6"/><circle cx="32" cy="11.2" r="5.2"/><circle cx="32" cy="11.2" r="1"/><path d="M4.6 21.6v5.6M4.6 24.4Q7 24.2 10.6 24.4M21.4 24.4Q33 23.6 43.4 24.4M43.4 21.6v5.6"/><circle cx="16" cy="24.4" r="5.2"/><circle cx="16" cy="24.4" r="1"/><path d="M4.6 34.6v5.6M4.6 37.4Q14 36.6 22.4 37.4M33.6 37.4Q38 37 43.4 37.6M43.4 34.6v5.6"/><circle cx="28" cy="37.4" r="5.2"/><circle cx="28" cy="37.4" r="1"/>',
} as const;

export type MenuIconName = keyof typeof menuIconPaths;

const FILM_FRAMES =
  "M14.4 11.7Q14.2 10.5 15.5 10.3L30.2 8.3Q31.5 8.2 31.7 9.4L32.8 19.5Q32.9 20.9 31.6 21L16.8 22.3Q15.5 22.4 15.4 21.1zM15.9 27.2Q15.8 25.9 17.1 25.8L31.9 24.7Q33.2 24.6 33.3 26L33.8 36.6Q33.9 38 32.6 38L17.8 38.5Q16.5 38.5 16.5 37.2z";
const PAGE_PHOTOS = "M11.6 9.8V22H26.2V9.8zM21.8 25.8V38H36.4V25.8z";

/**
 * The filled areas of a drawing in two tones: solid gold for its body and for what the pictures
 * show, a soft one for what lies behind (the sky of a photo, the second tag, the land under the
 * pin). Holes stay empty. Settings is no section.
 */
const menuIconFills: Readonly<
  Record<Exclude<MenuIconName, "settings">, { solid: string; soft: string }>
> = {
  search: {
    solid:
      "M8 28.2 10 27 15 20.5 19 25 22.4 21 29 27 31 29.5A14.5 14.5 0 0 1 8 28.2zM25.4 12.4a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
    soft: "M20 5.5a14.5 14.5 0 1 0 0 29 14.5 14.5 0 0 0 0-29z",
  },
  timeline: {
    solid: `M37.2 3.8L7.6 8.2Q9.9 24.2 10.3 42.3L40.3 41.7Q39.9 21.8 37.2 3.8z${FILM_FRAMES}M15.3 19.7 20.6 14.6 24.2 17.5 26.2 15.4 32.7 18.5L32.8 19.5Q32.9 20.9 31.6 21L16.8 22.3Q15.5 22.4 15.4 21.1zM24.8 27.9a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2zM20.6 38.4Q20.6 34.4 25 34.2Q29.4 34 29.8 38.1z`,
    soft: FILM_FRAMES,
  },
  albums: {
    solid:
      "M5.6 38.4V10.8Q5.6 9 7.4 9H10.3Q11.4 9 12 9.9L13.5 12 13.4 13.6 15.4 20.6H11.8Q10.2 20.6 9.8 22.2zM9.8 22.2Q10.2 20.6 11.8 20.6H41.2Q42.8 20.6 42.5 22.2L38.9 38.4Q38.6 40 37 40H7.2Q5.6 40 5.6 38.4zM30.2 9.8a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zM17.6 20.6 21.7 15.5 26.2 18.4 27.9 16.5 35.5 20.6z",
    soft: "M15.4 20.6 13.4 13.6Q13 12.2 14.4 11.8L33.2 6.4Q34.6 6 35 7.4L38.8 20.6z",
  },
  stories: {
    solid: `M9.6 5.4Q24 5 38.4 5.6Q40.2 5.6 40.2 7.4V40.4Q40.2 42.2 38.4 42.2Q24 42.6 9.6 42.2Q7.8 42.2 7.8 40.4V7.2Q7.8 5.4 9.6 5.4z${PAGE_PHOTOS}M11.6 19.5 16 14.7 19.3 18.1 21.5 16.2 26.2 19.9V20.8Q26.2 22 25 22H12.8Q11.6 22 11.6 20.8zM29.1 28.1a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2zM24.5 38Q24.7 34.3 29.1 34.3Q33.5 34.3 33.7 38z`,
    soft: PAGE_PHOTOS,
  },
  tags: {
    solid:
      "M5.9 23.1 20.4 8.4Q21.5 7.3 23 7.3L36.3 6.9Q38.3 6.9 38.3 8.9L38 22.2Q38 23.7 36.9 24.8L22.4 39.2Q20.8 40.6 19.3 39.1L6 26Q4.5 24.6 5.9 23.1zM31.4 11.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z",
    soft: "M38.3 9.1 41.3 9Q43.3 9 43.3 11L43 24.3Q43 25.8 41.9 26.9L27.4 41.3Q25.8 42.7 24.3 41.2L22.3 39.3 36.9 24.8Q38 23.7 38 22.2z",
  },
  map: {
    solid:
      "M24 32.2C24 32.2 16.6 20.1 16.6 13.4a7.4 7.4 0 0 1 14.8 0C31.4 20.1 24 32.2 24 32.2zM24 10.6a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z",
    soft: "M20.7 26.4H10.6Q9.6 26.4 9.2 27.4L4.6 40.6Q4.2 42 5.6 42H42.4Q43.8 42 43.4 40.6L38.8 27.4Q38.4 26.4 37.4 26.4H27.3Q25.9 29.1 24 32.2 22.1 29.1 20.7 26.4z",
  },
};

/** The `<svg>` of a menu illustration; `attrs` are escaped and come first (see `svgElement`). */
export function menuIconSvg(
  name: MenuIconName,
  size: number,
  attrs: Readonly<Record<string, string>> = {},
): string {
  return svgElement(
    menuIconPaths[name],
    size,
    MENU_ICON_VIEWBOX,
    MENU_ICON_STROKE,
    attrs,
  );
}

/** The filled areas of a menu illustration, to lie under its lines; empty for one without any. */
export function menuIconFillSvg(name: MenuIconName, size: number): string {
  if (name === "settings") return "";
  const { solid, soft } = menuIconFills[name];
  return (
    `<svg class="icon-fill" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${MENU_ICON_VIEWBOX} ${MENU_ICON_VIEWBOX}" fill="currentColor" ` +
    `aria-hidden="true" focusable="false"><path class="icon-fill-soft" d="${soft}"/>` +
    `<path fill-rule="evenodd" d="${solid}"/></svg>`
  );
}
