import type { Dictionary } from "@/i18n/en";

/**
 * Every keyboard shortcut the site has, in one place: the keyboard-shortcuts dialog is built from
 * this list, the hotkey dispatcher (`src/scripts/hotkeys.ts`) matches events against it and the
 * labels and `aria-keyshortcuts` that name a key are derived from it. Add an entry with every new
 * shortcut and remove it with the handler (`registry.test.ts` guards the shape, a test under
 * `tests/` that every dispatched shortcut has its handler).
 *
 * A shortcut has alternatives (`keys`), each one a combination of key tokens pressed together.
 * A token is a key name from `en.shortcuts.keys` (`mod` is Cmd on Apple platforms, Ctrl
 * elsewhere) or a single character as `KeyboardEvent.key` reports it.
 */

export type NamedKey =
  | "mod"
  | "esc"
  | "enter"
  | "space"
  | "left"
  | "right"
  | "up"
  | "down"
  | "updown"
  | "arrows"
  | "home"
  | "end"
  | "scroll";

/**
 * What the page offers, to put the groups that matter there first and to load what the kind
 * needs. Every page declares its kind once, through the `page` prop of its layout (which writes
 * `data-page` on `<html>`); `src/scripts/page-kind.ts` reads it back. `tests/page-kinds.test.ts`
 * checks that every kind is declared by some page.
 */
