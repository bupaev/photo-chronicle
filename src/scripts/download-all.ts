import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { FileFailure, writeArchive } from "@/lib/download/archive";
import { formatBytes } from "@/lib/download/bytes";
import { archiveEntries, decodeDownloadFile, downloadTotals, type DownloadFile } from "@/lib/download/file";
import { mediaUrl } from "@/lib/media";
import { onPageLeave } from "@/scripts/page-lifecycle";

/**
 * "Download all" (`components/download/download-all.astro`): on click, fetches the list of files of
 * the page (`/data/downloads/...`), asks first when it is big, then writes ONE ZIP of the files in
 * the page's order. In a browser that can ask for a file (`showSaveFilePicker`, Chromium) the archive
 * is written to the chosen file as the bytes arrive, so memory stays flat whatever the size; elsewhere
 * (Safari, Firefox) the pieces are collected into a Blob and saved at the end. Three files are
 * requested at a time (`lib/download/archive.ts`). The button shows the progress and Cancel stops it.
 */

/** Above this many bytes the visitor is asked before the download starts (decimal MB, as shown). */
const CONFIRM_BYTES = 500_000_000;
const MESSAGE_MS = 6000;

type SaveFilePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable(): Promise<FileSystemWritableFileStream> }>;

/** `window.showSaveFilePicker`, where the browser has it. */
function filePicker(): SaveFilePicker | undefined {
  const candidate: unknown = "showSaveFilePicker" in window ? window.showSaveFilePicker : undefined;
  return typeof candidate === "function" ? (candidate as SaveFilePicker).bind(window) : undefined;
}

const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === "AbortError";

type Parts = {
  main: HTMLButtonElement;
  label: HTMLElement;
  fill: HTMLElement;
  cancel: HTMLButtonElement;
  status: HTMLElement;
};

function partsOf(root: HTMLElement): Parts | null {
  const main = root.querySelector<HTMLButtonElement>("[data-download-main]");
  const label = root.querySelector<HTMLElement>("[data-download-label]");
  const fillElement = root.querySelector<HTMLElement>("[data-download-fill]");
  const cancel = root.querySelector<HTMLButtonElement>("[data-download-cancel]");
  const status = root.querySelector<HTMLElement>("[data-download-status]");
  return main && label && fillElement && cancel && status ? { main, label, fill: fillElement, cancel, status } : null;
}

async function fetchList(url: string, signal: AbortSignal): Promise<DownloadFile> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(String(response.status));
  const file = decodeDownloadFile(await response.json());
  if (!file || file.items.length === 0) throw new Error("not a list of files");
  return file;
}

