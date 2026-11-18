/**
 * Read-only access to the owner's Lightroom Classic catalogues (`.lrcat`, SQLite), used to find the
 * descriptive metadata of a video: an exported video carries none of it (docs/video-plan.md, Phase 0).
 *
 * - Catalogues are found by folder name under one root (`cat2007-14`, `cat2017usa`, ...), the current
 *   one of a folder is its newest `*.lrcat`; `catalogs.yaml` may name one explicitly.
 * - A catalogue is opened lazily, once, with `node:sqlite` in the `immutable=1` URI mode: the file is
 *   never written and no `-wal`/`-shm` is created. Immutable also means a `-wal` file beside it is NOT
 *   read, so edits Lightroom has not checkpointed yet are invisible (a warning is logged).
 * - The schema is checked on open; a missing table or column is an error, never empty data.
 *
 * The values it returns come from the owner's private catalogue: nothing here logs them.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";
import { z } from "zod";

export class LightroomCatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LightroomCatalogError";
  }
}

const CATALOGS_FILE_NAME = "catalogs.yaml";

type CatalogEntry = {
  /** The folder name (or the explicit file's name), for messages; never a keyword or a name. */
  label: string;
  /** Absolute path of the current `.lrcat`. */
  path: string;
  /** First and last year covered (inclusive). */
  from: number;
  to: number;
};

type VideoLookup = {
  /** The exported file name, e.g. `20260105-PXL_20260105_101112131.mp4`. */
  fileName: string;
  /** The file's QuickTime creation instant (UTC), when known. Only used to break ties. */
  captureTimeUtc?: Date;
  /** The year the video belongs to (capture year); decides which catalogues are asked first. */
  year: number;
};

type VideoLookupResult =
  | {
      status: "found";
      catalogue: string;
      xmp: string;
      keywords: string[];
      hierarchical: string[];
      caption?: string;
      title?: string;
    }
  | { status: "not-found" }
  | { status: "ambiguous"; where: string[] };

type LightroomCatalogs = {
  entries: readonly CatalogEntry[];
  lookupVideo(lookup: VideoLookup): VideoLookupResult;
  close(): void;
};

type Log = (message: string) => void;
type Row = Record<string, unknown>;

/* ------------------------------------------------------------------ discovery */

const FOLDER_RE = /^cat(\d{4})(?:-(\d{4}|\d{2}))?(?![0-9])/i;

/** The years a folder name covers, or null when it does not follow the rule. */
export function parseCatalogFolderName(
  name: string,
): { from: number; to: number } | null {
  const match = FOLDER_RE.exec(name);
  if (!match?.[1]) return null;
  const from = Number(match[1]);
  let to = from;
  const end = match[2];
  if (end) {
    to = end.length === 2 ? Math.floor(from / 100) * 100 + Number(end) : Number(end);
    if (to < from) return null;
  }
  return { from, to };
}

function newestLrcat(dir: string): string | undefined {
  let best: { path: string; mtime: number } | undefined;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // Only regular files named exactly `*.lrcat` (not -wal, -shm, .lock, .lrcat-data).
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".lrcat")) continue;
    const path = join(dir, entry.name);
    const mtime = statSync(path).mtimeMs;
    if (!best || mtime > best.mtime) best = { path, mtime };
  }
  return best?.path;
}

const overridesSchema = z.record(
  z.string().regex(/^\d{4}$/, "keys are years"),
  z.string().min(1),
);

