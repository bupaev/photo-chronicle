/**
 * Warnings about what the audience filter will leave out (docs/access-control.md): the owner sees
 * them in the console when a public album or story loses photos, or when an album has nothing
 * public left. The filter itself is `src/lib/audience.ts`; this only reports, it removes nothing.
 */
import type { ChronicleIndex } from "../src/lib/schema.ts";

type Entry = ChronicleIndex["albums"][number] | ChronicleIndex["stories"][number];

export function auditCollections(index: ChronicleIndex): string[] {
  const visibilityOf = new Map(index.photos.map((photo) => [photo.id, photo.visibility]));
  const warnings: string[] = [];

  const shown = (entry: Entry, photoId: string): boolean => {
    const visibility = visibilityOf.get(photoId);
    // An unlisted section shows its own photos; a public one only public photos.
    return entry.visibility === "unlisted" ? visibility !== "private" : visibility === "public";
  };

  for (const entry of [...index.albums, ...index.stories]) {
    if (entry.visibility === "private") continue;
    const hidden = entry.photoIds.filter((id) => !shown(entry, id));
    if (hidden.length === 0) continue;
    const kind = index.albums.includes(entry as ChronicleIndex["albums"][number]) ? "album" : "story";
    if (hidden.length === entry.photoIds.length && kind === "album") {
      warnings.push(`${kind} ${entry.id}: no public photos, left out of the site`);
      continue;
    }
    warnings.push(
      `${kind} ${entry.id}: ${hidden.length} non-public photo(s) left out: ${hidden.join(", ")}`,
    );
  }
  return warnings;
}