/** Saves a finished archive through a link, for browsers without a file picker. */
function saveBlob(parts: Uint8Array[], name: string): void {
  const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started by the time the task ends; the browser keeps the data it needs.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function setUpOne(root: HTMLElement): void {
  const parts = partsOf(root);
  const url = root.dataset["downloadUrl"];
  if (!parts || !url) return;
  const { main, label, fill: bar, cancel, status } = parts;
  const idleLabel = label.textContent ?? en.download.all;
  let phase: "idle" | "preparing" | "confirm" | "working" = "idle";
  let controller: AbortController | undefined;
  let pending: { file: DownloadFile } | undefined;
  let messageTimer: number | undefined;

  function say(message: string, kind: "info" | "error" = "info", keep = false): void {
    window.clearTimeout(messageTimer);
    status.textContent = message;
    if (kind === "error") status.dataset["kind"] = "error";
    else delete status.dataset["kind"];
    if (!keep && message !== "") messageTimer = window.setTimeout(() => say(""), MESSAGE_MS);
  }

  function show(next: typeof phase, text: string = idleLabel): void {
    phase = next;
    label.textContent = text;
    root.dataset["downloadPhase"] = next;
    const busy = next === "preparing" || next === "working";
    main.disabled = busy;
    main.setAttribute("aria-busy", String(busy));
    cancel.hidden = next === "idle";
    if (next === "idle") {
      bar.style.transform = "";
      main.style.minWidth = "";
    }
  }

  /** Back to the button; focus returns to it when it was on Cancel (which disappears). */
  function reset(): void {
    const focusMain = document.activeElement === cancel;
    controller = undefined;
    pending = undefined;
    show("idle");
    if (focusMain) main.focus();
  }

  function startWork(file: DownloadFile): void {
    const entries = archiveEntries(file);
    const { count, bytes: total } = downloadTotals(file);
    const abort = new AbortController();
    controller = abort;
    // The button grows as its text does; fixing the width of the first state keeps it from jumping.
    main.style.minWidth = `${main.offsetWidth}px`;
    show("working", fill(en.download.progress, { done: "0", total: String(count), size: formatBytes(0) }));
    say("");
    cancel.focus();
    void run(file, entries, total, abort);
  }

  async function run(
    file: DownloadFile,
    entries: ReturnType<typeof archiveEntries>,
    total: number,
    abort: AbortController,
  ): Promise<void> {
    const zipName = `${file.name}.zip`;
    const collected: Uint8Array[] = [];
    let writable: FileSystemWritableFileStream | undefined;
    try {
      const picker = filePicker();
      if (picker) {
        try {
          const handle = await picker({
            suggestedName: zipName,
            types: [{ description: en.download.zipDescription, accept: { "application/zip": [".zip"] } }],
          });
          writable = await handle.createWritable();
        } catch (error) {
          // The visitor closed the picker: nothing to do. Anything else (no user gesture any more, a
          // blocked picker) falls back to collecting the archive in memory.
          if (isAbort(error)) throw error;
        }
      }
      const stream = writable;
      const result = await writeArchive({
        folder: file.name,
        entries,
        urlOf: (entry) => mediaUrl(entry.path),
        fetchFile: (fileUrl, signal) => fetch(fileUrl, { signal }),
        sink: stream
          ? (chunk) => stream.write(chunk as Uint8Array<ArrayBuffer>)
          : (chunk) => {
              collected.push(chunk);
            },
        signal: abort.signal,
        onProgress: ({ files, bytes }) => {
          label.textContent = fill(en.download.progress, {
            done: String(files),
            total: String(entries.length),
            size: formatBytes(bytes),
          });
          bar.style.transform = `scaleX(${total > 0 ? Math.min(1, bytes / total) : 0})`;
        },
      });
      if (writable) await writable.close();
      else saveBlob(collected, zipName);
      reset();
      say(fill(en.download.done, { count: String(result.files), size: formatBytes(result.bytes) }));
    } catch (error) {
      await writable?.abort().catch(() => undefined);
      reset();
      if (isAbort(error)) say(abort.signal.aborted ? en.download.cancelled : "");
      else if (error instanceof FileFailure) say(fill(en.download.fileFailed, { name: error.entry.name }), "error", true);
      else say(en.download.saveFailed, "error", true);
    }
  }

  async function prepare(): Promise<void> {
    const abort = new AbortController();
    controller = abort;
    show("preparing", en.download.preparing);
    say("");
    cancel.focus();
    try {
      const file = await fetchList(url ?? "", abort.signal);
      const { count, bytes } = downloadTotals(file);
      if (bytes > CONFIRM_BYTES) {
        controller = undefined;
        pending = { file };
        show("confirm", en.download.start);
        say(fill(en.download.confirm, { count: String(count), size: formatBytes(bytes) }), "info", true);
        main.focus();
        return;
      }
      startWork(file);
    } catch (error) {
      reset();
      if (isAbort(error)) say(en.download.cancelled);
      else say(en.download.listFailed, "error", true);
    }
  }

  main.addEventListener("click", () => {
    if (phase === "idle") void prepare();
    else if (phase === "confirm" && pending) {
      const { file } = pending;
      pending = undefined;
      say("");
      startWork(file);
    }
  });

  cancel.addEventListener("click", () => {
    if (phase === "confirm") {
      reset();
      say("");
      return;
    }
    controller?.abort(new DOMException("Cancelled", "AbortError"));
  });

  // A page kept in the back/forward cache must not keep downloading behind the visitor.
  onPageLeave(() => {
    controller?.abort(new DOMException("Left the page", "AbortError"));
    reset();
    say("");
  });
}

export function setUpDownloadAll(): void {
  for (const root of document.querySelectorAll<HTMLElement>("[data-download-all]")) setUpOne(root);
}
