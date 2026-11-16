import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { allShortcuts } from "../src/lib/shortcuts/registry";

/**
 * The shortcut registry and the code that handles it must not drift apart: every shortcut the
 * dispatcher handles has exactly one `onShortcut("<id>"` registration under `src/scripts`, no
 * registration names an id the registry does not have, and the overlay keys (`toggles`) are the
 * ones the overlay host registers from the registry itself.
 */

const SCRIPTS = join(import.meta.dirname, "../src/scripts");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

/** Ids passed to `onShortcut("…"` as a literal, with the file that registers them. */
function registrations(): { id: string; file: string }[] {
  return sources(SCRIPTS).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/\bonShortcut\(\s*"([^"]+)"/g)].map((match) => ({
      id: match[1] ?? "",
      file,
    })),
  );
}

function overlayIds(): string[] {
  const text = readFileSync(join(SCRIPTS, "overlays/registry.ts"), "utf8");
  return [...text.matchAll(/\{\s*id:\s*"([^"]+)"/g)].map((match) => match[1] ?? "");
}

describe("shortcut handlers", () => {
  const shortcuts = allShortcuts();
  const found = registrations();

  it("registers every shortcut the dispatcher handles exactly once", () => {
    for (const shortcut of shortcuts) {
      if (shortcut.handled !== "dispatcher" || shortcut.toggles !== undefined) continue;
      const files = found.filter((entry) => entry.id === shortcut.id);
      expect(files.length, `onShortcut("${shortcut.id}")`).toBe(1);
    }
  });

  it("registers nothing for shortcuts that widgets and gestures own, or for unknown ids", () => {
    const known = new Map(shortcuts.map((shortcut) => [shortcut.id, shortcut]));
    for (const { id, file } of found) {
      const shortcut = known.get(id);
      expect(shortcut, `unknown shortcut "${id}" in ${file}`).toBeDefined();
      expect(shortcut?.handled, `"${id}" is not handled by the dispatcher`).toBe("dispatcher");
      expect(shortcut?.toggles, `"${id}" is registered by the overlay host`).toBeUndefined();
    }
  });

  it("scans something (the scan itself works)", () => {
    expect(found.length).toBeGreaterThan(10);
  });

  it("has overlay keys that name a registered overlay and are handled by the dispatcher", () => {
    const overlays = overlayIds();
    expect(overlays.length).toBeGreaterThan(0);
    for (const shortcut of shortcuts) {
      if (shortcut.toggles !== undefined) {
        expect(overlays, `${shortcut.id} toggles`).toContain(shortcut.toggles);
        expect(shortcut.handled, shortcut.id).toBe("dispatcher");
      }
      if (shortcut.scope !== undefined) {
        expect(overlays, `${shortcut.id} scope`).toContain(shortcut.scope);
      }
    }
  });
});
