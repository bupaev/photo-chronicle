import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  copyFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  type LightroomCatalogs,
  type VideoLookup,
  type VideoLookupResult,
  LightroomCatalogError,
  discoverCatalogs,
  openLightroomCatalogs,
  orderCatalogs,
  parseCatalogFolderName,
} from "./lightroom-catalog.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "lrcat-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function xmpBlob(xmp: string): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(Buffer.byteLength(xmp));
  return Buffer.concat([head, deflateSync(Buffer.from(xmp))]);
}

type Video = {
  base: string;
  ext?: string;
  time?: string;
  format?: string;
  keywords?: number[];
  caption?: string;
  title?: string;
};

/** A tiny synthetic catalogue. Keywords: 1 root (nameless), 2 People (1), 3 Ada Example (2), 4 Private (1). */
function makeCatalog(path: string, videos: Video[], dropTable?: string): void {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE AgLibraryFile (id_local INTEGER PRIMARY KEY, baseName, extension);
    CREATE TABLE Adobe_images (id_local INTEGER PRIMARY KEY, rootFile, captureTime, fileFormat);
    CREATE TABLE Adobe_AdditionalMetadata (id_local INTEGER PRIMARY KEY, image, xmp BLOB);
    CREATE TABLE AgLibraryKeywordImage (id_local INTEGER PRIMARY KEY, image, tag);
    CREATE TABLE AgLibraryKeyword (id_local INTEGER PRIMARY KEY, name, parent);
    CREATE TABLE AgLibraryIPTC (id_local INTEGER PRIMARY KEY, image, caption);
    INSERT INTO AgLibraryKeyword VALUES (1, NULL, NULL), (2, 'People', 1), (3, 'Ada Example', 2), (4, 'Private', 1);
  `);
  videos.forEach((v, i) => {
    const id = i + 1;
    db.prepare("INSERT INTO AgLibraryFile VALUES (?, ?, ?)").run(
      id,
      v.base,
      v.ext ?? "MP4",
    );
    db.prepare("INSERT INTO Adobe_images VALUES (?, ?, ?, ?)").run(
      id,
      id,
      v.time ?? "2026-01-12T14:58:58",
      v.format ?? "VIDEO",
    );
    const title = v.title
      ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${v.title}</rdf:li></rdf:Alt></dc:title>`
      : "";
    db.prepare("INSERT INTO Adobe_AdditionalMetadata (image, xmp) VALUES (?, ?)").run(
      id,
      xmpBlob(`<x:xmpmeta>${title}</x:xmpmeta>`),
    );
    for (const tag of v.keywords ?? []) {
      db.prepare("INSERT INTO AgLibraryKeywordImage (image, tag) VALUES (?, ?)").run(
        id,
        tag,
      );
    }
    db.prepare("INSERT INTO AgLibraryIPTC (image, caption) VALUES (?, ?)").run(
      id,
      v.caption ?? null,
    );
  });
  if (dropTable) db.exec(`DROP TABLE ${dropTable}`);
  db.close();
}

function folder(name: string, videos: Video[], lrcat = `${name}.lrcat`): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, lrcat);
  makeCatalog(path, videos);
  return path;
}

describe("folder names", () => {
  it.each([
    ["cat2015", 2015, 2015],
    ["cat2007-14", 2007, 2014],
    ["cat2023-25", 2023, 2025],
    ["cat2020-2022", 2020, 2022],
    ["cat2017usa", 2017, 2017],
  ])("%s covers %i to %i", (name, from, to) => {
    expect(parseCatalogFolderName(name)).toEqual({ from, to });
  });

  it.each(["catalog", "cat20", "Backups", "cat2014-07", "cat20155"])(
    "ignores %s",
    (name) => {
      expect(parseCatalogFolderName(name)).toBeNull();
    },
  );
});

