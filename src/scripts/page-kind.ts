import { isPageKind, type PageKind } from "@/lib/shortcuts/registry";

/** The kind the page declared (`data-page` on `<html>`, set by the layout from its `page` prop). */
export function pageKind(): PageKind {
  const declared = document.documentElement.getAttribute("data-page");
  return isPageKind(declared) ? declared : "other";
}
