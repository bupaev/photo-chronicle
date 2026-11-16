import type { IconName } from "@/components/icon/icon-paths";
import { en } from "@/i18n/en";

/** The sections of the main navigation; detail pages highlight the section they belong to. */
export type NavSection = "timeline" | "albums" | "stories";

export type NavItem = { id: NavSection; href: string; icon: IconName; label: string };

export const NAV_ITEMS: readonly NavItem[] = [
  { id: "timeline", href: "/", icon: "timeline", label: en.nav.timeline },
  { id: "albums", href: "/albums/", icon: "albums", label: en.nav.albums },
  { id: "stories", href: "/stories/", icon: "stories", label: en.nav.stories },
];