describe("discovery", () => {
  it("takes the newest .lrcat and ignores subfolders, companion files and other folders", () => {
    const old = folder("cat2026", [], "cat2026-v13.lrcat");
    utimesSync(old, new Date(2020, 0, 1), new Date(2020, 0, 1));
    const current = join(root, "cat2026", "cat2026.lrcat");
    makeCatalog(current, []);
    mkdirSync(join(root, "cat2026", "Backups"));
    writeFileSync(join(root, "cat2026", "Backups", "newest.lrcat"), "x");
    writeFileSync(join(root, "cat2026", "newest.lrcat-wal"), "x");
    writeFileSync(join(root, "cat2026", "newest.lrcat.lock"), "x");
    mkdirSync(join(root, "cat2026", "newest.lrcat-data"));
    folder("cat2007-14", []);
    mkdirSync(join(root, "Misc"));
    const log: string[] = [];
    const entries = discoverCatalogs(root, { log: (m) => log.push(m) });
    expect(entries.map((e) => [e.label, e.from, e.to])).toEqual([
      ["cat2007-14", 2007, 2014],
      ["cat2026", 2026, 2026],
    ]);
    expect(entries[1]?.path).toBe(current);
    expect(log.some((m) => m.includes("Misc"))).toBe(true);
  });

  it("applies catalogs.yaml", () => {
    folder("cat2026", []);
    const content = mkdtempSync(join(tmpdir(), "lrcontent-"));
    const explicit = join(root, "elsewhere.lrcat");
    makeCatalog(explicit, []);
    writeFileSync(join(content, "catalogs.yaml"), `"2026": ${explicit}\n`);
    const entries = discoverCatalogs(root, { contentDir: content });
    rmSync(content, { recursive: true });
    expect(entries.map((e) => e.path)).toEqual([explicit]);
  });
});

describe("ordering", () => {
  it("puts the year first, then its neighbours, then the rest", () => {
    const e = (label: string, from: number, to = from) => ({
      label,
      path: label,
      from,
      to,
    });
    const ordered = orderCatalogs(
      [e("old", 2020), e("range", 2023, 2025), e("next", 2027), e("year", 2026)],
      2026,
    );
    expect(ordered.map((x) => x.label)).toEqual(["year", "range", "next", "old"]);
  });
});

