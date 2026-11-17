import { describe, expect, it } from "vitest";
import { preferenceDefinitions } from "@/lib/preferences-config";
import { createPreferenceStore } from "./store";

function setup(initial: Record<string, string> = {}, blocked = false) {
  const attributes = new Map(Object.entries(initial));
  const stored = new Map<string, string>();
  const store = createPreferenceStore({
    view: {
      read: (attribute) => attributes.get(attribute) ?? null,
      write: (attribute, value) => void attributes.set(attribute, value),
    },
    storage: {
      write: (key, value) => {
        if (blocked) throw new Error("blocked");
        stored.set(key, value);
      },
      read: (key) => {
        if (blocked) throw new Error("blocked");
        return stored.get(key) ?? null;
      },
    },
  });
  return { store, attributes, stored };
}

describe("preference store", () => {
  it("falls back to the default for a missing or invalid value", () => {
    const { store } = setup({ "data-grid-scale": "huge", "data-rail": "compact" });
    expect(store.get("gridScale")).toBe("medium");
    expect(store.get("gridGap")).toBe("3");
    expect(store.get("infoPanel")).toBe("closed");
    expect(store.get("rail")).toBe("compact");
  });

  it("has a fallback that is one of the values, for every preference", () => {
    for (const definition of Object.values(preferenceDefinitions)) {
      expect(definition.values).toContain(definition.fallback);
      if ("on" in definition) expect(definition.values).toContain(definition.on);
    }
  });

  it("writes the attribute and storage, and tells subscribers", () => {
    const { store, attributes, stored } = setup();
    const seen: string[] = [];
    const stop = store.subscribe("gridScale", (value) => seen.push(value));
    store.set("gridScale", "large");
    expect(attributes.get("data-grid-scale")).toBe("large");
    expect(stored.get("pc:grid-scale")).toBe("large");
    expect(store.get("gridScale")).toBe("large");
    stop();
    store.set("gridScale", "small");
    expect(seen).toEqual(["large"]);
  });

  it("ignores text that is not a value", () => {
    const { store, attributes } = setup();
    expect(store.setFromText("gridGap", "9")).toBe(false);
    expect(store.setFromText("gridGap", "0")).toBe(true);
    expect(attributes.get("data-grid-gap")).toBe("0");
  });

  it("keeps working when storage is blocked", () => {
    const { store, stored } = setup({}, true);
    const seen: string[] = [];
    store.subscribe("rail", (value) => seen.push(value));
    store.set("rail", "compact");
    expect(store.get("rail")).toBe("compact");
    expect(seen).toEqual(["compact"]);
    expect(stored.size).toBe(0);
  });

  it("follows another tab, ignoring unknown keys and invalid values, without writing back", () => {
    const { store, stored } = setup();
    const seen: string[] = [];
    store.subscribe("dateGrouping", (value) => seen.push(value));
    store.followStorage("pc:date-grouping", "off");
    expect(store.get("dateGrouping")).toBe("off");
    store.followStorage("pc:date-grouping", "sideways");
    store.followStorage("pc:date-grouping", null);
    store.followStorage("other", "on");
    expect(store.get("dateGrouping")).toBe("off");
    expect(seen).toEqual(["off"]);
    expect(stored.size).toBe(0);
  });

  it("reads and writes two-state preferences as on and off", () => {
    const { store } = setup();
    expect(store.isOn("infoPanel")).toBe(false);
    store.setOn("infoPanel", true);
    expect(store.get("infoPanel")).toBe("open");
    expect(store.isOn("infoPanel")).toBe(true);
    store.setOn("dateGrouping", false);
    expect(store.get("dateGrouping")).toBe("off");
    // Not a two-state preference: nothing happens.
    store.setOn("gridScale", true);
    expect(store.get("gridScale")).toBe("medium");
    expect(store.isOn("gridScale")).toBe(false);
  });

  it("re-reads storage when the page comes back from the back/forward cache", () => {
    const { store, attributes, stored } = setup({
      "data-grid-scale": "small",
      "data-rail": "full",
      "data-info-panel": "closed",
    });
    const seen: string[] = [];
    store.subscribe("gridScale", (value) => seen.push(value));
    store.subscribe("rail", (value) => seen.push(`rail:${value}`));
    // Changed on a later page: this document saw no storage event.
    stored.set("pc:grid-scale", "large");
    stored.set("pc:rail", "full");
    store.resync();
    expect(attributes.get("data-grid-scale")).toBe("large");
    expect(store.get("gridScale")).toBe("large");
    // Unchanged preferences are not announced.
    expect(seen).toEqual(["large"]);
    // A preference that is no longer stored goes back to its default, as the boot script does.
    expect(attributes.get("data-info-panel")).toBe("closed");
    stored.set("pc:info-panel", "open");
    store.resync();
    expect(attributes.get("data-info-panel")).toBe("open");
    stored.delete("pc:info-panel");
    store.resync();
    expect(attributes.get("data-info-panel")).toBe("closed");
  });

  it("keeps the page's own choices on resync when storage is blocked", () => {
    const { store } = setup({}, true);
    store.set("rail", "compact");
    store.resync();
    expect(store.get("rail")).toBe("compact");
  });
});
