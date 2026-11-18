/**
 * The publish plan (docs/publishing.md): what to upload, what to delete from the server at once and
 * what may be deleted later, from the previously published manifest and the tree that is about to
 * be published. Pure; `scripts/publish-plan.ts` reads the files.
 *
 * A manifest lists the PUBLIC tree only (`dist/` and the public media folder, as the server's
 * docroot sees them): path to a content fingerprint. The one rule that matters: a path that used to
 * be public and no longer belongs to the public tree must leave the server NOW when it is
 * privacy-relevant (a photo page, a media file of a photo that is now private, unlisted or gone, a
 * removed unlisted section, a data file). Only superseded immutable assets (`_astro/*`, an older
 * encoding of a photo that is still published under the same audience) may wait for the retention
 * period.
 */
import { artifactsOf, MEDIA_FILE_TAIL } from "../../src/lib/media-spec.ts";
import type { ChronicleIndex } from "../../src/lib/schema.ts";

export type Manifest = { version: 1; recordedAt: string; files: Record<string, string> };

type Plan = {
  /** New or changed paths, in the order they should be uploaded. */
  upload: string[];
  /** Paths that became non-public or obsolete: delete before anything else. */
  deleteNow: string[];
  /** Superseded immutable assets: delete after the retention period. */
  deleteLater: string[];
};

export function emptyManifest(): Manifest {
  return { version: 1, recordedAt: new Date(0).toISOString(), files: {} };
}

export function parseManifest(text: string): Manifest {
  const data: unknown = JSON.parse(text);
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  if (!record(data) || data["version"] !== 1 || !record(data["files"]) || typeof data["recordedAt"] !== "string") {
    throw new Error("Not a publish manifest (version 1).");
  }
  const files: Record<string, string> = {};
  for (const [path, hash] of Object.entries(data["files"])) {
    if (typeof hash !== "string") throw new Error(`Manifest entry ${path} is not a fingerprint.`);
    files[path] = hash;
  }
  return { version: 1, recordedAt: data["recordedAt"], files };
}

/** The order of the upload (docs/publishing.md): media, assets, detail pages, data, index pages, the rest. */
function uploadRank(path: string): number {
  if (path.startsWith("media/")) return 0;
  if (path.startsWith("_astro/")) return 1;
  if (/^(photo|album|story|u)\//.test(path)) return 2;
  if (path.startsWith("data/")) return 3;
  return 4;
}

/** A public media file: poster variant, video rendition or sprite (`MEDIA_FILE_TAIL`), with the unlisted slug and the record id. */
const MEDIA_FILE = new RegExp(String.raw`^media\/(?:u\/([A-Za-z0-9_-]{22})\/)?\d{4}\/(.+)${MEDIA_FILE_TAIL}$`);

/**
 * Whether a removed path is only a superseded immutable asset: `_astro/*`, or a media file of a
 * photo that the new index still publishes in the same place (a re-encode under a new hash).
 * Also asked about the files that already wait in the delete-later queue (`reclassifyLater`): a
 * waiting file whose record has since gone private no longer qualifies.
 */
export function isSupersededAsset(path: string, index: ChronicleIndex): boolean {
  if (path.startsWith("_astro/")) return true;
  const match = MEDIA_FILE.exec(path);
  if (!match) return false;
  const [, slug, id] = match;
  const photo = index.photos.find((candidate) => candidate.id === id);
  if (!photo) return false;
  if (slug === undefined) return photo.visibility === "public";
  if (photo.visibility !== "unlisted") return false;
  return artifactsOf(photo).some((artifact) => artifact.path.startsWith(`u/${slug}/`));
}

export function planPublish(previous: Manifest, next: Manifest, index: ChronicleIndex): Plan {
  const upload = Object.entries(next.files)
    .filter(([path, hash]) => previous.files[path] !== hash)
    .map(([path]) => path)
    .sort((a, b) => uploadRank(a) - uploadRank(b) || (a < b ? -1 : 1));
  const deleteNow: string[] = [];
  const deleteLater: string[] = [];
  for (const path of Object.keys(previous.files).sort()) {
    if (path in next.files) continue;
    (isSupersededAsset(path, index) ? deleteLater : deleteNow).push(path);
  }
  return { upload, deleteNow, deleteLater };
}

/**
 * A rollback target (an archived manifest) against the CURRENT tree: the paths it would put back
 * that must stay off the server because they are no longer public. Empty means the rollback is safe
 * as far as privacy goes (superseded assets that are missing are fine to restore).
 */
export function forbiddenInRollback(target: Manifest, current: Manifest, index: ChronicleIndex): string[] {
  return planPublish(target, current, index).deleteNow;
}

/** A shell script that prints (does not run) the rsync and delete commands; edit HOST and DOCROOT, then set DRY= to run. */
export function renderScript(plan: Plan): string {
  const media = plan.upload.filter((path) => path.startsWith("media/")).length;
  return [
    "#!/bin/sh",
    "# Generated by `pnpm publish:plan`. DRY-RUN by default: it only prints. Set DRY= (empty) to run it.",
    "# Order: 1. delete-now  2. upload (media, assets, pages, data)  3. later, after the retention period: delete-later.",
    "set -eu",
    'HOST="${HOST:?set HOST, e.g. user@server}"',
    'DOCROOT="${DOCROOT:?set DOCROOT, the public_html path on the server}"',
    'DRY="${DRY-echo}"',
    'PLAN_DIR="$(dirname "$0")"',
    'SSH_RM="cd \\"$DOCROOT\\" && xargs -d \'\\n\' rm -f --"',
    "",
    "# 1. Privacy deletions: before anything else.",
    `if [ -s "$PLAN_DIR/delete-now.txt" ]; then $DRY ssh "$HOST" "$SSH_RM" < "$PLAN_DIR/delete-now.txt"; fi`,
    "",
    "# 2. Uploads (rsync -n shows what would be sent while DRY is set).",
    `RSYNC_N=""; [ -n "$DRY" ] && RSYNC_N="-n"`,
    `if [ -s "$PLAN_DIR/upload-media.txt" ]; then rsync -av $RSYNC_N --files-from="$PLAN_DIR/upload-media.txt" .chronicle/media/ "$HOST:$DOCROOT/media/"; fi`,
    `if [ -s "$PLAN_DIR/upload-dist.txt" ]; then rsync -av $RSYNC_N --files-from="$PLAN_DIR/upload-dist.txt" dist/ "$HOST:$DOCROOT/"; fi`,
    "",
    "# 3. Later (retention period over): delete-later.txt, same ssh/xargs command.",
    "",
    `# ${media} media files and ${plan.upload.length - media} other files to upload; the lists are next to this script.`,
    "",
  ].join("\n");
}
