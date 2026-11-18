import { describe, expect, it } from "vitest";
import { bootScript } from "./boot-script";
import { resolveTheme, themeCookie, themeFromCookie, themeFromCookieHeader } from "./theme";

describe("theme from the cookie header", () => {
  it("reads the setting out of document.cookie", () => {
    expect(themeFromCookieHeader("a=1; color-scheme=dark; b=2")).toBe("dark");
    expect(themeFromCookieHeader("color-scheme=light")).toBe("light");
    expect(themeFromCookieHeader("a=1; xcolor-scheme=dark")).toBe("system");
    expect(themeFromCookieHeader("")).toBe("system");
    expect(themeFromCookieHeader("color-scheme=blue")).toBe("system");
  });
});

describe("theme settings", () => {
  it("treats a missing or unknown cookie as System", () => {
    expect(themeFromCookie(undefined)).toBe("system");
    expect(themeFromCookie(null)).toBe("system");
    expect(themeFromCookie("blue")).toBe("system");
    expect(themeFromCookie("light")).toBe("light");
    expect(themeFromCookie("dark")).toBe("dark");
  });

  it("resolves System with the preferred scheme and the others as they are", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

/** Runs the inline boot script against a fake page and returns the attributes it sets. */
function boot(cookie: string, prefersDark: boolean): Record<string, string> {
  const attributes: Record<string, string> = {};
  new Function("document", "window", "localStorage", bootScript())(
    {
      cookie,
      documentElement: {
        setAttribute: (name: string, value: string) => (attributes[name] = value),
      },
    },
    { matchMedia: () => ({ matches: prefersDark }) },
    { getItem: () => null },
  );
  return attributes;
}

describe("boot script", () => {
  it("applies a stored theme", () => {
    expect(boot("a=1; color-scheme=dark", false)).toMatchObject({
      "data-color-scheme": "dark",
      "data-theme-setting": "dark",
    });
    expect(boot("color-scheme=light", true)).toMatchObject({
      "data-color-scheme": "light",
      "data-theme-setting": "light",
    });
  });

  it("follows the system when there is no cookie", () => {
    expect(boot("", true)).toMatchObject({
      "data-color-scheme": "dark",
      "data-theme-setting": "system",
    });
    expect(boot("color-scheme=sepia", false)).toMatchObject({
      "data-color-scheme": "light",
      "data-theme-setting": "system",
    });
  });
});

describe("theme cookie", () => {
  it("stores light and dark for six hours and removes the cookie for System", () => {
    expect(themeCookie("dark", "localhost")).toBe(
      "color-scheme=dark; max-age=21600; path=/; samesite=lax",
    );
    expect(themeCookie("system", "localhost")).toBe(
      "color-scheme=; max-age=0; path=/; samesite=lax",
    );
  });

  it("shares the cookie with paulbu.com on its own domain only", () => {
    expect(themeCookie("light", "photos.paulbu.com")).toContain("domain=.paulbu.com");
    expect(themeCookie("light", "paulbu.com")).toContain("domain=.paulbu.com");
    expect(themeCookie("light", "example.com")).not.toContain("domain=");
  });
});
