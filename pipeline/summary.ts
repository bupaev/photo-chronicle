import { artifactsOf } from "../src/lib/media-spec.ts";
import type { ChronicleIndex } from "../src/lib/schema.ts";
import type { PipelineResult } from "./pipeline.ts";

type SizeStat = {
  label: string;
  count: number;
  totalBytes: number;
  averageBytes: number;
};

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}

/** Count, total and average bytes per variant long edge, AVIF sizes ascending, then JPEG. */
function variantStats(index: ChronicleIndex): SizeStat[] {
  const groups = new Map<string, number[]>();
  const add = (label: string, bytes: number) => {
    groups.set(label, [...(groups.get(label) ?? []), bytes]);
  };
  for (const photo of index.photos) {
    for (const variant of photo.variants.avif) {
      add(`avif w${Math.max(variant.width, variant.height)}`, variant.bytes);
    }
    const jpeg = photo.variants.jpeg;
    add(`jpeg w${Math.max(jpeg.width, jpeg.height)}`, jpeg.bytes);
  }
  const order = (label: string) =>
    (label.startsWith("jpeg") ? 1e6 : 0) + Number(label.split(" w")[1]);
  return [...groups]
    .map(([label, sizes]) => {
      const totalBytes = sizes.reduce((sum, bytes) => sum + bytes, 0);
      return {
        label,
        count: sizes.length,
        totalBytes,
        averageBytes: Math.round(totalBytes / sizes.length),
      };
    })
    .sort((a, b) => order(a.label) - order(b.label));
}

/** The video lines of the summary; nothing when the content root has no videos. */
function videoLines(result: PipelineResult): string[] {
  const { videos, index } = result;
  if (videos.total === 0) return [];
  const records = index.photos.flatMap((record) => (record.kind === "video" ? [record] : []));
  const renditionBytes = records.reduce(
    (sum, record) => sum + record.video.sources.reduce((inner, source) => inner + source.bytes, 0),
    0,
  );
  const parts = [
    `${videos.total} total`,
    `${videos.encoded} encoded`,
    `${videos.reused} reused from cache`,
    ...(videos.refreshed > 0 ? [`${videos.refreshed} metadata-only refreshed`] : []),
    ...(videos.repaired > 0 ? [`${videos.repaired} poster/sprite repaired`] : []),
  ];
  return [
    `  videos:      ${parts.join(", ")}`,
    `  video files: ${formatBytes(renditionBytes)} of renditions, encode time ${formatDuration(videos.encodeMs)}`,
    ...(videos.needsReview.length === 0
      ? []
      : [
          `  videos to review (${videos.needsReview.length}): no Lightroom catalogue vouched for them, held back as private until you fix it:`,
          ...videos.needsReview.map((file) => `    - ${file}`),
        ]),
  ];
}

export function formatSummary(result: PipelineResult): string {
  const { index } = result;
  const stats = variantStats(index);
  const photoCount = index.photos.filter((record) => record.kind === "photo").length;
  const videoReview = new Set(result.videos.needsReview);
  const photoReview = result.access.needsReview.filter((file) => !videoReview.has(file));
  const downloads = index.photos.flatMap((record) => (record.kind === "photo" ? [record.download] : []));
  const downloadBytes = downloads.reduce((sum, download) => sum + download.bytes, 0);
  const mediaFiles = index.photos.reduce((sum, record) => sum + artifactsOf(record).length, 0);
  const total =
    stats.reduce((sum, stat) => sum + stat.totalBytes, 0) +
    downloadBytes +
    index.photos.reduce(
      (sum, record) =>
        sum +
        (record.kind === "video"
          ? record.video.sources.reduce((inner, source) => inner + source.bytes, 0)
          : 0),
      0,
    );
  const lines = [
    "",
    "Summary",
    `  photos:      ${photoCount} total, ${result.processed} processed, ${result.reused} reused from cache, ${result.removed} removed${result.refreshed > 0 ? `, ${result.refreshed} metadata-only refreshed` : ""}${result.repaired > 0 ? `, ${result.repaired} download made` : ""}`,
    `  downloads:   ${downloads.length} files, ${formatBytes(downloadBytes)}`,
    ...videoLines(result),
    `  albums:      ${index.albums.length}`,
    `  stories:     ${index.stories.length}`,
    `  visibility:  ${result.access.counts.public} public, ${result.access.counts.unlisted} unlisted, ${result.access.counts.private} private`,
    ...(result.access.unknownNames.length === 0
      ? []
      : [
          `  people not in people.yaml (${result.access.unknownNames.length}); their photos are private until you add them:`,
          ...result.access.unknownNames.map((name) => `    - ${name}`),
        ]),
    // Videos the catalogue did not vouch for are listed under "videos to review" already.
    ...(photoReview.length === 0
      ? []
      : [
          `  needs review (${photoReview.length}): ambiguous metadata, held back as private until you fix it:`,
          ...photoReview.map((file) => `    - ${file}`),
        ]),
    `  media files: ${mediaFiles} (${result.removedFiles} stale files deleted)`,
    "  variants:",
    ...stats.map(
      (stat) =>
        `    ${stat.label.padEnd(10)} ${String(stat.count).padStart(4)} files  avg ${formatBytes(stat.averageBytes).padStart(9)}  total ${formatBytes(stat.totalBytes).padStart(9)}`,
    ),
    `  total media: ${formatBytes(total)}`,
    `  elapsed:     ${formatDuration(result.elapsedMs)}`,
    `  warnings:    ${result.warnings.length}`,
    ...result.warnings.map((warning) => `    - ${warning}`),
  ];
  return lines.join("\n");
}
