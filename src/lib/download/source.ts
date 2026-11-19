import type { PhotoRecord, VideoRecord } from "@/lib/schema";

/**
 * What a visitor can download for a record: a photo's full-size JPEG (`download`) or a video's MP4
 * (its first, best rendition). `path` is the pipeline's media path with its audience prefix
 * (`private/`, `u/<slug>/`), so `mediaUrl(path)` is the file's URL; nothing is derived from the id.
 */
type DownloadSource = {
  id: string;
  path: string;
  bytes: number;
  extension: "jpg" | "mp4";
  kind: "photo" | "video";
};

/** The parts of a record that name its download (a `Photo` is one). */
export type Downloadable = Pick<PhotoRecord, "id" | "kind" | "download"> | Pick<VideoRecord, "id" | "kind" | "video">;

export function downloadSource(photo: Downloadable): DownloadSource {
  if (photo.kind === "photo") {
    return { id: photo.id, path: photo.download.path, bytes: photo.download.bytes, extension: "jpg", kind: "photo" };
  }
  const rendition = photo.video.sources[0];
  if (rendition === undefined) throw new Error(`Video ${photo.id} has no rendition to download`);
  return { id: photo.id, path: rendition.path, bytes: rendition.bytes, extension: "mp4", kind: "video" };
}

/** The name a saved single file gets: `<id>.jpg` or `<id>.mp4`. */
export function downloadFileName(source: Pick<DownloadSource, "id" | "extension">): string {
  return `${source.id}.${source.extension}`;
}