describe("lookupVideo", () => {
  it("finds a video by the prefixed export name and reads its metadata", () => {
    folder("cat2026", [
      {
        base: "PXL_20260105_101112131",
        ext: "mp4",
        keywords: [3, 4],
        caption: "A caption",
        title: "Snow &amp; Fog",
      },
      { base: "PXL_20260105_101112131", ext: "JPG", format: "JPG" },
    ]);
    const cats = openLightroomCatalogs(root);
    const r = cats.lookupVideo({
      fileName: "20260105-PXL_20260105_101112131.MP4",
      year: 2026,
    });
    cats.close();
    expect(r).toMatchObject({
      status: "found",
      catalogue: "cat2026",
      keywords: ["Ada Example", "Private"],
      hierarchical: ["People|Ada Example", "Private"],
      caption: "A caption",
      title: "Snow & Fog",
    });
    expect(r.status === "found" && r.xmp).toContain("<x:xmpmeta>");
  });

  it("also matches the full stem, and only video rows with the same extension", () => {
    folder("cat2026", [{ base: "20260112-clip" }, { base: "other", format: "RAW" }]);
    const cats = openLightroomCatalogs(root);
    expect(cats.lookupVideo({ fileName: "20260112-clip.mp4", year: 2026 }).status).toBe(
      "found",
    );
    expect(cats.lookupVideo({ fileName: "20260112-other.mp4", year: 2026 })).toEqual({
      status: "not-found",
    });
    expect(cats.lookupVideo({ fileName: "20260112-clip.mov", year: 2026 })).toEqual({
      status: "not-found",
    });
    cats.close();
  });

  it("uses the capture time only to break a tie, allowing for a zone offset", () => {
    folder("cat2026", [
      { base: "dup", time: "2026-01-12T14:58:58.028" },
      { base: "dup", time: "2026-01-12T20:00:00" },
    ]);
    const cats = openLightroomCatalogs(root);
    const at = (iso: string) =>
      cats.lookupVideo({ fileName: "dup.mp4", year: 2026, captureTimeUtc: new Date(iso) })
        .status;
    expect(at("2026-01-12T13:58:59Z")).toBe("found"); // wall 14:58:58 is +01:00 of this UTC
    expect(at("2026-01-12T03:07:00Z")).toBe("ambiguous");
    expect(cats.lookupVideo({ fileName: "dup.mp4", year: 2026 }).status).toBe(
      "ambiguous",
    );
    cats.close();
  });

  it("is ambiguous for matches in two catalogues and prefers the year, then the neighbour", () => {
    folder("cat2025", [{ base: "m" }]);
    folder("cat2024-26", [{ base: "a" }]);
    folder("cat2026", [{ base: "a" }, { base: "b" }]);
    folder("cat2020", [{ base: "m" }, { base: "z" }]);
    const cats = openLightroomCatalogs(root);
    expect(cats.lookupVideo({ fileName: "a.mp4", year: 2026 })).toEqual({
      status: "ambiguous",
      where: ["cat2024-26", "cat2026"],
    });
    expect(cats.lookupVideo({ fileName: "b.mp4", year: 2026 })).toMatchObject({
      status: "found",
      catalogue: "cat2026",
    });
    // New Year: found in the previous year's catalogue (neighbour) before the far one.
    expect(cats.lookupVideo({ fileName: "m.mp4", year: 2026 })).toMatchObject({
      status: "found",
      catalogue: "cat2025",
    });
    expect(cats.lookupVideo({ fileName: "z.mp4", year: 2026 })).toMatchObject({
      status: "found",
      catalogue: "cat2020",
    });
    cats.close();
  });
});

describe("read-only", () => {
  it("never writes the file or creates -wal/-shm", () => {
    const path = folder("cat2026", [{ base: "x" }]);
    const before = readFileSync(path);
    const mtime = statSync(path).mtimeMs;
    const cats = openLightroomCatalogs(root);
    cats.lookupVideo({ fileName: "x.mp4", year: 2026 });
    cats.close();
    expect(readFileSync(path).equals(before)).toBe(true);
    expect(statSync(path).mtimeMs).toBe(mtime);
    expect(readdirSync(join(root, "cat2026"))).toEqual(["cat2026.lrcat"]);
  });
});

describe("schema check", () => {
  it("names the catalogue and the missing table", () => {
    mkdirSync(join(root, "cat2026"));
    makeCatalog(join(root, "cat2026", "cat2026.lrcat"), [], "AgLibraryIPTC");
    const cats = openLightroomCatalogs(root);
    expect(() => cats.lookupVideo({ fileName: "x.mp4", year: 2026 })).toThrow(
      new LightroomCatalogError(
        "Lightroom catalogue cat2026: table AgLibraryIPTC is missing",
      ),
    );
    cats.close();
  });

  it("names a missing column", () => {
    mkdirSync(join(root, "cat2026"));
    const db = new DatabaseSync(join(root, "cat2026", "cat2026.lrcat"));
    db.exec("CREATE TABLE AgLibraryFile (id_local, baseName)");
    db.close();
    const cats = openLightroomCatalogs(root);
    expect(() => cats.lookupVideo({ fileName: "x.mp4", year: 2026 })).toThrow(
      /cat2026: column AgLibraryFile.extension is missing/,
    );
    cats.close();
  });
});

