import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_KINDS, shortcutGroups } from "../src/lib/shortcuts/registry";

/**
 * A page declares its kind once, as the `page` prop of its layout (`<AppLayout page="grid" …>`),
 * which the layout writes to `data-page`. The layouts require the prop (`astro check` fails
 * without it); this test checks the other direction: every kind the shortcut registry relies on
 * is declared by some page, so a shortcut can never be bound to a kind that no page has.
 */

const PAGES = join(import.meta.dirname, "../src/pages");

function pageFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(path);
    return entry.name.endsWith(".astro") ? [path] : [];
  });
}

const LAYOUT_TAG = /<(?:App|Base)Layout\b[^>]*?\bpage="([^"]+)"/s;

/**
 * `page="…"` on the layout tag of each page, by file. A page that only supplies the routes (a
 * `getStaticPaths`) and renders a `components/**\/*-page.astro` component, the way the album, story
 * and photo pages are shared by the public site and the unlisted sections, declares its kind there.
 */
function declaredKinds(): Map<string, string> {
  const kinds = new Map<string, string>();
  for (const file of pageFiles(PAGES)) {
    const source = readFileSync(file, "utf8");
    const own = LAYOUT_TAG.exec(source)?.[1];
    if (own) {
      kinds.set(file, own);
      continue;
    }
    const shared = /from "@\/components\/([^"]*-page\.astro)"/.exec(source)?.[1];
    if (!shared) continue;
    const kind = LAYOUT_TAG.exec(readFileSync(join(PAGES, "../components", shared), "utf8"))?.[1];
    if (kind) kinds.set(file, kind);
  }
  return kinds;
}

describe("page kinds", () => {
  const declared = declaredKinds();
  const used = new Set(declared.values());

  it("scans every page that has a layout", () => {
    expect(declared.size).toBe(pageFiles(PAGES).length);
  });

  it("only declares known kinds", () => {
    for (const [file, kind] of declared) {
      expect(PAGE_KINDS as readonly string[], file).toContain(kind);
    }
  });

  it("has a page for every kind", () => {
    for (const kind of PAGE_KINDS) expect(used.has(kind), kind).toBe(true);
  });

  it("has a page for every kind the shortcut registry refers to", () => {
    for (const group of shortcutGroups) {
      const kinds = [
        ...group.pages,
        ...group.shortcuts.flatMap((shortcut) =>
          "appliesTo" in shortcut ? shortcut.appliesTo : [],
        ),
      ];
      for (const kind of kinds) expect(used.has(kind), `${group.id}: ${kind}`).toBe(true);
    }
  });
});
