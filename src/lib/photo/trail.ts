import { referrerIsTarget } from "@/lib/photo/context";

/**
 * The trail of photo pages since the visitor left a list (timeline, album, story, results):
 * every previous or next step adds one history entry, and Back should return to the list by
 * going back through all of them, which restores the list's scroll position.
 */
export type Trail = {
  /** This photo page. */
  url: string;
  /** Photo pages visited since `origin`, this one included. */
  depth: number;
  /** The page the trail started on. */
  origin: string;
};

function isPhotoPage(url: URL): boolean {
  return /^(?:\/u\/[^/]+)?\/photo\//.test(url.pathname);
}

/**
 * The trail of the page that has just loaded, from its referrer and the trail of the page the
 * visitor came from (`last`); null when there is no usable trail (opened directly, from another
 * site, or in a new tab).
 */
export function extendTrail(
  referrer: string,
  current: string,
  last: Trail | null,
  origin: string,
): Trail | null {
  let from: URL;
  try {
    from = new URL(referrer);
  } catch {
    return null;
  }
  if (from.origin !== origin) return null;
  if (!isPhotoPage(from)) return { url: current, depth: 1, origin: referrer };
  if (last === null || last.url !== referrer) return null;
  return { url: current, depth: last.depth + 1, origin: last.origin };
}

/** How many entries Back goes back through: the trail's depth when it started on `target`, else 0. */
export function stepsBack(trail: Trail | null, target: string, origin: string): number {
  if (trail === null || trail.depth < 1) return 0;
  return referrerIsTarget(trail.origin, target, origin) ? trail.depth : 0;
}

/** Validates a trail read from storage or history state. */
export function parseTrail(value: unknown): Trail | null {
  if (typeof value !== "object" || value === null) return null;
  const url: unknown = "url" in value ? value.url : undefined;
  const depth: unknown = "depth" in value ? value.depth : undefined;
  const origin: unknown = "origin" in value ? value.origin : undefined;
  if (typeof url !== "string" || typeof origin !== "string") return null;
  if (typeof depth !== "number" || !Number.isInteger(depth) || depth < 1) return null;
  return { url, depth, origin };
}

/** The `sessionStorage` key of the trail of pages; cleared when the visitor signs out. */
export const TRAIL_KEY = "pc:photo-trail";
