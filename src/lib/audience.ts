/**
 * The audience filter: the one place that decides which photos, albums and stories a visitor may
 * see. Every page and data endpoint gets its data through it (`lib/build/chronicle.ts`); nothing
 * downstream filters on its own and nothing downstream can see what is not public, because it is
 * not in the objects it is handed (docs/access-control.md).
 *
 * `publicView` is what the public site is made of: public photos only, public albums and stories
 * reduced to their public photos. `unlistedSections` are the self-contained sections under
 * `/u/<slug>/`. Both strip what must never leave the build: person ids, face regions and
 * visibility reasons. Pure functions of the index.
 *
 * `shareView` is what a share link shows (phase 3): the public site plus ONE album, story or photo
 * the owner chose to share, built with the same helpers, so a share can never show more than the
 * public view and that one item.
 */
import type { Album, ChronicleIndex, Photo, Story, StoryBlock } from "./schema";

/** `full` shows every photo; it exists only for the local development server (`lib/build/audience.ts`). */
export type Audience = "public" | "full";

type AudienceView = {
  photos: Photo[];
  albums: Album[];
  stories: Story[];
  /** Albums and stories left out because nothing public is left in them, for the build log. */
  omitted: string[];
};

/** The one item a share link adds to the public site. */
type ShareTarget = { kind: "album" | "story" | "photo"; id: string };

/** An unlisted album or story with the photos its section shows. */
export type UnlistedSection =
  | { slug: string; kind: "album"; collection: Album; photos: Photo[] }
  | { slug: string; kind: "story"; collection: Story; photos: Photo[] };

/** The photo without anything about who is in it or why it is not public. */
function sanitize(photo: Photo): Photo {
  const clean: Photo = { ...photo, people: [], visibilityReasons: [] };
  delete clean.faces;
  return clean;
}

/** Story blocks without the photo cells that `allowed` rejects; rows and blocks left empty go too. */
function restrictBlocks(blocks: readonly StoryBlock[], allowed: ReadonlySet<string>): StoryBlock[] {
  return blocks.flatMap((block): StoryBlock[] => {
    if (block.kind === "prose") return [block];
    const rows = block.rows.flatMap((row) => {
      const cells = row.cells.filter((cell) => cell.kind === "text" || allowed.has(cell.photoId));
      // A row of text only (its photos were dropped) has nothing to sit beside.
      return cells.some((cell) => cell.kind === "photo") ? [{ cells }] : [];
    });
    return rows.length === 0 ? [] : [{ ...block, rows }];
  });
}

type Restricted<T> = { entry: T; photos: Photo[] };

/** The photos of an album or story that `allowed` lets through, in its order, cleaned. */
function allowedPhotos(
  entry: Album | Story,
  photosById: ReadonlyMap<string, Photo>,
  allowed: (photo: Photo) => boolean,
): Photo[] {
  return entry.photoIds.flatMap((id) => {
    const photo = photosById.get(id);
    return photo && allowed(photo) ? [sanitize(photo)] : [];
  });
}

/** The cover when it is still there, else the first photo left. */
function coverOf(entry: Album | Story, photos: readonly Photo[]): string {
  return photos.some((photo) => photo.id === entry.coverId) ? entry.coverId : (photos[0]?.id ?? entry.coverId);
}

function restrictAlbum(
  album: Album,
  photosById: ReadonlyMap<string, Photo>,
  allowed: (photo: Photo) => boolean,
): Restricted<Album> | null {
  const photos = allowedPhotos(album, photosById, allowed);
  if (photos.length === 0) return null;
  const entry: Album = { ...album, photoIds: photos.map((p) => p.id), coverId: coverOf(album, photos) };
  return { entry, photos };
}

function restrictStory(
  story: Story,
  photosById: ReadonlyMap<string, Photo>,
  allowed: (photo: Photo) => boolean,
): Restricted<Story> | null {
  const photos = allowedPhotos(story, photosById, allowed);
  if (photos.length === 0) return null;
  const ids = new Set(photos.map((photo) => photo.id));
  const entry: Story = {
    ...story,
    photoIds: photos.map((p) => p.id),
    coverId: coverOf(story, photos),
    blocks: restrictBlocks(story.blocks, ids),
  };
  return { entry, photos };
}

