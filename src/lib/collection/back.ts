import { referrerIsTarget } from "@/lib/photo/context";

/**
 * How far "back to the list" goes through history. On an album or a story, the link to the list
 * goes back one entry when the visitor came from that very list (which restores its scroll
 * position), and follows the link otherwise (opened directly, from a search, from another album).
 */
export function listStepsBack(referrer: string, target: string, origin: string): 0 | 1 {
  return referrerIsTarget(referrer, target, origin) ? 1 : 0;
}
