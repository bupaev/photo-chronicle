import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRegistry, loadPeople, normalizeName, parsePeople, PeopleError } from "./people.ts";

describe("normalizeName", () => {
  it("ignores case, spaces and the Unicode normal form", () => {
    expect(normalizeName("  ADA   Testova ")).toBe("ada testova");
    expect(normalizeName("Zoë")).toBe(normalizeName("Zoë"));
  });
});

describe("parsePeople", () => {
  it("reads entries, defaulting the id to the slug and public to false", () => {
    const entries = parsePeople(
      "- name: Ada Testova\n  public: true\n- name: Цветана Пример\n- { name: Boris Primerov, id: boris }\n",
      "people.yaml",
    );
    expect(entries).toEqual([
      { name: "Ada Testova", id: "ada-testova", public: true },
      { name: "Цветана Пример", id: "tsvetana-primer", public: false },
      { name: "Boris Primerov", id: "boris", public: false },
    ]);
  });

  it("treats an empty file as an empty registry", () => {
    expect(parsePeople("", "people.yaml")).toEqual([]);
  });

  it("rejects what could silently publish a person", () => {
    expect(() => parsePeople("- name: A\n  public: yes please\n", "p.yaml")).toThrow(PeopleError);
    expect(() => parsePeople("people:\n  - name: A\n", "p.yaml")).toThrow(/list/);
    expect(() => parsePeople("- name: A\n- name: a\n", "p.yaml")).toThrow(/twice/);
    expect(() => parsePeople("- {name: A, id: x}\n- {name: B, id: x}\n", "p.yaml")).toThrow(/id "x"/);
    expect(() => parsePeople("- {name: A, id: Not A Slug}\n", "p.yaml")).toThrow(PeopleError);
    expect(() => parsePeople("- [unclosed\n", "p.yaml")).toThrow(/YAML/);
  });
});

describe("registry", () => {
  const registry = createRegistry([
    { id: "ada", name: "Ada Testova", public: true },
    { id: "boris", name: "Boris Primerov", public: false },
  ]);

  it("finds names ignoring case and form, and allows only the allowlist", () => {
    expect(registry.find("ada TESTOVA")?.id).toBe("ada");
    expect(registry.isAllowed("Ada Testova")).toBe(true);
    expect(registry.isAllowed("Boris Primerov")).toBe(false);
    expect(registry.isAllowed("Somebody Else")).toBe(false);
  });

  it("gives an unknown name an id made from it", () => {
    expect(registry.idOf("Ada Testova")).toBe("ada");
    expect(registry.idOf("Иван Пример")).toBe("ivan-primer");
    expect(registry.idOf("山田")).toMatch(/^p-[0-9a-f]{8}$/);
  });
});

describe("loadPeople", () => {
  it("treats a missing file as an empty registry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "chronicle-people-"));
    try {
      expect((await loadPeople(join(dir, "people.yaml"))).entries).toEqual([]);
      await writeFile(join(dir, "people.yaml"), "- name: Ada Testova\n  public: true\n");
      expect((await loadPeople(join(dir, "people.yaml"))).isAllowed("Ada Testova")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
