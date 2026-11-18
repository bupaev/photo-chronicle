import { describe, expect, it } from "vitest";
import { dirtyTree } from "./git-state.ts";

describe("dirtyTree", () => {
  it("is clean for nothing, for ignored files and for untracked files outside the code folders", () => {
    expect(dirtyTree("")).toEqual([]);
    expect(dirtyTree("?? notes.md\n?? docs/draft.md\n?? e2e/x.spec.ts\n!! dist/\n")).toEqual([]);
  });

  it("refuses any change of a tracked file, staged or not", () => {
    expect(dirtyTree(" M src/a.ts\nM  scripts/b.ts\n D docs/c.md\nA  .gitignore\nR  old.ts -> docs/new.ts\n")).toEqual([
      "changed: src/a.ts", "changed: scripts/b.ts", "changed: docs/c.md", "changed: .gitignore", "changed: docs/new.ts",
    ]);
  });

  it("refuses an untracked file in a folder that makes the build", () => {
    expect(dirtyTree("?? src/new.ts\n?? pipeline/x/y.ts\n?? gate/lib/z.php\n?? scripts/w.ts\n?? integrations/i.ts\n?? public/f.svg\n")).toHaveLength(6);
    expect(dirtyTree("?? src-notes.md\n")).toEqual([]);
  });
});
