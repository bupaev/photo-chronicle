import { describe, expect, it } from "vitest";
import { writeArchive, FileFailure } from "./archive";
import type { ArchiveEntry } from "./file";

function bytesOf(index: number, length: number): Uint8Array {
  return new Uint8Array(length).fill(index + 1);
}

const entries: ArchiveEntry[] = Array.from({ length: 8 }, (_, index) => ({
  name: `${String(index + 1).padStart(2, "0")}-fx-${index}.jpg`,
  path: `2026/fx-${index}.full.00000000.jpg`,
  bytes: 3000 + index,
}));

/** A fake network: each file arrives in three chunks after a delay that shrinks with its number. */
function network(options: { fail?: number; hold?: Promise<void> } = {}) {
  const state = { open: 0, maxOpen: 0, started: [] as number[] };
  const fetchFile = (url: string, signal: AbortSignal) => {
    const index = entries.findIndex((entry) => url.endsWith(entry.path));
    state.started.push(index);
    state.open += 1;
    state.maxOpen = Math.max(state.maxOpen, state.open);
    return new Promise<Response>((resolve, reject) => {
      const abort = () => {
        state.open -= 1;
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal.addEventListener("abort", abort, { once: true });
      setTimeout(
        () => {
          signal.removeEventListener("abort", abort);
          if (signal.aborted) return;
          if (index === options.fail) {
            state.open -= 1;
            resolve(new Response("nope", { status: 404 }));
            return;
          }
          const data = bytesOf(index, entries[index]?.bytes ?? 0);
          const third = Math.floor(data.length / 3);
          const body = new ReadableStream<Uint8Array>({
            async pull(controller) {
              // Like a real response body, a stalled one errors when its request is aborted.
              if (options.hold) {
                await Promise.race([
                  options.hold,
                  new Promise<never>((_, reject) =>
                    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
                  ),
                ]);
              }
              const sent = (body as unknown as { sent?: number }).sent ?? 0;
              if (sent >= 3) {
                state.open -= 1;
                controller.close();
                return;
              }
              (body as unknown as { sent?: number }).sent = sent + 1;
              controller.enqueue(data.subarray(sent * third, sent === 2 ? data.length : (sent + 1) * third));
            },
          });
          resolve(new Response(body));
        },
        (entries.length - index) * 2,
      );
    });
  };
  return { state, fetchFile };
}

const run = (fetchFile: (url: string, signal: AbortSignal) => Promise<Response>, signal = new AbortController().signal) => {
  const parts: Uint8Array[] = [];
  const progress: { files: number; bytes: number }[] = [];
  const promise = writeArchive({
    folder: "album",
    entries,
    urlOf: (entry) => `/media/${entry.path}`,
    fetchFile,
    sink: (chunk) => {
      parts.push(chunk);
    },
    signal,
    onProgress: (value) => progress.push(value),
  });
  return { promise, parts, progress };
};

describe("writeArchive", () => {
  it("keeps the order whatever order the files arrive in, with at most three in flight", async () => {
    const net = network();
    const { promise, parts, progress } = run(net.fetchFile);
    const result = await promise;
    expect(result.files).toBe(entries.length);
    expect(net.state.maxOpen).toBeLessThanOrEqual(3);
    expect(net.state.maxOpen).toBeGreaterThan(1);
    // Files were requested in order, and each turn asked for the ones after it.
    expect(net.state.started).toEqual(entries.map((_, index) => index));
    // The local headers appear in archive order.
    const archive = parts.map((part) => new TextDecoder("latin1").decode(part)).join("");
    const names = [...archive.matchAll(/album\/(\d\d-fx-\d\.jpg)/g)].map((match) => match[1]);
    expect(names.slice(0, entries.length)).toEqual(entries.map((entry) => entry.name));
    expect(progress.at(-1)).toEqual({ files: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0) });
    expect(progress.every((value, index) => index === 0 || value.bytes >= (progress[index - 1]?.bytes ?? 0))).toBe(true);
  });

  it("stops at a file the server refuses and names it", async () => {
    const net = network({ fail: 4 });
    const { promise } = run(net.fetchFile);
    const error = await promise.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(FileFailure);
    expect((error as FileFailure).entry.name).toBe(entries[4]?.name);
    expect((error as FileFailure).message).toContain("HTTP 404");
  });

  it("stops every request when the visitor cancels", async () => {
    const hold = new Promise<void>(() => undefined);
    const net = network({ hold });
    const controller = new AbortController();
    const { promise } = run(net.fetchFile, controller.signal);
    setTimeout(() => controller.abort(), 40);
    const error = await promise.catch((caught: unknown) => caught);
    expect((error as Error).name).toBe("AbortError");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(net.state.started.length).toBeLessThanOrEqual(3);
  });

  it("rejects at once when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const net = network();
    await expect(run(net.fetchFile, controller.signal).promise).rejects.toMatchObject({ name: "AbortError" });
    expect(net.state.started).toEqual([]);
  });
});
