import { tagKey } from "@/lib/search/normalize";
import { slugify } from "@/lib/slug";

/** What a tag is made from: any photo record with its tags (the pipeline marks `coverTags`). */
type Tagged = { id: string; tags: readonly string[]; coverTags?: readonly string[] | undefined };

export type Tag<T extends Tagged> = {
  /** The URL segment of `/tag/<id>/`: the name as an ASCII slug. */
  id: string;
  /** The identity of the tag (`tagKey`), as the search uses it. */
  key: string;
  /** The name as written on the first photo that has it. */
  name: string;
  /** In the order given. */
  photos: T[];
  cover: T;
};

/** Slugs in order; one already taken gets a number, a name without ASCII letters is "tag". */
function uniqueSlug(name: string, taken: Set<string>): string {
  const slug = slugify(name) || "tag";
  let candidate = slug;
  for (let count = 2; taken.has(candidate); count += 1) candidate = `${slug}-${count}`;
  taken.add(candidate);
  return candidate;
}

/**
 * The tags of a list of photos (newest first), by name. The cover is the photo that names the tag
 * twice (`coverTags`), the newest of them if there are several, else the newest photo with the tag.
 */
export function collectTags<T extends Tagged>(photos: readonly T[]): Tag<T>[] {
  const byKey = new Map<string, { name: string; photos: T[]; marked: T | undefined }>();
  for (const photo of photos) {
    const marks = new Set(photo.coverTags?.map(tagKey));
    for (const [key, name] of new Map(photo.tags.map((tag) => [tagKey(tag), tag]))) {
      const entry = byKey.get(key) ?? { name, photos: [], marked: undefined };
      entry.photos.push(photo);
      if (marks.has(key)) entry.marked ??= photo;
      byKey.set(key, entry);
    }
  }
  const taken = new Set<string>();
  return [...byKey]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .flatMap(([key, { name, photos: tagged, marked }]) => {
      const cover = marked ?? tagged[0];
      return cover ? [{ id: uniqueSlug(name, taken), key, name, photos: tagged, cover }] : [];
    });
}
