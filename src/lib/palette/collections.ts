import type { Album, Story } from "@/lib/schema";
import { decodeList } from "@/lib/wire";

/** An album or a story as the palette lists it. */
export type PaletteCollection = { id: string; title: string; count: number };

export type PaletteCollections = {
  albums: PaletteCollection[];
  stories: PaletteCollection[];
};

/** `[id, title, photoCount]`, the compact form in `/data/palette.json`. */
type CollectionTuple = [id: string, title: string, count: number];

export type PaletteData = { albums: CollectionTuple[]; stories: CollectionTuple[] };

export function toCollectionTuples(
  entries: readonly (Album | Story)[],
): CollectionTuple[] {
  return entries.map((entry) => [entry.id, entry.title, entry.photoIds.length]);
}

function decodeTuple(tuple: unknown): PaletteCollection | null {
  if (!Array.isArray(tuple) || tuple.length !== 3) return null;
  const [id, title, count]: unknown[] = tuple;
  if (typeof id !== "string" || id === "" || typeof title !== "string") return null;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return null;
  return { id, title, count };
}

/** Validates the file fetched by the browser (see `decodeList`: a bad entry is dropped, a bad file throws). */
export function decodeCollections(value: unknown): PaletteCollections {
  if (typeof value !== "object" || value === null) throw new Error("palette file: expected an object");
  return {
    albums: decodeList("albums" in value ? value.albums : undefined, decodeTuple, "palette albums"),
    stories: decodeList("stories" in value ? value.stories : undefined, decodeTuple, "palette stories"),
  };
}
