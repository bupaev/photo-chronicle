import { svgElement } from "@/lib/icons";

/**
 * Menu illustrations: the drawings of the navigation rail and the bottom bar. They follow the
 * hand-drawn line icons on paulbu.com: one line weight, slightly irregular geometry, a few small
 * details (photo sun and peaks, sprocket holes, a dotted route). They are drawn on a 48 unit grid
 * with a 1.5 unit stroke (about 1.2 px at the rail's 40 px, 0.9 px at the bar's 28 px; the paulbu.com
 * icons are about 2.8 % of their size). Only `currentColor`, so themes and the active state apply.
 * The 24 px UI icons (toolbar, palette, dialogs) stay in `icons.ts`.
 */
const MENU_ICON_VIEWBOX = 48;
const MENU_ICON_STROKE = 1.5;

const menuIconPaths = {
  search:
    '<circle cx="20" cy="20" r="14.5"/><path d="M30.6 30.8 42.7 42.9a2.3 2.3 0 0 1 0 3.2l-.6.6a2.3 2.3 0 0 1-3.2 0L26.8 34.6"/><circle cx="25.4" cy="14.4" r="2"/><path d="M10 27 15 20.5 19 25 22.4 21 29 27"/><path d="M10.6 11.4A12 12 0 0 1 16.4 8"/>',
  timeline:
    '<g transform="rotate(-8 24 19)"><path d="M3.6 7.6Q24 6.6 44.4 7.6L44.8 29.6Q24 30.8 3.2 29.6z"/><path d="M7 13.6 17.6 13.4 17.8 23.6 7.2 23.8zM19.6 13.4 30.2 13.6 30 23.6 19.4 23.4zM32.2 13.6 41 13.4 41.2 23.4 32.4 23.6z"/><path d="M9 10.4v1.4M15.8 10.4v1.4M22.6 10.4v1.4M29.4 10.4v1.4M36.2 10.4v1.4M9 25.6v1.4M15.8 25.6v1.4M22.6 25.6v1.4M29.4 25.6v1.4M36.2 25.6v1.4"/></g><circle cx="9" cy="40.4" r="2.4"/><circle cx="24" cy="40.4" r="2.4"/><circle cx="39" cy="40.4" r="2.4"/><path d="M11.8 40.2H21M27 40.4H36.2"/>',
  albums:
    '<path d="M3 13.8L12.1 11M20.5 39.8L11.7 42.5M11.7 42.5L3 13.8M35.8 10.9L44.5 13.4M44.5 13.4L36.2 42.3M36.2 42.3L27.7 39.8"/><rect x="13" y="9" width="22" height="30" rx="1.8"/><path d="M16.4 12.4 31.6 12.2 31.8 27.4 16.2 27.6z"/><circle cx="26.6" cy="17" r="1.8"/><path d="M16.3 26.6 21.4 20.4 24.4 23.8 27 21.4 31.7 26.6"/><path d="M17 33.6Q21 32.6 26.4 33.4"/>',
  stories:
    '<path d="M24 13.4Q15.5 8 4.6 10.2L4.4 36.6Q15.4 34.6 24 40.2Q32.6 34.6 43.6 36.6L43.4 10.2Q32.5 8 24 13.4zM24 13.4V40.2"/><path d="M3 39.6Q14.6 37.4 24 43.4Q33.4 37.4 45 39.6"/><path d="M8.2 15.2 20.4 16.2 20.2 26.4 8.4 25.6z"/><circle cx="16.6" cy="19.2" r="1.3"/><path d="M8.6 25 13 21.2 15.6 23.2 17.6 21.6 20 24.4"/><path d="M8.4 30.2 19.6 31.2M8.6 34 15.6 34.6"/><path d="M28 15.6Q34.6 14.4 40 15.4M28 20.2Q34.6 19 40 20M28 24.8Q34.6 23.6 40 24.6M28 29.4Q34.6 28.2 40 29.2M28 34Q32 33.2 35 33.6"/>',
  map: '<path d="M4 14.5 15 11 33 15 44 11.5V37.5L33 41 15 37 4 40.5z"/><path d="M15 11.2V37M33 15.2V41"/><path d="M24 33.8C24 33.8 18.2 28 18.2 22.8a5.8 5.8 0 0 1 11.6 0C29.8 28 24 33.8 24 33.8z"/><circle cx="24" cy="22.6" r="2.1"/><path d="M7.6 34C9.4 28.6 13.4 27.6 16 31.2S20.4 36 22.2 34.4" stroke-width="2.2" stroke-dasharray="0 3.6"/><path d="M36 33.4 38.6 29.4 41 31.4" stroke-width="2.2" stroke-dasharray="0 3.6"/>',
  settings:
    '<path d="M4.6 8.4v5.6M4.6 11.6Q14 10.4 26.4 11.2M37.6 11.2Q41 11 43.4 11.4M43.4 8.4v5.6"/><circle cx="32" cy="11.2" r="5.2"/><circle cx="32" cy="11.2" r="1"/><path d="M4.6 21.6v5.6M4.6 24.4Q7 24.2 10.6 24.4M21.4 24.4Q33 23.6 43.4 24.4M43.4 21.6v5.6"/><circle cx="16" cy="24.4" r="5.2"/><circle cx="16" cy="24.4" r="1"/><path d="M4.6 34.6v5.6M4.6 37.4Q14 36.6 22.4 37.4M33.6 37.4Q38 37 43.4 37.6M43.4 34.6v5.6"/><circle cx="28" cy="37.4" r="5.2"/><circle cx="28" cy="37.4" r="1"/>',
  shortcuts:
    '<path d="M6.6 9.6Q24 8.6 41.4 9.6a3.4 3.4 0 0 1 3.4 3.4V35a3.4 3.4 0 0 1-3.4 3.4Q24 39.4 6.6 38.4A3.4 3.4 0 0 1 3.2 35V13a3.4 3.4 0 0 1 3.4-3.4z"/><rect x="6.6" y="14" width="7" height="6" rx="1.3"/><rect x="16" y="14" width="7" height="6" rx="1.3"/><rect x="25.4" y="14" width="7" height="6" rx="1.3"/><rect x="34.8" y="14" width="7" height="6" rx="1.3"/><rect x="11.3" y="22.6" width="7" height="6" rx="1.3"/><rect x="20.7" y="22.6" width="7" height="6" rx="1.3"/><rect x="30.1" y="22.6" width="7" height="6" rx="1.3"/><path d="M13.6 33.2 34.4 33.4"/>',
} as const;

export type MenuIconName = keyof typeof menuIconPaths;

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
