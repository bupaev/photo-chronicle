import { describe, expect, it } from "vitest";
import { BOTTOM_BAR_ITEMS, NAV_ITEMS } from "@/lib/nav";
import { menuIconFillSvg, menuIconSvg, type MenuIconName } from "@/lib/menu-icons";

const NAMES: MenuIconName[] = [
  "search",
  "timeline",
  "albums",
  "stories",
  "tags",
  "map",
  "settings",
];

describe("menu illustrations", () => {
  it.each(NAMES)("%s is one themeable drawing on the 48 unit grid", (name) => {
    const svg = menuIconSvg(name, 40, { class: "menu-icon" });
    expect(svg).toContain('viewBox="0 0 48 48"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('stroke-width="1.5"');
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toMatch(/#[0-9a-f]{3,6}|rgb|url\(|<style/i);
    expect(svg.length).toBeLessThan(2048);
  });

  it.each(NAMES)("%s draws every element with the one shared line", (name) => {
    const svg = menuIconSvg(name, 30);
    expect(svg.match(/stroke-width=/g)).toHaveLength(1);
    expect(svg).not.toMatch(/stroke-dasharray|transform=|fill="currentColor"/);
  });

  it("has a fill for every section, on the grid of its lines", () => {
    for (const { menuIcon } of [...NAV_ITEMS, ...BOTTOM_BAR_ITEMS]) {
      const svg = menuIconFillSvg(menuIcon, 40);
      expect(svg).toContain('viewBox="0 0 48 48"');
      expect(svg).toContain('fill="currentColor"');
      expect(svg).not.toContain("stroke");
      expect(svg.match(/<path /g)).toHaveLength(2); // the soft tone under the solid one
      expect(svg.indexOf("icon-fill-soft")).toBeLessThan(svg.indexOf("evenodd"));
    }
    expect(menuIconFillSvg("settings", 40)).toBe("");
  });

  it("covers every navigation entry", () => {
    for (const item of BOTTOM_BAR_ITEMS) expect(NAMES).toContain(item.menuIcon);
    for (const item of NAV_ITEMS) expect(NAMES).toContain(item.menuIcon);
  });
});
