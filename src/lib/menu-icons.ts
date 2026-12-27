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
    '<path d="M34.2 3.7 8.5 8.1Q14.1 25 13.5 44.3L39.4 42.1Q39.7 21.1 34.2 3.7z"/><path d="M28.4 9.2Q28.1 7.9 26.9 8.2L17.8 10.7Q16.5 11 16.8 12.3L18 16.9Q18.3 18.2 19.6 17.9L28.8 16Q30 15.7 29.7 14.4zM31 20.9Q30.8 19.6 29.5 19.9L20.3 21.5Q19 21.7 19.2 23L19.8 27.5Q19.9 28.8 21.2 28.7L30.6 27.9Q31.9 27.7 31.7 26.4zM32.2 33Q32.2 31.7 30.9 31.8L21.5 32.3Q20.2 32.4 20.2 33.7L20.4 38.6Q20.4 39.9 21.7 39.8L31.1 39.7Q32.4 39.7 32.4 38.4z"/><path d="M32.2 7l-1.4.4M13.9 11.9l-1.4.4M33.8 13.2l-1.4.3M15.3 17.5l-1.4.3M35.1 19.7l-1.4.2M16.3 22.9l-1.4.2M36 26.3l-1.4.1M17.1 28.2l-1.4.1M36.4 32.9l-1.4.1M17.5 33.8l-1.4.1M36.6 39.3h-1.4M17.6 39.5h-1.4"/><path d="M31.7 26.1 27 23.2 24.6 25.5 22.6 24.6 19.7 27"/>',
  albums:
    '<path d="M5.6 38.4V10.8Q5.6 9 7.4 9h4.9q1.1 0 1.7.9l1.5 2.1h1.1"/><path d="M17.5 20.6 16.5 11.6Q16.4 10.3 17.7 10.1l20.2-2.1q1.3-.1 1.4 1.1L40.6 20.6"/><circle cx="34" cy="12.9" r="2.5"/><path d="M19.8 20.6 24.8 14.2 28.4 18.2 30.2 16.8 34.6 20.6"/><path d="M9.8 22.2Q10.2 20.6 11.8 20.6H41.2Q42.8 20.6 42.5 22.2L38.9 38.4Q38.6 40 37 40H7.2Q5.6 40 6 38.4z"/>',
  stories:
    '<path d="M9.6 5.4Q24 5 38.4 5.6Q40.2 5.6 40.2 7.4V40.4Q40.2 42.2 38.4 42.2Q24 42.6 9.6 42.2Q7.8 42.2 7.8 40.4V7.2Q7.8 5.4 9.6 5.4z"/><rect x="12" y="10.4" width="13.4" height="11.6" rx="1.2"/><path d="M12 20 16.6 15.6 19.4 18.4 21.2 16.8 25.4 20.4"/><circle cx="21.8" cy="13.8" r="1.1"/><path d="M29.4 11.6H36.2M29.4 16.2H36.2M29.4 20.8H33.6M12 27.2H36.2M12 32.2H36.2M12 37.2H28.4"/>',
  tags:
    '<path d="M5.9 23.1 20.4 8.4Q21.5 7.3 23 7.3L36.3 6.9Q38.3 6.9 38.3 8.9L38 22.2Q38 23.7 36.9 24.8L22.4 39.2Q20.8 40.6 19.3 39.1L6 26Q4.5 24.6 5.9 23.1z"/><circle cx="31.4" cy="14" r="2.7"/><path d="M42.7 12.8 42.9 25.6Q42.9 27.1 41.8 28.2L27.4 42.6"/><path d="M13.2 24.7 21.8 16.2M17.7 29 27.2 19.7"/>',
  map: '<path d="M18.4 26.4H10.6Q9.6 26.4 9.2 27.4L4.6 40.6Q4.2 42 5.6 42H42.4Q43.8 42 43.4 40.6L38.8 27.4Q38.4 26.4 37.4 26.4H29.6"/><path d="M6.9 34.2Q20.6 35 26.6 42M21.5 37.9Q28.4 33.2 40.2 30.6"/><path d="M24 32.2C24 32.2 16.6 20.1 16.6 13.4a7.4 7.4 0 0 1 14.8 0C31.4 20.1 24 32.2 24 32.2z"/><circle cx="24" cy="13.4" r="2.8"/>',
  settings:
    '<path d="M4.6 8.4v5.6M4.6 11.6Q14 10.4 26.4 11.2M37.6 11.2Q41 11 43.4 11.4M43.4 8.4v5.6"/><circle cx="32" cy="11.2" r="5.2"/><circle cx="32" cy="11.2" r="1"/><path d="M4.6 21.6v5.6M4.6 24.4Q7 24.2 10.6 24.4M21.4 24.4Q33 23.6 43.4 24.4M43.4 21.6v5.6"/><circle cx="16" cy="24.4" r="5.2"/><circle cx="16" cy="24.4" r="1"/><path d="M4.6 34.6v5.6M4.6 37.4Q14 36.6 22.4 37.4M33.6 37.4Q38 37 43.4 37.6M43.4 34.6v5.6"/><circle cx="28" cy="37.4" r="5.2"/><circle cx="28" cy="37.4" r="1"/>',
} as const;

