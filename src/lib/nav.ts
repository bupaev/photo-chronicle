import type { IconName } from "@/components/icon/icon-paths";
import { en } from "@/i18n/en";

/** The sections of the main navigation; detail pages highlight the section they belong to. */
export type NavSection = "timeline" | "albums" | "stories" | "map" | "search";

export type NavItem = { id: NavSection; href: string; icon: IconName; label: string };

/** Search sits in the rail's top group (as in the wireframe). */
export const SEARCH_ITEM: NavItem = {
  id: "search",
  href: "/search/",
  icon: "search",
  label: en.nav.search,
};

/** The rail's middle group. */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: "timeline", href: "/", icon: "timeline", label: en.nav.timeline },
  { id: "albums", href: "/albums/", icon: "albums", label: en.nav.albums },
  { id: "stories", href: "/stories/", icon: "stories", label: en.nav.stories },
  { id: "map", href: "/map/", icon: "mapPin", label: en.nav.map },
];

/** Bottom bar: the middle group, then search (settings is added by the component). */
export const BOTTOM_BAR_ITEMS: readonly NavItem[] = [...NAV_ITEMS, SEARCH_ITEM];
