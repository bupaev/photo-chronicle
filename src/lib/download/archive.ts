import type { ArchiveEntry } from "./file";
import { createZipWriter, type ZipSink } from "./zip";

/** What the archive needs of a fetched file (a `Response` is one). */
type FileResponse = {
  ok: boolean;
  status: number;
  body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
};

type ArchiveOptions = {
  /** The folder every entry goes into (the album's or story's id). */
  folder: string;
  entries: readonly ArchiveEntry[];
  urlOf: (entry: ArchiveEntry) => string;
  fetchFile: (url: string, signal: AbortSignal) => Promise<FileResponse>;
  sink: ZipSink;
  signal: AbortSignal;
  /** Files in flight at once: the one being written and the ones being fetched ahead of it (default 3). */
  concurrency?: number;
  onProgress?: (progress: { files: number; bytes: number }) => void;
};

/** A file could not be fetched or read: the one named is the first that failed. */
export class FileFailure extends Error {
  readonly entry: ArchiveEntry;

  constructor(entry: ArchiveEntry, reason: string) {
    super(`${entry.name}: ${reason}`);
    this.name = "FileFailure";
    this.entry = entry;
  }
}

/**
 * Writes the ZIP of `entries` to `sink`, in the order given. At most `concurrency` files are in
 * flight: while one is being read into the archive, the next ones are already requested, and a
 * file's bytes are read only when it is its turn, so a slow sink holds the network back (no file is
 * buffered whole). A failure or an abort stops every request still open and rejects: an abort with
 * the signal's reason, a file that could not be had with a `FileFailure`.
 */
export async function writeArchive(options: ArchiveOptions): Promise<{ files: number; bytes: number }> {
  const { entries, signal } = options;
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const inner = new AbortController();
  const stop = () => inner.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener("abort", stop, { once: true });

  const requests = new Map<number, Promise<FileResponse>>();
  const request = (index: number): void => {
    const entry = entries[index];
    if (entry === undefined || requests.has(index)) return;
    const response = options.fetchFile(options.urlOf(entry), inner.signal);
    // A request nobody awaits yet must not report its failure as unhandled; the turn that awaits it will.
    response.catch(() => undefined);
    requests.set(index, response);
  };

  let bytes = 0;
  let files = 0;
  const report = () => options.onProgress?.({ files, bytes });

  /** Whatever went wrong while the visitor had not asked to stop is a file's failure. */
  const fail = (entry: ArchiveEntry, error: unknown): Error => {
    if (signal.aborted) return signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError");
    return error instanceof FileFailure ? error : new FileFailure(entry, error instanceof Error ? error.message : "failed");
  };

  async function* bodyOf(response: FileResponse): AsyncGenerator<Uint8Array> {
    if (!response.body) {
      const all = new Uint8Array(await response.arrayBuffer());
      bytes += all.length;
      report();
      yield all;
      return;
    }
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        bytes += value.length;
        report();
        yield value;
      }
    } finally {
      // Releases the connection when the archive stops early; harmless after the last chunk.
      reader.cancel().catch(() => undefined);
    }
  }

  const writer = createZipWriter({ sink: options.sink });
  report();
  try {
    for (const [index, entry] of entries.entries()) {
      for (let ahead = 0; ahead < concurrency; ahead += 1) request(index + ahead);
      let response: FileResponse;
      try {
        response = await (requests.get(index) ?? Promise.reject(new Error("not requested")));
      } catch (error) {
        throw fail(entry, error);
      }
      if (!response.ok) throw fail(entry, new FileFailure(entry, `HTTP ${response.status}`));
      try {
        await writer.addFile(`${options.folder}/${entry.name}`, entry.bytes, bodyOf(response));
      } catch (error) {
        // The sink's own failure (a full disk) is not the file's, but it is reported the same way: the archive stops.
        throw fail(entry, error);
      }
      files += 1;
      report();
    }
    await writer.finish();
    return { files, bytes };
  } catch (error) {
    inner.abort();
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
