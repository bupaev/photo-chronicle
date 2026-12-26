import { dataPaths } from "@/lib/data-paths";
import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { neighboursAt, type Neighbours } from "@/lib/photo/neighbours";
import { parseQuery, serializeQuery } from "@/lib/search/query";

/**
 * The context a photo is opened from decides what "previous" and "next" mean. It travels in the
 * `in` query parameter of the (still canonical) photo URL, so links work when shared and need no
 * storage: `?in=album:<id>`, `?in=story:<id>`, `?in=tag:<id>`, `?in=search:<search query string>`; no parameter
 * means the timeline.
 */
export type PhotoContext =
  | { kind: "timeline" }
  | { kind: "album"; id: string }
  | { kind: "story"; id: string }
  | { kind: "tag"; id: string }
  /** `query` is the results page's query string without the `?` (possibly empty). */
  | { kind: "search"; query: string };

const TIMELINE_CONTEXT: PhotoContext = { kind: "timeline" };

/** Name of the query parameter. */
const CONTEXT_PARAM = "in";

function rawParam(search: string): string | null {
  for (const pair of search.replace(/^\?/, "").split("&")) {
    const separator = pair.indexOf("=");
    const name = separator === -1 ? pair : pair.slice(0, separator);
    if (name !== CONTEXT_PARAM) continue;
    const raw = separator === -1 ? "" : pair.slice(separator + 1);
    try {
      return decodeURIComponent(raw.replace(/\+/g, " "));
    } catch {
      return null;
    }
  }
  return null;
}

/** Reads the context from `location.search`; anything missing or malformed is the timeline. */
export function parseContext(search: string): PhotoContext {
  const value = rawParam(search);
  if (value === null) return TIMELINE_CONTEXT;
  const separator = value.indexOf(":");
  if (separator === -1) return TIMELINE_CONTEXT;
  const kind = value.slice(0, separator);
  const payload = value.slice(separator + 1);
  if (kind === "search") return { kind, query: payload };
  if ((kind === "album" || kind === "story" || kind === "tag") && payload !== "") {
    return { kind, id: payload };
  }
  return TIMELINE_CONTEXT;
}

/** The query string (`?in=…`) for a context, or "" for the timeline. */
export function contextQuery(context: PhotoContext): string {
  switch (context.kind) {
    case "timeline":
      return "";
    case "album":
    case "story":
    case "tag":
      return `?${CONTEXT_PARAM}=${context.kind}:${encodeURIComponent(context.id)}`;
    case "search":
      return `?${CONTEXT_PARAM}=search:${encodeURIComponent(context.query)}`;
  }
}

/** Context of a results page showing the search `query` (its own query string, with or without `?`). */
export function searchContext(search: string): PhotoContext {
  return { kind: "search", query: serializeQuery(parseQuery(search)).replace(/^\?/, "") };
}

/** Where Back goes: the album, the story, the tag, the results (query restored) or the timeline. */
export function backHref(context: PhotoContext): string {
  switch (context.kind) {
    case "timeline":
      return "/";
    case "album":
    case "story":
    case "tag":
      return `/${context.kind}/${encodeURIComponent(context.id)}/`;
    case "search": {
      const query = serializeQuery(parseQuery(context.query));
      return `/search/${query}`;
    }
  }
}

/** Static JSON with the ordered photos of an album, a story or a tag; null for the other contexts. */
export function contextDataUrl(context: PhotoContext): string | null {
  if (context.kind === "timeline" || context.kind === "search") return null;
  return dataPaths.context(context.kind, context.id);
}

/** Accessible name of the Back link. `title` is the album or story title or the tag, when known. */
export function backLabel(context: PhotoContext, title: string | undefined): string {
  switch (context.kind) {
    case "timeline":
      return en.photoContext.backLabel;
    case "search":
      return en.photoContext.backToSearch;
    case "album":
      return fill(en.photoContext.backToAlbum, { title: title ?? context.id });
    case "story":
      return fill(en.photoContext.backToStory, { title: title ?? context.id });
    case "tag":
      return fill(en.photoContext.backToTag, { title: title ?? context.id });
  }
}

/** `Old Port · 12 / 56`; empty for the timeline. */
export function contextLabel(
  context: PhotoContext,
  title: string | undefined,
  position: number,
  total: number,
): string {
  if (context.kind === "timeline") return "";
  const name = context.kind === "search" ? en.photoContext.searchTitle : (title ?? context.id);
  return fill(en.photoContext.position, {
    title: name,
    position: String(position),
    total: String(total),
  });
}

type SequenceView<T> = Neighbours<T> & {
  /** Zero-based index of the photo in the sequence. */
  index: number;
  total: number;
  /** One-based, as shown to visitors. */
  position: number;
};

/** Where the photo `id` sits in an ordered sequence, with its neighbours; null when it is not part of it. */
export function sequenceView<T extends { id: string }>(
  items: readonly T[],
  id: string,
): SequenceView<T> | null {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return null;
  return {
    ...neighboursAt(items, index),
    index,
    total: items.length,
    position: index + 1,
  };
}

/**
 * True when `referrer` (`document.referrer`) is the page Back would open, so that Back can go
 * through history and keep the scroll position. Result pages compare their normalised query.
 */
export function referrerIsTarget(
  referrer: string,
  target: string,
  origin: string,
): boolean {
  let from: URL;
  let to: URL;
  try {
    from = new URL(referrer);
    to = new URL(target, origin);
  } catch {
    return false;
  }
  if (from.origin !== origin || from.pathname !== to.pathname) return false;
  if (to.pathname !== "/search/") return true;
  return (
    serializeQuery(parseQuery(from.search)) === serializeQuery(parseQuery(to.search))
  );
}
