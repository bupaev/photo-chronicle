import { tagKey } from "./normalize";

type RelatedTag = { tag: string; count: number };

/** Tags offered at once: about two rows on a wide window. */
const LIMIT = 16;

/**
 * The tags that narrow a list of photos further: those some of the photos have, but not all of
 * them, most photos first. Choosing one gives the photos with every tag so far and this one.
 */
export function relatedTags(photos: readonly { tags: readonly string[] }[]): RelatedTag[] {
  const counts = new Map<string, number>();
  for (const { tags } of photos) {
    for (const key of new Set(tags.map(tagKey))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count < photos.length)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, LIMIT);
}
