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

export function formatSummary(result: PipelineResult): string {
  const { index } = result;
  const stats = variantStats(index);
  const total = stats.reduce((sum, stat) => sum + stat.totalBytes, 0);
  const lines = [
    "",
    "Summary",
    `  photos:      ${index.photos.length} total, ${result.processed} processed, ${result.reused} reused from cache, ${result.removed} removed${result.refreshed > 0 ? `, ${result.refreshed} metadata-only refreshed` : ""}`,
    `  albums:      ${index.albums.length}`,
    `  stories:     ${index.stories.length}`,
    `  visibility:  ${result.access.counts.public} public, ${result.access.counts.unlisted} unlisted, ${result.access.counts.private} private`,
    ...(result.access.unknownNames.length === 0
      ? []
      : [
          `  people not in people.yaml (${result.access.unknownNames.length}); their photos are private until you add them:`,
          ...result.access.unknownNames.map((name) => `    - ${name}`),
        ]),
    ...(result.access.needsReview.length === 0
      ? []
      : [
          `  needs review (${result.access.needsReview.length}): ambiguous people metadata, held back as private until you fix it:`,
          ...result.access.needsReview.map((file) => `    - ${file}`),
        ]),
    `  media files: ${stats.reduce((sum, stat) => sum + stat.count, 0)} (${result.removedFiles} stale files deleted)`,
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
