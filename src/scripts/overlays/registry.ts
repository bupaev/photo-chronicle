/**
 * Every overlay the page can open: a modal dialog or sheet whose code is loaded on first use.
 * A new overlay is one entry here plus a module that exports `open` and `close` (and binds its
 * `ui-dialog` / `ui-drawer` with `bindDialog`), markup that uses the dialog shell, and a
 * `toggles` entry in `src/lib/shortcuts/registry.ts` if it has a key.
 */

export type OverlayOptions = Readonly<Record<string, unknown>>;

export type OverlayModule = {
  /** Shows the overlay; false when there was nothing to show (the host then lets go of it). */
  open(options?: OverlayOptions): boolean | Promise<boolean>;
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
