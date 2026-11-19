import type { VideoAttachment } from "@/lib/schema";

/** The video part of the photo page. The duration format is `formatDuration` in `lib/grid/video.ts`. */

/** The rendition the player plays: the first source (best first). */
export function primarySource(
  video: Pick<VideoAttachment, "sources">,
): VideoAttachment["sources"][number] {
  const [first] = video.sources;
  if (first === undefined) throw new Error("A video has no source");
  return first;
}
