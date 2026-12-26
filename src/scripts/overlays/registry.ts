/**
 * Every overlay the page can open: a modal dialog or sheet whose code is loaded on first use.
 * A new overlay is one entry here plus a module that exports `prepare`, `show` and `close` (and binds
 * its `<dialog data-dialog="<id>">` with `bindDialog`), markup that uses the dialog shell, and a
 * `toggles` entry in `src/lib/shortcuts/registry.ts` if it has a key.
 */

export type OverlayOptions = Readonly<Record<string, unknown>>;

/**
 * The contract that keeps an overtaken open from leaving a visible dialog behind: everything
 * asynchronous (imports, waiting for custom elements, data) happens in `prepare`, which must have
 * no visible effect; the host then calls `show` synchronously, and only when the open is still
 * the current one (it was not closed or replaced meanwhile). `show` must not await anything.
 */
export type OverlayModule = {
  /** Gets the overlay ready; false when there is nothing to show (the host then lets go of it). */
  prepare(options?: OverlayOptions): Promise<boolean>;
  /** Makes the overlay visible. Synchronous. */
  show(options?: OverlayOptions): void;
  close(): void;
};

type OverlayDefinition = {
  id: string;
  load(): Promise<OverlayModule>;
};

export const overlays = [
  { id: "palette", load: () => import("./palette") },
  { id: "settings", load: () => import("./settings") },
  { id: "shortcuts", load: () => import("./shortcuts") },
] as const satisfies readonly OverlayDefinition[];

export type OverlayId = (typeof overlays)[number]["id"];
