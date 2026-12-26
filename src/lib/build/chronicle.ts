import { getCollection } from "astro:content";
import { publicView, shareView, unlistedSections } from "@/lib/audience";
import type { UnlistedSection } from "@/lib/audience";
import { collectTags, type Tag } from "@/lib/collection/tags";
import type { Album, Photo, Story } from "@/lib/schema";
import { mediaBase } from "@/lib/media";
import { currentAudience } from "./audience";
import { assertSameOriginMedia } from "./media-origin";
import { currentShare } from "./share";

/**
 * The data every page and endpoint uses. It is what `publicView` leaves of the index (and the
 * unlisted sections; in a share build `shareView`, which adds the shared item), nothing else: pages never see a photo the visitor may not see, so no page
 * filters on its own (docs/access-control.md).
 */
type Chronicle = {
  photos: Photo[];
  albums: Album[];
  stories: Story[];
  tags: Tag<Photo>[];
  sections: UnlistedSection[];
};

/** Newest first; ties broken by id so the order is stable. */
function compareByTakenAtDesc(a: Photo, b: Photo): number {
  if (a.takenAt !== b.takenAt) return a.takenAt < b.takenAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

let cached: Promise<Chronicle> | undefined;

/** Built once per build; in dev the content layer reloads when the pipeline rewrites the index. */
function chronicle(): Promise<Chronicle> {
  if (import.meta.env.DEV) return load();
  cached ??= load();
  return cached;
}

async function load(): Promise<Chronicle> {
  // The collection schema has validated the index, cross-references included.
  const [entry] = await getCollection("chronicle");
  if (!entry) {
    throw new Error(
      'The photo index is missing or unreadable (see the content log above). Run "pnpm pipeline".',
    );
  }
  // A build is public whatever the environment says: anything else is refused here.
  const audience = currentAudience(import.meta.env.DEV);
  // A share is the public view plus the one shared item; it has no unlisted sections of its own.
  const share = audience === "share" ? currentShare() : undefined;
  const view = share
    ? shareView(entry.data, { kind: share.kind, id: share.target })
    : publicView(entry.data, audience === "full" ? "full" : "public");
  for (const message of view.omitted) console.warn(`[audience] ${message}`);
  const sections = share ? [] : unlistedSections(entry.data);
  // Private and unlisted media are served by this site, never by another origin.
  assertSameOriginMedia(mediaBase(), sections.length > 0 || view.photos.some((photo) => photo.visibility !== "public"));
  // Collection order is not guaranteed, so sort here.
  const photos = [...view.photos].sort(compareByTakenAtDesc);
  return {
    photos,
    albums: [...view.albums].sort(newestFirst),
    stories: [...view.stories].sort(newestFirst),
    tags: collectTags(photos),
    sections,
  };
}

/** Newest date first; ties broken by id. */
function newestFirst(a: { date: string; id: string }, b: { date: string; id: string }) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.id < b.id ? -1 : 1;
}

/** The photos the public site shows, newest first. */
export async function getPhotos(): Promise<Photo[]> {
  return (await chronicle()).photos;
}

/** The albums the public site shows, newest first. */
export async function getAlbums(): Promise<Album[]> {
  return (await chronicle()).albums;
}

/** The stories the public site shows, newest first. */
export async function getStories(): Promise<Story[]> {
  return (await chronicle()).stories;
}

/** The tags of the photos the public site shows, by name; each with its photos, newest first. */
export async function getTags(): Promise<Tag<Photo>[]> {
  return (await chronicle()).tags;
}

/** The unlisted albums and stories: each is a section under `/u/<slug>/`. */
export async function getUnlistedSections(): Promise<UnlistedSection[]> {
  return (await chronicle()).sections;
}
