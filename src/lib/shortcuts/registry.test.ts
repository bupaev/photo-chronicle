import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { ariaKeyShortcuts, keyCap, renderShortcuts, shortcutText } from "./markup";
import {
  NAMED_KEYS,
  PAGE_KINDS,
  isGridPage,
  orderGroups,
  physicalKey,
  shortcutGroups,
  shortcutById,
  shortcutKey,
  shortcutToggling,
  type PageKind,
  type Shortcut,
} from "./registry";

const shortcuts: Shortcut[] = shortcutGroups.flatMap((group) => [...group.shortcuts]);

describe("shortcut registry", () => {
  it("has unique shortcut ids and unique group ids", () => {
    const ids = shortcuts.map((shortcut) => shortcut.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = shortcutGroups.map((group) => group.id);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("has a dictionary string for every group and description", () => {
    for (const group of shortcutGroups) {
      expect(en.shortcuts.groups[group.id], group.id).toBeTruthy();
      expect(group.shortcuts.length, group.id).toBeGreaterThan(0);
    }
    for (const shortcut of shortcuts) {
      expect(en.shortcuts.actions[shortcut.description], shortcut.id).toBeTruthy();
    }
  });

  it("uses every description once and has no unused action strings", () => {
    const used = shortcuts.map((shortcut) => shortcut.description).sort();
    expect(used).toEqual(Object.keys(en.shortcuts.actions).sort());
  });

  it("has key tokens that are a known name or one character", () => {
    for (const shortcut of shortcuts) {
      expect(shortcut.keys.length, shortcut.id).toBeGreaterThan(0);
      for (const combination of shortcut.keys) {
        expect(combination.length, shortcut.id).toBeGreaterThan(0);
        for (const token of combination) {
          const named = (NAMED_KEYS as readonly string[]).includes(token);
          expect(named || [...token].length === 1, `${shortcut.id}: "${token}"`).toBe(
            true,
          );
        }
      }
    }
  });

  it("knows the US keyboard position of every one-character token", () => {
    for (const shortcut of shortcuts) {
      for (const token of shortcut.keys.flat()) {
        if ((NAMED_KEYS as readonly string[]).includes(token)) continue;
        expect(physicalKey(token), `${shortcut.id}: "${token}"`).toBeDefined();
      }
    }
    expect(physicalKey("l")).toEqual({ code: "KeyL" });
    expect(physicalKey("2")).toEqual({ code: "Digit2" });
    expect(physicalKey("?")).toEqual({ code: "Slash", shift: true });
    expect(physicalKey("esc")).toBeUndefined();
  });

  it("has a label for every named key", () => {
    for (const name of NAMED_KEYS) {
      for (const apple of [true, false]) {
        expect(keyCap(name, apple).label, name).not.toBe("");
      }
    }
  });

  it("does not offer the same key twice in a group", () => {
    for (const group of shortcutGroups) {
      const seen = new Set<string>();
      for (const shortcut of group.shortcuts) {
        for (const combination of shortcut.keys) {
          const key = combination.join("+");
          expect(seen.has(key), `${group.id}: ${key}`).toBe(false);
          seen.add(key);
        }
      }
    }
  });

  it("looks up the key of a shortcut for the handlers", () => {
    expect(shortcutKey("search", 0, 1)).toBe("k");
    expect(shortcutKey("search", 1, 0)).toBe("/");
    expect(shortcutKey("help")).toBe("?");
  });
});

describe("page order", () => {
  const first = (page: PageKind) => orderGroups(page).map((group) => group.id);

  it("lists every group exactly once", () => {
    for (const page of PAGE_KINDS) {
      expect(first(page).sort()).toEqual(shortcutGroups.map((group) => group.id).sort());
    }
  });

  it("puts the groups of the page first", () => {
    expect(first("photo").slice(0, 2)).toEqual(["photo", "zoom"]);
    expect(first("grid")[0]).toBe("grids");
    expect(first("album")[0]).toBe("grids");
    expect(first("album")[1]).toBe("collection");
    expect(first("story")[0]).toBe("collection");
    expect(first("map")[0]).toBe("map");
    expect(first("other")[0]).toBe("global");
  });
});

describe("page kinds", () => {
  it("treats the timeline, results and albums as grid pages, and only those", () => {
    expect(PAGE_KINDS.filter((kind) => isGridPage(kind))).toEqual(["grid", "album"]);
  });

  it("gives the grid shortcuts to every grid page", () => {
    const grids = shortcutGroups.find((group) => group.id === "grids");
    for (const shortcut of grids?.shortcuts ?? []) {
      const applies: readonly PageKind[] = shortcut.appliesTo ?? [];
      expect(
        PAGE_KINDS.filter((kind) => applies.includes(kind)),
        shortcut.id,
      ).toEqual(["grid", "album"]);
    }
  });

  it("offers Esc as the way back to the list on albums and stories only", () => {
    const list = shortcutById("list");
    expect(list.keys).toEqual([["esc"]]);
    expect(list.handled).toBe("dispatcher");
    expect(list.appliesTo).toEqual(["album", "story"]);
    expect(list.scope).toBeUndefined();
  });
});

describe("shortcut markup", () => {
  it("shows Cmd as the command sign on Apple platforms and Ctrl elsewhere", () => {
    expect(renderShortcuts("other", true)).toContain('<kbd aria-label="Command">⌘</kbd>');
    expect(renderShortcuts("other", false)).toContain(
      '<kbd aria-label="Control">Ctrl</kbd>',
    );
    expect(renderShortcuts("other", false)).not.toContain("⌘");
  });

  it("renders a heading and a row per group and shortcut, alternatives with 'or'", () => {
    const html = renderShortcuts("photo", false);
    expect(html.match(/<section /g)).toHaveLength(shortcutGroups.length);
    expect(html.match(/<li class="sc-row">/g)).toHaveLength(shortcuts.length);
    expect(html).toContain(`<span class="sc-or">${en.shortcuts.or}</span>`);
    expect(html.indexOf(en.shortcuts.groups.photo)).toBeLessThan(
      html.indexOf(en.shortcuts.groups.global),
    );
  });
});

describe("overlay shortcuts", () => {
  it("finds the shortcut that toggles an overlay", () => {
    expect(shortcutToggling("palette")?.id).toBe("search");
    expect(shortcutToggling("settings")?.id).toBe("settings");
    expect(shortcutToggling("shortcuts")?.id).toBe("help");
    expect(shortcutToggling("none")).toBeUndefined();
  });

  it("names the keys for aria-keyshortcuts, by platform, skipping alternatives without a name", () => {
    const search = shortcutToggling("palette");
    const settings = shortcutToggling("settings");
    expect(search && ariaKeyShortcuts(search, true)).toBe("Meta+K /");
    expect(search && ariaKeyShortcuts(search, false)).toBe("Control+K /");
    expect(settings && ariaKeyShortcuts(settings, true)).toBe("s");
    const wheel = shortcutGroups
      .flatMap((group) => [...group.shortcuts])
      .find((shortcut) => shortcut.id === "grid-step");
    expect(wheel && ariaKeyShortcuts(wheel, true)).toBe("");
  });
});

describe("shortcut text", () => {
  it("writes the first combination as it appears on the keys", () => {
    expect(shortcutText(shortcutById("search"), true)).toBe("⌘K");
    expect(shortcutText(shortcutById("search"), false)).toBe("Ctrl K");
    expect(shortcutText(shortcutById("settings"), false)).toBe("S");
    expect(shortcutText(shortcutById("help"), false)).toBe("?");
  });
});
