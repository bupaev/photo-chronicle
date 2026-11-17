import { describe, expect, it } from "vitest";
import { createTheme } from "./theme";

function setup(cookie: { value: string }, dark = false) {
  const attributes = new Map<string, string>();
  const theme = createTheme({
    view: {
      read: (attribute) => attributes.get(attribute) ?? null,
      write: (attribute, value) => void attributes.set(attribute, value),
    },
    writeCookie: () => undefined,
    readCookie: () => cookie.value,
    hostname: "localhost",
    prefersDark: () => dark,
  });
  // What the boot script leaves behind.
  attributes.set("data-theme-setting", "system");
  attributes.set("data-color-scheme", dark ? "dark" : "light");
  return { theme, attributes };
}

describe("theme resync", () => {
  it("follows a cookie changed on a later page, and tells listeners once", () => {
    const cookie = { value: "a=1" };
    const { theme, attributes } = setup(cookie);
    const seen: string[] = [];
    theme.subscribe(() => seen.push(theme.get()));
    theme.resync();
    expect(attributes.get("data-theme-setting")).toBe("system");
    expect(seen).toEqual([]);
    cookie.value = "color-scheme=dark";
    theme.resync();
    expect(attributes.get("data-theme-setting")).toBe("dark");
    expect(attributes.get("data-color-scheme")).toBe("dark");
    theme.resync();
    expect(seen).toEqual(["dark"]);
  });

  it("re-resolves System against the device when the page returns", () => {
    const cookie = { value: "" };
    const { theme, attributes } = setup(cookie, true);
    attributes.set("data-color-scheme", "light");
    theme.resync();
    expect(attributes.get("data-color-scheme")).toBe("dark");
  });
});