/** `catalogs.yaml`: a map of year to the explicit `.lrcat` path, e.g. `"2017": /path/cat2017.lrcat`. */
function readOverrides(contentDir: string | undefined): Map<number, string> {
  const result = new Map<number, string>();
  if (!contentDir) return result;
  let text: string;
  try {
    text = readFileSync(join(contentDir, CATALOGS_FILE_NAME), "utf8");
  } catch {
    return result;
  }
  const parsed = overridesSchema.safeParse(parse(text) ?? {});
  if (!parsed.success) {
    throw new LightroomCatalogError(
      `${CATALOGS_FILE_NAME}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
    );
  }
  for (const [year, path] of Object.entries(parsed.data))
    result.set(Number(year), resolve(path));
  return result;
}

export function discoverCatalogs(
  root: string,
  options: { contentDir?: string; log?: Log } = {},
): CatalogEntry[] {
  const log = options.log ?? (() => {});
  const entries: CatalogEntry[] = [];
  const overrides = readOverrides(options.contentDir);
  let folders: string[];
  try {
    folders = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch (error) {
    throw new LightroomCatalogError(
      `CHRONICLE_LIGHTROOM_CATALOGS is not readable: ${root} (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  for (const name of folders) {
    const years = parseCatalogFolderName(name);
    if (!years) {
      log(
        `Lightroom catalogues: ignoring folder "${name}" (not cat<YYYY>[-<YY|YYYY>][suffix])`,
      );
      continue;
    }
    const path = newestLrcat(join(root, name));
    if (!path) {
      log(`Lightroom catalogues: no .lrcat directly in "${name}", skipped`);
      continue;
    }
    entries.push({ label: name, path, ...years });
  }
  for (const [year, path] of overrides) {
    // An explicit entry replaces the discovered catalogues that cover only this year.
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry && entry.from === year && entry.to === year) entries.splice(i, 1);
    }
    entries.push({ label: basename(path), path, from: year, to: year });
  }
  return entries;
}

/* ------------------------------------------------------------------ opening and schema */

const REQUIRED_SCHEMA: Record<string, readonly string[]> = {
  AgLibraryFile: ["id_local", "baseName", "extension"],
  Adobe_images: ["id_local", "rootFile", "captureTime", "fileFormat"],
  Adobe_AdditionalMetadata: ["image", "xmp"],
  AgLibraryKeywordImage: ["image", "tag"],
  AgLibraryKeyword: ["id_local", "name", "parent"],
  AgLibraryIPTC: ["image", "caption"],
};

function checkSchema(db: DatabaseSync, label: string): void {
  for (const [table, columns] of Object.entries(REQUIRED_SCHEMA)) {
    const present = new Set(
      db
        .prepare(`SELECT name FROM pragma_table_info('${table}')`)
        .all()
        .map((row) => String(row["name"])),
    );
    if (present.size === 0) {
      throw new LightroomCatalogError(
        `Lightroom catalogue ${label}: table ${table} is missing`,
      );
    }
    for (const column of columns) {
      if (!present.has(column)) {
        throw new LightroomCatalogError(
          `Lightroom catalogue ${label}: column ${table}.${column} is missing`,
        );
      }
    }
  }
}

function openReadOnly(entry: CatalogEntry, log: Log): DatabaseSync {
  const url = `${pathToFileURL(entry.path).href}?immutable=1`;
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(url, { readOnly: true });
  } catch (error) {
    throw new LightroomCatalogError(
      `Lightroom catalogue ${entry.label} cannot be opened: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    checkSchema(db, entry.label);
  } catch (error) {
    db.close();
    throw error;
  }
  try {
    if (statSync(`${entry.path}-wal`).size > 0) {
      log(
        `Lightroom catalogue ${entry.label}: a non-empty -wal file exists; changes not yet checkpointed are not visible (close Lightroom first)`,
      );
    }
  } catch {
    // no -wal: nothing to warn about
  }
  return db;
}

/* ------------------------------------------------------------------ matching */

/** Candidate catalogue base names for an exported file: the stem, and the stem without `YYYYMMDD-`. */
function candidateBaseNames(fileName: string): {
  names: string[];
  extension: string;
} {
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  const names = [stem];
  const stripped = /^\d{8}-(.+)$/.exec(stem)?.[1];
  if (stripped) names.push(stripped);
  return { names: names.map((n) => n.toLowerCase()), extension };
}

type Candidate = { imageId: number; captureTime: string | null };

/**
 * Lightroom's captureTime is wall time without a zone ("2026-01-12T14:58:58.028"); the file's
 * QuickTime date is UTC. The zone is unknown, so the time never accepts a match. It only breaks a
 * tie: the wall time read as UTC must differ from the file's instant by a whole number of quarter
 * hours (every real zone offset) plus at most 2 s of rounding. Exactly one such candidate wins.
 */
function pickByTime(
  candidates: Candidate[],
  utc: Date | undefined,
): Candidate | undefined {
  if (!utc) return undefined;
  const near = candidates.filter((c) => {
    if (!c.captureTime) return false;
    const wall = Date.parse(`${c.captureTime}Z`);
    if (Number.isNaN(wall)) return false;
    const rem = Math.abs(wall - utc.getTime()) % 900_000;
    return Math.min(rem, 900_000 - rem) <= 2000;
  });
  return near.length === 1 ? near[0] : undefined;
}

function decodeXmp(blob: unknown): string | undefined {
  if (!(blob instanceof Uint8Array) || blob.length <= 4) return undefined;
  return inflateSync(blob.subarray(4)).toString("utf8");
}

function xmlUnescape(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function xmpTitle(xmp: string): string | undefined {
  const block = /<dc:title>([\s\S]*?)<\/dc:title>/.exec(xmp)?.[1];
  const item = block ? /<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/.exec(block)?.[1] : undefined;
  const text = item ? xmlUnescape(item).trim() : "";
  return text || undefined;
}

function findCandidates(
  db: DatabaseSync,
  names: string[],
  extension: string,
): Candidate[] {
  const marks = names.map(() => "?").join(",");
  const rows: Row[] = db
    .prepare(
      `SELECT i.id_local AS id, i.captureTime AS captureTime
         FROM AgLibraryFile f
         JOIN Adobe_images i ON i.rootFile = f.id_local
        WHERE lower(f.baseName) IN (${marks}) AND lower(f.extension) = ? AND i.fileFormat = 'VIDEO'`,
    )
    .all(...names, extension);
  return rows.map((r) => ({
    imageId: Number(r["id"]),
    captureTime: typeof r["captureTime"] === "string" ? r["captureTime"] : null,
  }));
}

type Details = Omit<
  Extract<VideoLookupResult, { status: "found" }>,
  "status" | "catalogue"
>;

function readDetails(db: DatabaseSync, imageId: number): Details {
  const meta = db
    .prepare("SELECT xmp FROM Adobe_AdditionalMetadata WHERE image = ?")
    .get(imageId);
  const xmp = decodeXmp(meta?.["xmp"]);
  if (xmp === undefined) {
    throw new LightroomCatalogError(
      `Lightroom catalogue: image ${imageId} has no XMP in Adobe_AdditionalMetadata`,
    );
  }
  const keywordRows = db
    .prepare(
      `SELECT k.id_local AS id FROM AgLibraryKeywordImage ki
         JOIN AgLibraryKeyword k ON k.id_local = ki.tag WHERE ki.image = ?`,
    )
    .all(imageId);
  const parentStmt = db.prepare(
    "SELECT name, parent FROM AgLibraryKeyword WHERE id_local = ?",
  );
  const keywords: string[] = [];
  const hierarchical: string[] = [];
  for (const { id } of keywordRows) {
    const chain: string[] = [];
    let current: unknown = id;
    // Walk up the parent chain; the nameless root keyword ends it. The depth cap guards cycles.
    for (let depth = 0; typeof current === "number" && depth < 32; depth++) {
      const row = parentStmt.get(current);
      if (!row) break;
      const name = row["name"];
      if (typeof name === "string" && name !== "") chain.unshift(name);
      current = row["parent"];
    }
    const leaf = chain[chain.length - 1];
    if (leaf === undefined) continue;
    keywords.push(leaf);
    hierarchical.push(chain.join("|"));
  }
  const iptc = db
    .prepare("SELECT caption FROM AgLibraryIPTC WHERE image = ?")
    .get(imageId);
  const rawCaption = iptc?.["caption"];
  const caption = typeof rawCaption === "string" ? rawCaption.trim() : "";
  const title = xmpTitle(xmp);
  return {
    xmp,
    keywords,
    hierarchical,
    ...(caption ? { caption } : {}),
    ...(title ? { title } : {}),
  };
}

/** 0: the catalogue covers `year`; 1: it covers year-1 or year+1; 2: any other. */
function rankOf(entry: CatalogEntry, year: number): 0 | 1 | 2 {
  if (entry.from <= year && year <= entry.to) return 0;
  if (entry.from <= year + 1 && year - 1 <= entry.to) return 1;
  return 2;
}

/** Catalogues covering `year` first, then `year`±1, then the rest; stable within a group. */
export function orderCatalogs(
  entries: readonly CatalogEntry[],
  year: number,
): CatalogEntry[] {
  return [...entries].sort((a, b) => rankOf(a, year) - rankOf(b, year));
}

/**
 * Lookup order: the groups of `orderCatalogs` one after the other. Inside the first group that has
 * any match, exactly one catalogue with exactly one match wins; matches in two catalogues, or
 * several in one that the time cannot separate, are ambiguous.
 */
export function openLightroomCatalogs(
  root: string,
  options: { contentDir?: string; log?: Log } = {},
): LightroomCatalogs {
  const log = options.log ?? (() => {});
  const entries = discoverCatalogs(root, options);
  const open = new Map<string, DatabaseSync>();

  const dbFor = (entry: CatalogEntry): DatabaseSync => {
    let db = open.get(entry.path);
    if (!db) {
      db = openReadOnly(entry, log);
      open.set(entry.path, db);
    }
    return db;
  };

  return {
    entries,
    lookupVideo({ fileName, captureTimeUtc, year }) {
      const { names, extension } = candidateBaseNames(fileName);
      for (const group of [0, 1, 2]) {
        const hits: { entry: CatalogEntry; imageId: number }[] = [];
        const unresolved: string[] = [];
        for (const entry of entries.filter((e) => rankOf(e, year) === group)) {
          const candidates = findCandidates(dbFor(entry), names, extension);
          const single = candidates.length === 1 ? candidates[0] : undefined;
          const winner = single ?? pickByTime(candidates, captureTimeUtc);
          if (winner) hits.push({ entry, imageId: winner.imageId });
          else if (candidates.length > 1) unresolved.push(entry.label);
        }
        if (hits.length + unresolved.length === 0) continue;
        const only = hits[0];
        if (hits.length === 1 && unresolved.length === 0 && only) {
          return {
            status: "found",
            catalogue: only.entry.label,
            ...readDetails(dbFor(only.entry), only.imageId),
          };
        }
        return {
          status: "ambiguous",
          where: [...hits.map((h) => h.entry.label), ...unresolved],
        };
      }
      return { status: "not-found" };
    },
    close() {
      for (const db of open.values()) db.close();
      open.clear();
    },
  };
}
