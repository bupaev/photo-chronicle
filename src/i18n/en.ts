import { siteDescription } from "./en/site.ts";

/**
 * The UI dictionary: every string the site writes itself. One file per section, imported as a whole:
 *
 *     import * as en from "@/i18n/en";
 *     en.search.empty
 *
 * The bundler takes only the sections a script names, so a page does not load the strings of the
 * others. It takes a section whole: strings that every page's script needs are in small sections
 * of their own (`keys`, `photoContext`).
 */
export * from "./en/albums.ts";
export * from "./en/controls.ts";
export * from "./en/copy.ts";
export * from "./en/download.ts";
export * from "./en/keys.ts";
export * from "./en/login.ts";
export * from "./en/map.ts";
export * from "./en/nav.ts";
export * from "./en/palette.ts";
export * from "./en/photo.ts";
export * from "./en/photo-context.ts";
export * from "./en/search.ts";
export * from "./en/settings.ts";
export * from "./en/share.ts";
export * from "./en/shortcuts.ts";
export * from "./en/site.ts";
export * from "./en/stories.ts";
export * from "./en/story.ts";
export * from "./en/tags.ts";
export * from "./en/timeline.ts";
export * from "./en/video.ts";

/**
 * The ONLY strings in which a person's name may appear on the public site without being a leak:
 * the author attribution of the meta tags. `pnpm check:leaks` exempts exactly these strings; the same
 * name anywhere else (alt text, titles, JSON, tags) is still reported.
 */
export const publicAuthorAttributions: readonly string[] = [siteDescription];
