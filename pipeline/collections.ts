import { ACCESS_POLICY_VERSION, INDEX_FORMAT_VERSION } from "../src/lib/schema.ts";
import type { Album, ChronicleIndex, Person, Photo, Story } from "../src/lib/schema.ts";
import type { Visibility } from "../src/lib/media-spec.ts";
import { albumId, photoIdFromFileName } from "./ids.ts";
import { parseDocument } from "./markdown/front-matter.ts";
import type { CollectionType, FrontMatter } from "./markdown/front-matter.ts";
import { renderDescription } from "./markdown/render.ts";
import { parseStoryBody } from "./markdown/story-layout.ts";
import type { AlbumFolder } from "./scan.ts";

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** An album folder whose markdown file has been read. */
type CollectionSource = { folder: AlbumFolder; text: string };

/** A parsed markdown file: the public identity of a folder and its body, before photos. */
export type ParsedCollection = {
  kind: "album" | "story";
  id: string;
  dirName: string;
  /** Markdown file path relative to the content root, for messages. */
  file: string;
  type: CollectionType;
  title: string;
  subtitle?: string;
  date: string;
  place?: string;
  coordinates?: FrontMatter["coordinates"];
  mainPhotos: string[];
  body: string;
  visibility: Visibility;
  /** Set by the pipeline for an unlisted collection (needs the secret). */
  unlistedSlug?: string;
};

/**
 * Parses the markdown files of album folders. The id comes from the front matter title and date
 * (the folder date when the file has none). Unusable files are errors.
 */
export function parseCollections(sources: readonly CollectionSource[]): {
  collections: ParsedCollection[];
  errors: string[];
  warnings: string[];
} {
  const collections: ParsedCollection[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const { folder, text } of sources) {
    const file = `${folder.dirName}/${folder.markdownFile ?? ""}`;
    const parsed = parseDocument(text, file);
    if (!parsed.ok) {
      errors.push(parsed.error);
      continue;
    }
    warnings.push(...parsed.warnings);
    const { meta } = parsed;
    const date = meta.date ?? folder.date;
    collections.push({
      kind: meta.type === "story" ? "story" : "album",
      id: albumId(meta.title, date),
      dirName: folder.dirName,
      file,
      type: meta.type,
      title: meta.title,
      date,
      mainPhotos: meta.mainPhotos,
      body: parsed.body,
      visibility: meta.visibility,
      ...(meta.subtitle === undefined ? {} : { subtitle: meta.subtitle }),
      ...(meta.place === undefined ? {} : { place: meta.place }),
      ...(meta.coordinates === undefined ? {} : { coordinates: meta.coordinates }),
    });
  }
  return { collections, errors, warnings };
}

/** File name (with or without extension, any case) → photo id, among the ids of one folder. */
export function createPhotoLookup(
  ids: readonly string[],
): (name: string) => string | undefined {
  const known = new Set(ids);
  return (name) => {
    const candidates = [photoIdFromFileName(name), name.trim().toLowerCase()];
    return candidates.find((candidate) => known.has(candidate));
  };
}

type BuiltCollections = {
  albums: Album[];
  stories: Story[];
  /** Markdown files whose folder has no photos. */
  empty: ParsedCollection[];
  warnings: string[];
};

/**
 * Builds albums and stories from parsed markdown and processed photos. Photos are ascending by
 * takenAt; the cover is the first existing `main-photos` entry, else the first photo.
 */
export function buildCollections(
  collections: readonly ParsedCollection[],
  photosByDir: ReadonlyMap<string, readonly Photo[]>,
): BuiltCollections {
  const albums: Album[] = [];
  const stories: Story[] = [];
  const empty: ParsedCollection[] = [];
  const warnings: string[] = [];

  for (const collection of collections) {
    const photos = [...(photosByDir.get(collection.dirName) ?? [])].sort(
      (a, b) => compareText(a.takenAt, b.takenAt) || compareText(a.id, b.id),
    );
    const first = photos[0];
    if (!first) {
      empty.push(collection);
      continue;
    }
    const photoIds = photos.map((photo) => photo.id);
    const lookup = createPhotoLookup(photoIds);

    let coverId: string | undefined;
    for (const name of collection.mainPhotos) {
      coverId = lookup(name);
      if (coverId !== undefined) break;
    }
    if (collection.mainPhotos.length > 0 && coverId === undefined) {
      warnings.push(
        `${collection.file}: none of main-photos (${collection.mainPhotos.join(", ")}) is in the folder, using the first photo`,
      );
    }

    const header = {
      id: collection.id,
      dirName: collection.dirName,
      title: collection.title,
      date: collection.date,
      photoIds,
      coverId: coverId ?? first.id,
      visibility: collection.visibility,
      ...(collection.unlistedSlug === undefined ? {} : { unlistedSlug: collection.unlistedSlug }),
      ...(collection.subtitle === undefined ? {} : { subtitle: collection.subtitle }),
      ...(collection.place === undefined ? {} : { place: collection.place }),
      ...(collection.coordinates === undefined
        ? {}
        : { coordinates: collection.coordinates }),
    };

    if (collection.type === "story") {
      const story = parseStoryBody(collection.body, lookup, collection.file);
      warnings.push(...story.warnings);
      stories.push({ ...header, blocks: story.blocks });
      continue;
    }
    const descriptionHtml = renderDescription(collection.body);
    albums.push({
      ...header,
      type: collection.type,
      ...(descriptionHtml === "" ? {} : { descriptionHtml }),
    });
  }

  const newestFirst = (
    a: { date: string; id: string },
    b: { date: string; id: string },
  ) => compareText(b.date, a.date) || compareText(a.id, b.id);
  albums.sort(newestFirst);
  stories.sort(newestFirst);
  return { albums, stories, empty, warnings };
}

export function buildIndex(
  photos: readonly Photo[],
  albums: readonly Album[],
  stories: readonly Story[],
  people: readonly Person[] = [],
): ChronicleIndex {
  return {
    version: INDEX_FORMAT_VERSION,
    accessPolicy: ACCESS_POLICY_VERSION,
    photos: [...photos].sort(
      (a, b) => compareText(b.takenAt, a.takenAt) || compareText(a.id, b.id),
    ),
    albums: [...albums],
    stories: [...stories],
    people: [...people],
  };
}
