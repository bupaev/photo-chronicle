import type { Dictionary } from "@/i18n/en";

/**
 * Every keyboard shortcut the site has, in one place: the keyboard-shortcuts dialog is built from
 * this list and the trigger scripts read their keys from it. Add an entry with every new
 * shortcut and remove it with the handler (`registry.test.ts` guards the shape).
 *
 * A shortcut has alternatives (`keys`), each one a combination of key tokens pressed together.
 * A token is a key name from `en.shortcuts.keys` (`mod` is Cmd on Apple platforms, Ctrl
 * elsewhere) or a single character as `KeyboardEvent.key` reports it.
 */

export type NamedKey =
  | "mod"
  | "esc"
  | "enter"
  | "left"
  | "right"
  | "up"
  | "down"
  | "updown"
  | "arrows"
  | "home"
  | "end"
  | "scroll";

/** What the page offers, to put the groups that matter there first. */
export type PageKind = "photo" | "grid" | "map" | "other";

type ActionKey = keyof Dictionary["shortcuts"]["actions"];
type GroupKey = keyof Dictionary["shortcuts"]["groups"];

export type Shortcut = {
  /** Unique across the registry. */
  id: string;
  /** Key of `en.shortcuts.actions`. */
  description: ActionKey;
  /** Alternatives; each is a combination of key tokens. */
  keys: readonly (readonly string[])[];
  /** The overlay (`src/scripts/overlays/registry.ts`) this shortcut opens and closes. */
  toggles?: string;
};

export type ShortcutGroup = {
  id: GroupKey;
  /** Pages on which the group is listed first. */
  pages: readonly PageKind[];
  shortcuts: readonly Shortcut[];
};

export const NAMED_KEYS: readonly NamedKey[] = [
  "mod",
  "esc",
  "enter",
  "left",
  "right",
  "up",
  "down",
  "updown",
  "arrows",
  "home",
  "end",
  "scroll",
];

export const shortcutGroups = [
  {
    id: "global",
    pages: [],
    shortcuts: [
      {
        id: "search",
        description: "openSearch",
        keys: [["mod", "k"], ["/"]],
        toggles: "palette",
      },
      { id: "help", description: "showShortcuts", keys: [["?"]], toggles: "shortcuts" },
      { id: "settings", description: "showSettings", keys: [["s"]], toggles: "settings" },
      { id: "rail", description: "toggleRail", keys: [["["]] },
      { id: "close", description: "closeDialog", keys: [["esc"]] },
    ],
  },
  {
    id: "grids",
    pages: ["grid"],
    shortcuts: [
      { id: "grid-small", description: "gridSmall", keys: [["1"]] },
      { id: "grid-medium", description: "gridMedium", keys: [["2"]] },
      { id: "grid-large", description: "gridLarge", keys: [["3"]] },
      { id: "grid-step", description: "gridStep", keys: [["mod", "scroll"]] },
    ],
  },
  {
    id: "photo",
    pages: ["photo"],
    shortcuts: [
      { id: "previous", description: "previousPhoto", keys: [["left"]] },
      { id: "next", description: "nextPhoto", keys: [["right"]] },
      { id: "info", description: "toggleInfo", keys: [["i"]] },
      { id: "leave", description: "leavePhoto", keys: [["esc"]] },
    ],
  },
  {
    id: "zoom",
    pages: ["photo"],
    shortcuts: [
      { id: "zoom-toggle", description: "zoomToggle", keys: [["z"]] },
      { id: "zoom-in", description: "zoomIn", keys: [["+"], ["="]] },
      { id: "zoom-out", description: "zoomOut", keys: [["-"]] },
      { id: "zoom-fit", description: "zoomFit", keys: [["0"]] },
      { id: "zoom-wheel", description: "zoomWheel", keys: [["scroll"]] },
      { id: "zoom-pan", description: "zoomPan", keys: [["arrows"]] },
    ],
  },
  {
    id: "palette",
    pages: [],
    shortcuts: [
      { id: "palette-move", description: "paletteMove", keys: [["updown"]] },
      { id: "palette-ends", description: "paletteEnds", keys: [["home"], ["end"]] },
      { id: "palette-choose", description: "paletteChoose", keys: [["enter"]] },
      {
        id: "palette-new-tab",
        description: "paletteNewTab",
        keys: [["mod", "enter"]],
      },
      { id: "palette-clear", description: "paletteClear", keys: [["esc"]] },
    ],
  },
  {
    id: "map",
    pages: ["map"],
    shortcuts: [
      { id: "map-pan", description: "mapPan", keys: [["arrows"]] },
      { id: "map-zoom", description: "mapZoom", keys: [["+"], ["-"]] },
      { id: "map-marker", description: "mapMarker", keys: [["enter"]] },
    ],
  },
] as const satisfies readonly ShortcutGroup[];

type ShortcutId = (typeof shortcutGroups)[number]["shortcuts"][number]["id"];

/** The groups with those that belong to the page first; otherwise in registry order. */
export function orderGroups(page: PageKind): ShortcutGroup[] {
  const relevant = (group: ShortcutGroup): boolean => group.pages.includes(page);
  return [
    ...shortcutGroups.filter(relevant),
    ...shortcutGroups.filter((group) => !relevant(group)),
  ];
}

/**
 * One key token of a shortcut, for the handlers that listen for it. `alternative` and `index`
 * pick the combination and the position in it; the last token by default.
 */
export function shortcutKey(id: ShortcutId, alternative = 0, index = -1): string {
  for (const group of shortcutGroups) {
    for (const shortcut of group.shortcuts) {
      if (shortcut.id !== id) continue;
      const token = shortcut.keys[alternative]?.at(index);
      if (token === undefined) throw new Error(`No key ${alternative}/${index} in ${id}`);
      return token;
    }
  }
  throw new Error(`Unknown shortcut ${id}`);
}

/** The shortcut that opens and closes an overlay, if it has one. */
export function shortcutToggling(overlay: string): Shortcut | undefined {
  return shortcutGroups
    .flatMap((group): readonly Shortcut[] => group.shortcuts)
    .find((shortcut) => shortcut.toggles === overlay);
}
