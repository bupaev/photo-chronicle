import type { Album, Story } from "@/lib/schema";

/** An album or a story as the palette lists it. */
export type PaletteCollection = { id: string; title: string; count: number };

export type PaletteCollections = {
  albums: PaletteCollection[];
  stories: PaletteCollection[];
};

/** `[id, title, photoCount]`, the compact form in `/data/palette.json`. */
export type CollectionTuple = [id: string, title: string, count: number];

export type PaletteData = { albums: CollectionTuple[]; stories: CollectionTuple[] };

export function toCollectionTuples(
  entries: readonly (Album | Story)[],
): CollectionTuple[] {
  return entries.map((entry) => [entry.id, entry.title, entry.photoIds.length]);
}

function decodeTuples(value: unknown): PaletteCollection[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((tuple: unknown) => {
    if (!Array.isArray(tuple) || tuple.length !== 3) return [];
    const [id, title, count]: unknown[] = tuple;
    if (typeof id !== "string" || id === "" || typeof title !== "string") return [];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return [];
    return [{ id, title, count }];
  });
}

/** Validates the file fetched by the browser; malformed entries are dropped. */
export function decodeCollections(value: unknown): PaletteCollections {
  const record = typeof value === "object" && value !== null ? value : {};
  return {
    albums: decodeTuples("albums" in record ? record.albums : undefined),
    stories: decodeTuples("stories" in record ? record.stories : undefined),
  };
}
