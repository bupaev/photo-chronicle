import { escapeHtml } from "@/lib/html";

/**
 * Line icons on a 24 px grid, 2 px stroke, round joins. Every UI icon lives here (the navigation's
 * illustrations are in `menu-icons.ts`); `svgIcon` wraps one
 * in the `<svg>` that sets `stroke="currentColor"` and `fill="none"`.
 *
 * The three grid-scale icons follow the Figma "Mode Selectors": a rounded square that is empty
 * (Large), split by one horizontal line (Medium) or divided into four unequal tiles (Small).
 * Their outline carries the `icon-body` class so a selected state can fill it.
 */
const iconPaths = {
  timeline:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  albums:
    '<path d="M17 3H5a2 2 0 0 0-2 2v12"/><rect x="7" y="7" width="14" height="14" rx="2"/><circle cx="12" cy="12" r="1.5"/><path d="m21 17-3.5-3.5L9 21"/>',
  stories:
    '<path d="M12 7v14"/><path d="M3 18V5a1 1 0 0 1 1-1h4a4 4 0 0 1 4 4 4 4 0 0 1 4-4h4a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-5a3 3 0 0 0-3 3 3 3 0 0 0-3-3H4a1 1 0 0 1-1-1z"/>',
  mapPin:
    '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
  settings:
    '<path d="M3 6h9M16 6h5M3 12h4M11 12h10M3 18h12M19 18h2"/><circle cx="14" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  calendar:
    '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>',
  camera:
    '<path d="M14.5 4h-5L8 6.5H5a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.5"/>',
  aperture:
    '<circle cx="12" cy="12" r="10"/><path d="m14.31 8 5.74 9.94M9.69 8h11.48M7.38 12l5.74-9.94M9.69 16 3.95 6.06M14.31 16H2.83M16.62 12l-5.74 9.94"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  arrowLeft: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  keyboard:
    '<path d="M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01"/><rect x="2" y="4" width="20" height="16" rx="2"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  scaleLarge: '<rect class="icon-body" x="3" y="3" width="18" height="18" rx="5"/>',
  scaleMedium:
    '<rect class="icon-body" x="3" y="3" width="18" height="18" rx="5"/><path d="M3 12h18"/>',
  scaleSmall:
    '<rect class="icon-body" x="3" y="3" width="18" height="18" rx="5"/><path d="M10 3v18M3 9h7M10 15h11"/>',
} as const;

export type IconName = keyof typeof iconPaths;

/**
 * The one place that writes an icon's `<svg>`: server components and client scripts share it, and
 * `menu-icons.ts` reuses it with its own grid. `attrs` (for example `class`) come first and are
 * escaped; the icon is decorative.
 */
export function svgElement(
  paths: string,
  size: number,
  viewBox: number,
  strokeWidth: number,
  attrs: Readonly<Record<string, string>> = {},
): string {
  const extra = Object.entries(attrs)
    .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
    .join("");
  return (
    `<svg${extra} width="${size}" height="${size}" viewBox="0 0 ${viewBox} ${viewBox}" fill="none" ` +
    `stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`
  );
}

/** A 24 px UI icon (toolbar, palette, dialogs); the navigation uses `menuIconSvg`. */
export function svgIcon(
  name: IconName,
  size: number,
  attrs: Readonly<Record<string, string>> = {},
): string {
  return svgElement(iconPaths[name], size, 24, 2, attrs);
}