export const PAGE_KINDS = ["photo", "grid", "album", "story", "map", "other"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

/**
 * The kinds that show the photo grid and take its keys and gestures: the timeline and the
 * results (`grid`) and the album, which is a grid page that also leads back to a list (`album`).
 */
const GRID_KINDS = ["grid", "album"] as const satisfies readonly PageKind[];

export function isGridPage(kind: PageKind): boolean {
  return GRID_KINDS.some((candidate) => candidate === kind);
}

export function isPageKind(value: unknown): value is PageKind {
  return PAGE_KINDS.some((kind) => kind === value);
}

/**
 * Who acts on a shortcut: the dispatcher (page code registers it with `onShortcut(id, …)`, or the
 * overlay host for `toggles`), a widget that owns its own keys (the palette's list, Leaflet), or a
 * pointer gesture that the shortcut list only documents (the wheel).
 */
type Handling = "dispatcher" | "widget" | "gesture";

type ActionKey = keyof Dictionary["shortcuts"]["actions"];
type GroupKey = keyof Dictionary["shortcuts"]["groups"];

export type Shortcut = {
  /** Unique across the registry. */
  id: string;
  /** Key of `en.shortcuts.actions`. */
  description: ActionKey;
  /** Alternatives; each is a combination of key tokens. */
  keys: readonly (readonly string[])[];
  /** Who acts on it. */
  handled: Handling;
  /** The overlay (`src/scripts/overlays/registry.ts`) this shortcut opens and closes. */
  toggles?: string;
  /** Only on these page kinds; on every page when absent. */
  appliesTo?: readonly PageKind[];
  /** The overlay the shortcut belongs to (it fires, or is active, only while that one is open); page-level when absent. */
  scope?: string;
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
  "space",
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
        handled: "dispatcher",
        toggles: "palette",
      },
      {
        id: "help",
        description: "showShortcuts",
        keys: [["?"]],
        handled: "dispatcher",
        toggles: "shortcuts",
      },
      {
        id: "settings",
        description: "showSettings",
        keys: [["s"]],
        handled: "dispatcher",
        toggles: "settings",
      },
      { id: "rail", description: "toggleRail", keys: [["["]], handled: "dispatcher" },
      { id: "close", description: "closeDialog", keys: [["esc"]], handled: "widget" },
    ],
  },
  {
    id: "grids",
    pages: GRID_KINDS,
    shortcuts: [
      {
        id: "grid-small",
        description: "gridSmall",
        keys: [["1"]],
        handled: "dispatcher",
        appliesTo: GRID_KINDS,
      },
      {
        id: "grid-medium",
        description: "gridMedium",
        keys: [["2"]],
        handled: "dispatcher",
        appliesTo: GRID_KINDS,
      },
      {
        id: "grid-large",
        description: "gridLarge",
        keys: [["3"]],
        handled: "dispatcher",
        appliesTo: GRID_KINDS,
      },
      {
        id: "grid-step",
        description: "gridStep",
        keys: [["mod", "scroll"]],
        handled: "gesture",
        appliesTo: GRID_KINDS,
      },
    ],
  },
  {
    id: "collection",
    pages: ["album", "story"],
    shortcuts: [
      {
        id: "list",
        description: "backToList",
        keys: [["esc"]],
        handled: "dispatcher",
        appliesTo: ["album", "story"],
      },
    ],
  },
  {
    id: "photo",
    pages: ["photo"],
    shortcuts: [
      {
        id: "previous",
        description: "previousPhoto",
        keys: [["left"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "next",
        description: "nextPhoto",
        keys: [["right"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "info",
        description: "toggleInfo",
        keys: [["i"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "play",
        description: "playPause",
        keys: [["space"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "lights",
        description: "dimLights",
        keys: [["l"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "leave",
        description: "leavePhoto",
        keys: [["esc"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
    ],
  },
  {
    id: "zoom",
    pages: ["photo"],
    shortcuts: [
      {
        id: "zoom-toggle",
        description: "zoomToggle",
        keys: [["z"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "zoom-in",
        description: "zoomIn",
        keys: [["+"], ["="]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "zoom-out",
        description: "zoomOut",
        keys: [["-"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "zoom-fit",
        description: "zoomFit",
        keys: [["0"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
      {
        id: "zoom-wheel",
        description: "zoomWheel",
        keys: [["scroll"]],
        handled: "gesture",
        appliesTo: ["photo"],
      },
      {
        id: "zoom-pan",
        description: "zoomPan",
        keys: [["arrows"]],
        handled: "dispatcher",
        appliesTo: ["photo"],
      },
    ],
  },
  {
    id: "palette",
    pages: [],
    shortcuts: [
      {
        id: "palette-move",
        description: "paletteMove",
        keys: [["updown"]],
        handled: "widget",
        scope: "palette",
      },
      {
        id: "palette-ends",
        description: "paletteEnds",
        keys: [["home"], ["end"]],
        handled: "widget",
        scope: "palette",
      },
      {
        id: "palette-choose",
        description: "paletteChoose",
        keys: [["enter"]],
        handled: "widget",
        scope: "palette",
      },
      {
        id: "palette-new-tab",
        description: "paletteNewTab",
        keys: [["mod", "enter"]],
        handled: "widget",
        scope: "palette",
      },
      {
        id: "palette-clear",
        description: "paletteClear",
        keys: [["esc"]],
        handled: "widget",
        scope: "palette",
      },
    ],
  },
  {
    id: "map",
    pages: ["map"],
    shortcuts: [
      {
        id: "map-pan",
        description: "mapPan",
        keys: [["arrows"]],
        handled: "widget",
        appliesTo: ["map"],
      },
      {
        id: "map-zoom",
        description: "mapZoom",
        keys: [["+"], ["-"]],
        handled: "widget",
        appliesTo: ["map"],
      },
      {
        id: "map-marker",
        description: "mapMarker",
        keys: [["enter"]],
        handled: "widget",
        appliesTo: ["map"],
      },
    ],
  },
] as const satisfies readonly ShortcutGroup[];

type ShortcutEntry = (typeof shortcutGroups)[number]["shortcuts"][number];

/** The ids of the shortcuts the dispatcher acts on (`onShortcut` takes only these). */
export type DispatchedId = Extract<ShortcutEntry, { handled: "dispatcher" }>["id"];

/** Every shortcut, flat, in registry order. */
export function allShortcuts(): readonly Shortcut[] {
  return shortcutGroups.flatMap((group): readonly Shortcut[] => group.shortcuts);
}

/** The groups with those that belong to the page first; otherwise in registry order. */
export function orderGroups(page: PageKind): ShortcutGroup[] {
  const relevant = (group: ShortcutGroup): boolean => group.pages.includes(page);
  return [
    ...shortcutGroups.filter(relevant),
    ...shortcutGroups.filter((group) => !relevant(group)),
  ];
}

/**
 * One key token of a shortcut, for the places that show it. `alternative` and `index` pick the
 * combination and the position in it; the last token by default.
 */
export function shortcutKey(id: ShortcutId, alternative = 0, index = -1): string {
  const shortcut = shortcutById(id);
  const token = shortcut.keys[alternative]?.at(index);
  if (token === undefined) throw new Error(`No key ${alternative}/${index} in ${id}`);
  return token;
}

type ShortcutId = ShortcutEntry["id"];

export function isDispatchedId(id: string): id is DispatchedId {
  return allShortcuts().some((shortcut) => shortcut.id === id && shortcut.handled === "dispatcher");
}

export function shortcutById(id: ShortcutId): Shortcut {
  const shortcut = allShortcuts().find((entry) => entry.id === id);
  if (!shortcut) throw new Error(`Unknown shortcut ${id}`);
  return shortcut;
}

/** The shortcut that opens and closes an overlay, if it has one. */
export function shortcutToggling(overlay: string): Shortcut | undefined {
  return allShortcuts().find((shortcut) => shortcut.toggles === overlay);
}

/**
 * Where a single-character key token sits on a US keyboard, as `KeyboardEvent.code` names it. A
 * layout with a non-Latin alphabet (Russian, Greek, Hebrew…) reports the letter it types in
 * `key`, so the matcher falls back to this physical position (`match.ts`). `shift` is for a
 * token that is the shifted character of its key.
 */
type PhysicalKey = { code: string; shift?: true };

const PHYSICAL_SYMBOLS: Readonly<Record<string, PhysicalKey>> = {
  "[": { code: "BracketLeft" },
  "]": { code: "BracketRight" },
  "/": { code: "Slash" },
  "?": { code: "Slash", shift: true },
  "-": { code: "Minus" },
  "=": { code: "Equal" },
  "+": { code: "Equal", shift: true },
  ",": { code: "Comma" },
  ".": { code: "Period" },
  ";": { code: "Semicolon" },
  "'": { code: "Quote" },
  "\\": { code: "Backslash" },
  "`": { code: "Backquote" },
};

/** The US-layout key of a single-character token (letters `KeyX`, digits `DigitN`); undefined for others. */
export function physicalKey(token: string): PhysicalKey | undefined {
  if (/^[a-z]$/.test(token)) return { code: `Key${token.toUpperCase()}` };
  if (/^[0-9]$/.test(token)) return { code: `Digit${token}` };
  return PHYSICAL_SYMBOLS[token];
}
