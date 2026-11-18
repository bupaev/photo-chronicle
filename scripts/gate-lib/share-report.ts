/**
 * What a share shows and what it needs, from the index: the photos it adds to the public site, which
 * of those are private and why (counts only, never a name or an id), and the private media files the
 * gate may serve to the guest (`media.json`). It asks `shareView` (src/lib/audience.ts) which photos
 * are in the share, so it cannot disagree with the build.
 */
import { shareView } from "../../src/lib/audience.ts";
import { artifactsOf, pathWithoutPrefix } from "../../src/lib/media-spec.ts";
import type { ChronicleIndex } from "../../src/lib/schema.ts";
import type { ShareKind } from "../../src/lib/shares.ts";

type ShareReport = {
  /** The photos the guest gets beyond the public site: the shared item's own. */
  sharedPhotos: number;
  /** Photos of the item left out because their media is in an unlisted section: a share must not carry that address. */
  leftOutUnlisted: number;
  /** How many of them are private, and how many of those for each reason (a photo can have several). */
  privatePhotos: number;
  byReason: Record<string, number>;
  /** The shared album, story or photo is public already: the link adds nothing for it. */
  alreadyPublic: boolean;
  /** Private media files of the whole share view, relative to the private media root (`<year>/<file>`). */
  privateMedia: string[];
};

/** `keyword`, `person:<id>` → `person`, `album:<id>` → `album`: the kind of reason without anything that names a person. */
function reasonKind(reason: string): string {
  return reason.split(":")[0] ?? reason;
}

/** @throws when the target is not in the index (`shareView` says so) */
export function describeShare(index: ChronicleIndex, kind: ShareKind, target: string): ShareReport {
  const view = shareView(index, { kind, id: target });
  const raw = new Map(index.photos.map((photo) => [photo.id, photo]));
  const ownIds =
    kind === "photo"
      ? [target]
      : ((kind === "album" ? index.albums : index.stories).find((entry) => entry.id === target)?.photoIds ?? []);
  const leftOutUnlisted = ownIds.filter((id) => raw.get(id)?.visibility === "unlisted").length;
  const ownPrivate = ownIds.flatMap((id) => {
    const photo = raw.get(id);
    return photo?.visibility === "private" ? [photo] : [];
  });
  const byReason: Record<string, number> = {};
  for (const photo of ownPrivate) {
    for (const kindOfReason of new Set(photo.visibilityReasons.map(reasonKind))) {
      byReason[kindOfReason] = (byReason[kindOfReason] ?? 0) + 1;
    }
  }
  const entry =
    kind === "photo" ? raw.get(target) : (kind === "album" ? index.albums : index.stories).find((item) => item.id === target);
  const files = new Set<string>();
  for (const photo of view.photos) {
    if (photo.visibility !== "private") continue;
    // Every file of the record on the private root: the poster variants and, for a video, its rendition and sprite.
    for (const artifact of artifactsOf(photo)) {
      if (artifact.root === "private") files.add(pathWithoutPrefix(artifact.path));
    }
  }
  return {
    sharedPhotos: ownIds.length - leftOutUnlisted,
    leftOutUnlisted,
    privatePhotos: ownPrivate.length,
    byReason,
    alreadyPublic: entry?.visibility === "public",
    privateMedia: [...files].sort(),
  };
}

const REASON_TEXT: Record<string, string> = {
  keyword: 'the keyword "private"',
  person: "people who are not on the allowlist",
  "needs-review": "people metadata that needs review",
  album: "their album being private",
  story: "their story being private",
};

/** "3 because of people who are not on the allowlist, 2 because of their album being private". */
export function describeReasons(byReason: Readonly<Record<string, number>>): string {
  return Object.entries(byReason)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([reason, count]) => `${count} because of ${REASON_TEXT[reason] ?? "another rule"}`)
    .join(", ");
}