export type MenuIconName = keyof typeof menuIconPaths;

/**
 * The filled areas of a drawing; the photos in it (but for the sun of Albums) and the holes stay
 * empty. Settings is no section.
 */
const menuIconFills: Readonly<Record<Exclude<MenuIconName, "settings">, string>> = {
  search: "M20 5.5a14.5 14.5 0 1 0 0 29 14.5 14.5 0 0 0 0-29z",
  timeline:
    "M34.2 3.7 8.5 8.1Q14.1 25 13.5 44.3L39.4 42.1Q39.7 21.1 34.2 3.7zM28.4 9.2Q28.1 7.9 26.9 8.2L17.8 10.7Q16.5 11 16.8 12.3L18 16.9Q18.3 18.2 19.6 17.9L28.8 16Q30 15.7 29.7 14.4zM31 20.9Q30.8 19.6 29.5 19.9L20.3 21.5Q19 21.7 19.2 23L19.8 27.5Q19.9 28.8 21.2 28.7L30.6 27.9Q31.9 27.7 31.7 26.4zM32.2 33Q32.2 31.7 30.9 31.8L21.5 32.3Q20.2 32.4 20.2 33.7L20.4 38.6Q20.4 39.9 21.7 39.8L31.1 39.7Q32.4 39.7 32.4 38.4z",
  albums:
    "M5.6 38.4V10.8Q5.6 9 7.4 9h4.9q1.1 0 1.7.9l1.5 2.1h1.1L17.5 20.6H41.2Q42.8 20.6 42.5 22.2L38.9 38.4Q38.6 40 37 40H7.2Q5.6 40 5.6 38.4zM34 10.4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  stories:
    "M9.6 5.4Q24 5 38.4 5.6Q40.2 5.6 40.2 7.4V40.4Q40.2 42.2 38.4 42.2Q24 42.6 9.6 42.2Q7.8 42.2 7.8 40.4V7.2Q7.8 5.4 9.6 5.4zM12 10.4V22H25.4V10.4z",
  tags: "M5.9 23.1 20.4 8.4Q21.5 7.3 23 7.3L36.3 6.9Q38.3 6.9 38.3 8.9L38 22.2Q38 23.7 36.9 24.8L22.4 39.2Q20.8 40.6 19.3 39.1L6 26Q4.5 24.6 5.9 23.1zM31.4 11.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z",
  map: "M19.6 26.4H10.6Q9.6 26.4 9.2 27.4L4.6 40.6Q4.2 42 5.6 42H42.4Q43.8 42 43.4 40.6L38.8 27.4Q38.4 26.4 37.4 26.4H28.4C30.2 22.6 31.4 17.6 31.4 13.4a7.4 7.4 0 0 0-14.8 0C16.6 17.6 17.8 22.6 19.6 26.4zM24 10.6a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z",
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
  return (
    `<svg class="icon-fill" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${MENU_ICON_VIEWBOX} ${MENU_ICON_VIEWBOX}" fill="currentColor" ` +
    `aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="${menuIconFills[name]}"/></svg>`
  );
}