/** What the public site shows (`audience: "full"` shows everything, for the local preview only). */
export function publicView(index: ChronicleIndex, audience: Audience = "public"): AudienceView {
  if (audience === "full") {
    return { photos: [...index.photos], albums: [...index.albums], stories: [...index.stories], omitted: [] };
  }
  const photosById = new Map(index.photos.map((photo) => [photo.id, photo]));
  const isPublic = (photo: Photo) => photo.visibility === "public";
  const omitted: string[] = [];
  const keep = <T extends Album | Story>(
    entries: readonly T[],
    restrict: (entry: T) => Restricted<T> | null,
  ): T[] =>
    entries.flatMap((entry) => {
      if (entry.visibility !== "public") return [];
      const result = restrict(entry);
      if (!result) {
        omitted.push(`${entry.id}: no public photos, left out`);
        return [];
      }
      return [result.entry];
    });
  return {
    photos: index.photos.filter(isPublic).map(sanitize),
    albums: keep(index.albums, (album) => restrictAlbum(album, photosById, isPublic)),
    stories: keep(index.stories, (story) => restrictStory(story, photosById, isPublic)),
    omitted,
  };
}

/** `shared` entries in place of the entries of `own` that have the same id (a shared item wins), then the rest. */
function withShared<T extends { id: string }>(own: readonly T[], shared: readonly T[]): T[] {
  const ids = new Set(shared.map((entry) => entry.id));
  return [...own.filter((entry) => !ids.has(entry.id)), ...shared];
}

/**
 * What a share link shows: `publicView` plus the target. An album or story brings all its photos,
 * private ones included (the owner shares it deliberately); a photo brings just itself. People data
 * is stripped like everywhere else. The unlisted sections are not part of it (they are a separate
 * list, `unlistedSections`, which a share build leaves empty).
 *
 * **A share never carries an unlisted address.** A photo whose media lives in an unlisted section
 * (`u/<slug>/`) is left out of a shared album or story, and an unlisted album, story or photo cannot
 * be shared at all: it has its unlisted link already, and a share (which expires) would disclose that
 * permanent address in its pages and data. A target that is not in the index, or an album or story with
 * no photo left, is an error: a share must not silently show nothing.
 */
export function shareView(index: ChronicleIndex, target: ShareTarget): AudienceView {
  const view = publicView(index);
  const photosById = new Map(index.photos.map((photo) => [photo.id, photo]));
  const sharable = (photo: Photo) => photo.visibility !== "unlisted";
  const missing = (): never => {
    throw new Error(`The share's ${target.kind} does not exist in the photo index, or has no photos.`);
  };
  const unlisted = (): never => {
    throw new Error(`The ${target.kind} is unlisted: it already has its unlisted link, and a share would disclose that address.`);
  };
  if (target.kind === "photo") {
    const photo = photosById.get(target.id) ?? missing();
    if (photo.visibility === "unlisted") unlisted();
    return { ...view, photos: withShared(view.photos, [sanitize(photo)]) };
  }
  if (target.kind === "album") {
    const album = index.albums.find((entry) => entry.id === target.id) ?? missing();
    if (album.visibility === "unlisted") unlisted();
    const result = restrictAlbum(album, photosById, sharable) ?? missing();
    return {
      ...view,
      photos: withShared(view.photos, result.photos),
      albums: withShared(view.albums, [result.entry]),
    };
  }
  const story = index.stories.find((entry) => entry.id === target.id) ?? missing();
  if (story.visibility === "unlisted") unlisted();
  const result = restrictStory(story, photosById, sharable) ?? missing();
  return {
    ...view,
    photos: withShared(view.photos, result.photos),
    stories: withShared(view.stories, [result.entry]),
  };
}

/**
 * The unlisted albums and stories, each with the photos its section shows: its own photos that
 * are not private. A section with no such photo does not exist.
 */
export function unlistedSections(index: ChronicleIndex): UnlistedSection[] {
  const photosById = new Map(index.photos.map((photo) => [photo.id, photo]));
  const shown = (photo: Photo) => photo.visibility !== "private";
  const sections: UnlistedSection[] = [];
  for (const album of index.albums) {
    if (album.visibility !== "unlisted" || album.unlistedSlug === undefined) continue;
    const result = restrictAlbum(album, photosById, shown);
    if (result) {
      sections.push({
        slug: album.unlistedSlug,
        kind: "album",
        collection: { ...result.entry, unlistedSlug: album.unlistedSlug },
        photos: result.photos,
      });
    }
  }
  for (const story of index.stories) {
    if (story.visibility !== "unlisted" || story.unlistedSlug === undefined) continue;
    const result = restrictStory(story, photosById, shown);
    if (result) {
      sections.push({
        slug: story.unlistedSlug,
        kind: "story",
        collection: { ...result.entry, unlistedSlug: story.unlistedSlug },
        photos: result.photos,
      });
    }
  }
  return sections;
}