describe("a pending WAL (Lightroom open)", () => {
  const snapshot = (dir: string) =>
    readdirSync(dir).map((n) => [
      n,
      statSync(join(dir, n)).size,
      statSync(join(dir, n)).mtimeMs,
    ]);

  /** A writer that keeps the WAL uncheckpointed, with one video that exists only in the WAL. */
  function withWal(): { writer: DatabaseSync; dir: string } {
    const path = folder("cat2026", [{ base: "old" }]);
    const writer = new DatabaseSync(path);
    writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
    writer.exec(`
      INSERT INTO AgLibraryFile VALUES (99, 'fresh', 'MP4');
      INSERT INTO Adobe_images VALUES (99, 99, '2026-01-12T10:00:00', 'VIDEO');
      INSERT INTO Adobe_AdditionalMetadata (image, xmp) VALUES (99, x'00000000');
      INSERT INTO AgLibraryKeywordImage (image, tag) VALUES (99, 4);
    `);
    return { writer, dir: join(root, "cat2026") };
  }

  it("reads committed WAL frames without touching the folder", () => {
    const { writer, dir } = withWal();
    expect(statSync(join(dir, "cat2026.lrcat-wal")).size).toBeGreaterThan(0);
    const before = snapshot(dir);
    const cats = openLightroomCatalogs(root);
    // the WAL-only row matches (proved by the XMP error: its blob is a stub); the old row is found
    expect(() => cats.lookupVideo({ fileName: "fresh.mp4", year: 2026 })).toThrow(
      /no XMP/,
    );
    expect(cats.lookupVideo({ fileName: "old.mp4", year: 2026 }).status).toBe("found");
    cats.close();
    expect(snapshot(dir)).toEqual(before);
    writer.close();
  });

  it("is unavailable, and creates nothing, when the -shm file is missing", () => {
    const { writer, dir } = withWal();
    const copy = join(root, "cat2027");
    mkdirSync(copy);
    copyFileSync(join(dir, "cat2026.lrcat"), join(copy, "cat2027.lrcat"));
    copyFileSync(join(dir, "cat2026.lrcat-wal"), join(copy, "cat2027.lrcat-wal"));
    rmSync(dir, { recursive: true });
    writer.close();
    const before = snapshot(copy);
    const log: string[] = [];
    const cats = openLightroomCatalogs(root, { log: (m) => log.push(m) });
    const r = cats.lookupVideo({ fileName: "old.mp4", year: 2027 });
    cats.lookupVideo({ fileName: "old.mp4", year: 2027 });
    cats.close();
    expect(r).toMatchObject({ status: "unavailable", catalogue: "cat2027" });
    expect(log.filter((m) => m.includes("close Lightroom and run again"))).toHaveLength(
      1,
    );
    expect(snapshot(copy)).toEqual(before);
  });
});

describe("schema log", () => {
  it("logs the DB version when it is known", () => {
    const path = folder("cat2026", []);
    const db = new DatabaseSync(path);
    db.exec(
      "CREATE TABLE Adobe_variablesTable (name, value); INSERT INTO Adobe_variablesTable VALUES ('Adobe_DBVersion', '1504001')",
    );
    db.close();
    const log: string[] = [];
    const cats = openLightroomCatalogs(root, { log: (m) => log.push(m) });
    cats.lookupVideo({ fileName: "x.mp4", year: 2026 });
    cats.close();
    expect(log.some((m) => m.includes("DB version 1504001"))).toBe(true);
  });
});

describe("wiring types", () => {
  it("describe the lookup contract", () => {
    const entry: CatalogEntry = {
      label: "cat2026",
      path: "/x/cat2026.lrcat",
      from: 2026,
      to: 2026,
    };
    const lookup: VideoLookup = { fileName: "a.mp4", year: entry.from };
    const unavailable: VideoLookupResult = {
      status: "unavailable",
      catalogue: "c",
      reason: "r",
    };
    const reader: Pick<LightroomCatalogs, "lookupVideo"> = {
      lookupVideo: () => unavailable,
    };
    expect(reader.lookupVideo(lookup).status).toBe("unavailable");
  });
});
