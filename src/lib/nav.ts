import type { IconName } from "@/lib/icons";
import type { MenuIconName } from "@/lib/menu-icons";
import * as en from "@/i18n/en";

/** The sections of the main navigation; detail pages highlight the section they belong to. */
export type NavSection = "timeline" | "albums" | "stories" | "tags" | "map" | "search";

/** `icon` is the 24 px icon of the command palette, `menuIcon` the illustration of the rail and bar. */
type NavItem = {
  id: NavSection;
  href: string;
  icon: IconName;
  menuIcon: MenuIconName;
  label: string;
};

/** Search sits in the rail's top group (as in the wireframe). */
export const SEARCH_ITEM: NavItem = {
  id: "search",
  href: "/search/",
  icon: "search",
  menuIcon: "search",
  label: en.nav.search,
};

/** The rail's middle group. */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "timeline",
    href: "/",
    icon: "timeline",
    menuIcon: "timeline",
    label: en.nav.timeline,
  },
  {
    id: "albums",
    href: "/albums/",
    icon: "albums",
    menuIcon: "albums",
    label: en.nav.albums,
  },
  {
    id: "stories",
    href: "/stories/",
    icon: "stories",
    menuIcon: "stories",
    label: en.nav.stories,
  },
  {
    id: "tags",
    href: "/tags/",
    icon: "tag",
    menuIcon: "tags",
    label: en.nav.tags,
  },
  { id: "map", href: "/map/", icon: "mapPin", menuIcon: "map", label: en.nav.map },
];

/** Bottom bar: the middle group, then search (settings is added by the component). */
export const BOTTOM_BAR_ITEMS: readonly NavItem[] = [...NAV_ITEMS, SEARCH_ITEM];
