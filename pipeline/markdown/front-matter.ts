import { parse } from "yaml";
import { z } from "zod";
import type { Visibility } from "../../src/lib/media-spec.ts";
import { isValidDate } from "../folder-name.ts";

type SplitDocument = { yaml: string; body: string };

/** Splits `---` delimited YAML from the markdown body; null when there is no front matter. */
export function splitFrontMatter(text: string): SplitDocument | null {
  const source = text.replace(/^﻿/, "");
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) return null;
  return { yaml: match[1] ?? "", body: source.slice(match[0].length) };
}

/** YAML scalars such as `title: 1984` are numbers; the fields are text either way. */
const text = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().min(1));

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be an ISO date like 2026-09-10")
  .refine((value) => {
    const [year = 0, month = 0, day = 0] = value.split("-").map(Number);
    return isValidDate(year, month, day);
  }, "is not a real date");

const photoNames = z
  .union([z.string(), z.array(z.string())])
  .transform((value) => (typeof value === "string" ? [value] : value))
  .transform((names) => names.map((name) => name.trim()).filter((name) => name !== ""));

const frontMatterSchema = z.looseObject({
  title: text,
  subtitle: text.optional(),
  date: isoDate.optional(),
  place: text.optional(),
  "main-photos": photoNames.optional(),
  type: z.enum(["event", "place", "story"]).default("event"),
  coordinates: text.optional(),
  visibility: z.enum(["public", "unlisted", "private"]).default("public"),
});

const KNOWN_KEYS = new Set([
  "title",
  "subtitle",
  "date",
  "place",
  "main-photos",
  "type",
  "coordinates",
  "visibility",
]);

export type CollectionType = "event" | "place" | "story";

export type FrontMatter = {
  title: string;
  subtitle?: string;
  /** ISO date; absent when the file does not set it (the folder date applies). */
  date?: string;
  place?: string;
  mainPhotos: string[];
  type: CollectionType;
  coordinates?: { lat: number; lon: number };
  /** Who may see the album or story and its photos; `public` when the file does not say. */
  visibility: Visibility;
};

type ParsedDocument =
  | { ok: true; meta: FrontMatter; body: string; warnings: string[] }
  | { ok: false; error: string };

/** "43.66,51.14" → `{ lat, lon }`; undefined when it is not two numbers within range. */
export function parseCoordinates(value: string): FrontMatter["coordinates"] {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
  if (!match) return undefined;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { lat, lon };
}

/**
 * Parses an album or story file. Problems that make the file unusable (no front matter, no
 * title, a bad date or type) are errors; unknown keys and bad coordinates are warnings.
 */
export function parseDocument(source: string, file: string): ParsedDocument {
  const split = splitFrontMatter(source);
  if (!split) {
    return {
      ok: false,
      error: `${file}: no front matter (expected --- ... --- at the top)`,
    };
  }
  let raw: unknown;
  try {
    raw = parse(split.yaml);
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return { ok: false, error: `${file}: front matter is not valid YAML: ${message}` };
  }
  const parsed = frontMatterSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "front matter"} ${issue.message}`)
      .join("; ");
    return { ok: false, error: `${file}: invalid front matter: ${issues}` };
  }

  const warnings: string[] = [];
  const data = parsed.data;
  for (const key of Object.keys(data)) {
    if (KNOWN_KEYS.has(key)) continue;
    // A misspelt `visibility` would silently publish what the owner meant to hide.
    if (/vis|priv|unlist|public|hidden/i.test(key)) {
      return {
        ok: false,
        error: `${file}: unknown front matter key "${key}" (did you mean "visibility"?)`,
      };
    }
    warnings.push(`${file}: unknown front matter key "${key}" ignored`);
  }
  let coordinates: FrontMatter["coordinates"];
  if (data.coordinates !== undefined) {
    coordinates = parseCoordinates(data.coordinates);
    if (!coordinates) {
      warnings.push(
        `${file}: coordinates "${data.coordinates}" are not "lat,lon", ignored`,
      );
    }
  }
  const meta: FrontMatter = {
    title: data.title,
    mainPhotos: data["main-photos"] ?? [],
    type: data.type,
    visibility: data.visibility,
    ...(data.subtitle === undefined ? {} : { subtitle: data.subtitle }),
    ...(data.date === undefined ? {} : { date: data.date }),
    ...(data.place === undefined ? {} : { place: data.place }),
    ...(coordinates === undefined ? {} : { coordinates }),
  };
  return { ok: true, meta, body: split.body, warnings };
}
