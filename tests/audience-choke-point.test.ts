import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The audience filter is the one choke point (docs/access-control.md): `lib/audience.ts` decides
 * what is visible and `lib/build/chronicle.ts` is the only reader of the index. These checks scan
 * the source for the two ways that could silently stop being true: a page, component or script
 * that reads the content collection itself, and one that looks at visibility or at who is in a
 * photo (a page must never filter on its own: it would be a second, unreviewed policy).
 */

const SRC = join(import.meta.dirname, "../src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(ts|astro)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
  });
}

const rel = (file: string) => relative(SRC, file);

describe("the audience filter", () => {
  it("is the only way to the index: nothing but the chronicle module reads the collection", () => {
    const readers = files(SRC)
      .filter((file) => /astro:content/.test(readFileSync(file, "utf8")))
      .map(rel)
      .sort();
    expect(readers).toEqual(["content.config.ts", "lib/build/chronicle.ts"]);
  });

  it("applies publicView to the index it loads", () => {
    const source = readFileSync(join(SRC, "lib/build/chronicle.ts"), "utf8");
    expect(source).toMatch(/publicView\(entry\.data/);
    expect(source).toMatch(/unlistedSections\(entry\.data/);
  });

  it("keeps pages, components, layouts and scripts from reading access fields", () => {
    const forbidden = /\.(visibility|visibilityReasons|people|faces|unlistedSlug)\b|["']private\//;
    const offenders: string[] = [];
    for (const dir of ["pages", "components", "layouts", "scripts"]) {
      for (const file of files(join(SRC, dir))) {
        const source = readFileSync(file, "utf8");
        if (forbidden.test(source)) offenders.push(rel(file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
