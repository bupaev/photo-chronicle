export const download = {
  /** The photo page's button; `{size}` is the file size, `1.3 MB`. */
  photo: "Download JPEG, {size}",
  video: "Download video, {size}",
  all: "Download all",
  /** The tooltip of "Download all": `{count}` files, `{size}` in all. */
  allDetail: "{count} files, {size}",
  /** The button while it works: `{done}` of `{total}` files are in the archive, `{size}` written so far. */
  progress: "Downloading {done} of {total} · {size}",
  /** Fetching the list of files, before the first byte. */
  preparing: "Preparing…",
  /** Asked before a big download starts. */
  confirm: "{count} files, {size}. Download?",
  start: "Download",
  cancel: "Cancel",
  cancelled: "Download cancelled",
  /** The message once the archive is complete. */
  done: "Done · {count} files, {size}",
  /** The list of files could not be fetched. */
  listFailed: "Could not get the list of files",
  /** A file could not be fetched; `{name}` is its name in the archive. */
  fileFailed: "Could not download {name}",
  saveFailed: "Could not save the archive",
  /** The file picker's description of the archive. */
  zipDescription: "ZIP archive",
  units: { byte: "B", kilobyte: "KB", megabyte: "MB", gigabyte: "GB" },
} as const;
