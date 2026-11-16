import { describe, expect, it } from "vitest";
import {
  claimsBrowserKey,
  mayFire,
  matchShortcut,
  type FireContext,
  type KeyEventLike,
} from "./match";
import { allShortcuts } from "./registry";

const key = (name: string, extra: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key: name,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...extra,
});

const ids = (event: KeyEventLike, platform: "apple" | "other" = "other"): string[] =>
  matchShortcut(event, platform).map((match) => match.shortcut.id);

describe("matchShortcut", () => {
  it("matches single keys by the character they produce", () => {
    expect(ids(key("s"))).toEqual(["settings"]);
    expect(ids(key("["))).toEqual(["rail"]);
    expect(ids(key("/"))).toEqual(["search"]);
    expect(ids(key("2"))).toEqual(["grid-medium"]);
    expect(ids(key("z"))).toEqual(["zoom-toggle"]);
  });

  it("takes symbols with Shift (the key carries it), letters and named keys without", () => {
    expect(ids(key("?", { shiftKey: true }))).toEqual(["help"]);
    expect(ids(key("+", { shiftKey: true }))).toEqual(["zoom-in"]);
    expect(ids(key("/", { shiftKey: true }))).toEqual(["search"]);
    expect(ids(key("S", { shiftKey: true }))).toEqual([]);
    expect(ids(key("ArrowLeft", { shiftKey: true }))).toEqual([]);
    expect(ids(key("Escape", { shiftKey: true }))).toEqual([]);
  });

  it("does not fire a shortcut without a modifier when Ctrl, Cmd or Alt is held", () => {
    expect(ids(key("s", { ctrlKey: true }))).toEqual([]);
    expect(ids(key("s", { metaKey: true }))).toEqual([]);
    expect(ids(key("s", { altKey: true }))).toEqual([]);
    expect(ids(key("?", { ctrlKey: true, shiftKey: true }))).toEqual([]);
    expect(ids(key("Escape", { ctrlKey: true }))).toEqual([]);
  });

  it("treats AltGraph as no modifier at all", () => {
    expect(ids(key("[", { ctrlKey: true, altKey: true, altGraph: true }))).toEqual(["rail"]);
    expect(ids(key("?", { ctrlKey: true, altKey: true, altGraph: true, shiftKey: true }))).toEqual(
      ["help"],
    );
  });

  it("uses Cmd on Apple platforms and Ctrl elsewhere for mod", () => {
    expect(ids(key("k", { ctrlKey: true }), "other")).toEqual(["search"]);
    expect(ids(key("k", { metaKey: true }), "other")).toEqual([]);
    expect(ids(key("k", { metaKey: true }), "apple")).toEqual(["search"]);
    expect(ids(key("k", { ctrlKey: true }), "apple")).toEqual([]);
    expect(ids(key("K", { ctrlKey: true }), "other")).toEqual(["search"]);
  });

  it("needs exactly the modifier of the shortcut", () => {
    expect(ids(key("k"))).toEqual([]);
    expect(ids(key("k", { ctrlKey: true, shiftKey: true }))).toEqual([]);
    expect(ids(key("k", { ctrlKey: true, altKey: true }))).toEqual([]);
    expect(ids(key("k", { ctrlKey: true, metaKey: true }))).toEqual([]);
  });

  it("matches every arrow for 'arrows' and reports which one", () => {
    const left = matchShortcut(key("ArrowLeft"), "other");
    expect(left.map((match) => match.shortcut.id)).toEqual(["previous", "zoom-pan"]);
    expect(left.map((match) => match.key)).toEqual(["left", "left"]);
    const down = matchShortcut(key("ArrowDown"), "other");
    expect(down.map((match) => [match.shortcut.id, match.key])).toEqual([["zoom-pan", "down"]]);
  });

  it("matches alternatives of one shortcut once", () => {
    expect(ids(key("+"))).toEqual(["zoom-in"]);
    expect(ids(key("="))).toEqual(["zoom-in"]);
    expect(ids(key("-"))).toEqual(["zoom-out"]);
  });

  it("leaves the keys that widgets own to them", () => {
    expect(ids(key("Enter"))).toEqual([]);
    expect(ids(key("Home"))).toEqual([]);
    expect(ids(key("Enter", { ctrlKey: true }))).toEqual([]);
  });

  it("has a key that matches each shortcut the dispatcher handles", () => {
    for (const shortcut of allShortcuts()) {
      if (shortcut.handled !== "dispatcher") continue;
      for (const combination of shortcut.keys) {
        const last = combination.at(-1) ?? "";
        const named: Record<string, string> = {
          esc: "Escape",
          left: "ArrowLeft",
          right: "ArrowRight",
          arrows: "ArrowLeft",
        };
        const event = key(named[last] ?? last, {
          ctrlKey: combination.includes("mod"),
          shiftKey: last === "?",
        });
        expect(ids(event), `${shortcut.id} ${combination.join("+")}`).toContain(shortcut.id);
      }
    }
  });
});

describe("mayFire", () => {
  const context = (patch: Partial<FireContext> = {}): FireContext => ({
    textEntry: false,
    overlay: null,
    page: "other",
    ...patch,
  });
  const fire = (event: KeyEventLike, patch: Partial<FireContext> = {}): boolean => {
    const [match] = matchShortcut(event, "other");
    return match !== undefined && mayFire(match, context(patch));
  };

  it("fires page-level shortcuts when nothing is in the way", () => {
    expect(fire(key("s"))).toBe(true);
    expect(fire(key("["))).toBe(true);
  });

  it("stands back for text fields, except for shortcuts with a modifier", () => {
    expect(fire(key("s"), { textEntry: true })).toBe(false);
    expect(fire(key("/"), { textEntry: true })).toBe(false);
    expect(fire(key("k", { ctrlKey: true }), { textEntry: true })).toBe(true);
  });

  it("only lets the toggle of the open overlay through while an overlay is open", () => {
    expect(fire(key("s"), { overlay: "settings" })).toBe(true);
    expect(fire(key("s"), { overlay: "palette" })).toBe(false);
    expect(fire(key("?", { shiftKey: true }), { overlay: "settings" })).toBe(false);
    expect(fire(key("["), { overlay: "shortcuts" })).toBe(false);
    expect(fire(key("k", { ctrlKey: true }), { overlay: "palette" })).toBe(true);
    expect(fire(key("k", { ctrlKey: true }), { overlay: "settings" })).toBe(false);
  });

  it("limits shortcuts to the pages they apply to", () => {
    expect(fire(key("1"), { page: "grid" })).toBe(true);
    expect(fire(key("1"), { page: "photo" })).toBe(false);
    expect(fire(key("i"), { page: "photo" })).toBe(true);
    expect(fire(key("i"), { page: "other" })).toBe(false);
  });

  it("claims modified keys from the browser", () => {
    const [search] = matchShortcut(key("k", { ctrlKey: true }), "other");
    const [settings] = matchShortcut(key("s"), "other");
    expect(search && claimsBrowserKey(search)).toBe(true);
    expect(settings && claimsBrowserKey(settings)).toBe(false);
  });
});
