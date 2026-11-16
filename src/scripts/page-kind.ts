import type { PageKind } from "@/lib/shortcuts/registry";

/** What the page offers, to decide which shortcuts apply and which groups to list first. */
export function pageKind(): PageKind {
  if (document.querySelector("[data-photo-id]")) return "photo";
  if (document.querySelector(".tl-root")) return "grid";
  if (document.querySelector("#map")) return "map";
  return "other";
}
