import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The Dosis subset the site ships has no Cyrillic glyphs, so headings in Cyrillic fall back along
 * the `--font-accent` chain. The chain must reach Nunito (which has Cyrillic, loaded in
 * `fonts.scss`) before the system fonts; this reads the source because no unit test can render.
 */

const ROOT = join(import.meta.dirname, "..");
const tokens = readFileSync(join(ROOT, "src/styles/tokens.scss"), "utf8");
const fonts = readFileSync(join(ROOT, "src/styles/fonts.scss"), "utf8");

describe("fonts", () => {
  it("lets Cyrillic headings fall back to Nunito, ahead of the system fonts", () => {
    const chain = /--font-accent:\s*([^;]+);/.exec(tokens)?.[1] ?? "";
    const families = chain.split(",").map((family) => family.trim().replaceAll('"', ""));
    expect(families[0]).toBe("Dosis");
    expect(families[1]).toBe("Nunito");
    expect(families.indexOf("Nunito")).toBeLessThan(families.indexOf("Avenir Next"));
  });

  it("ships a Cyrillic subset of Nunito and none of Dosis", () => {
    expect(fonts).toMatch(/font-family: Nunito;[^}]*unicode-range:[^;]*U\+0400/);
    expect(fonts).not.toMatch(/font-family: Dosis;[^}]*U\+0400/);
  });
});
