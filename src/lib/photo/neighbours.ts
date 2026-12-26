import * as en from "@/i18n/en";

export type Neighbours<T> = {
  /** The photo before the current one in the sequence (the newer one on the timeline); wraps to the last. */
  previous: T | undefined;
  /** The photo after the current one (the older one on the timeline); wraps to the first. */
  next: T | undefined;
  /** `previous` is the last photo of the sequence: stepping back wraps around. */
  wrapsPrevious: boolean;
  /** `next` is the first photo of the sequence: stepping on wraps around. */
  wrapsNext: boolean;
};

const mod = (value: number, length: number): number => ((value % length) + length) % length;

/**
 * Neighbours of `photos[index]` in a newest-first list. Stepping wraps around: the photo after the
 * last is the first and the photo before the first is the last. A sequence of one photo has no
 * neighbours.
 */
export function neighboursAt<T>(photos: readonly T[], index: number): Neighbours<T> {
  const length = photos.length;
  const alone = length < 2;
  return {
    previous: alone ? undefined : photos[mod(index - 1, length)],
    next: alone ? undefined : photos[mod(index + 1, length)],
    wrapsPrevious: !alone && index === 0,
    wrapsNext: !alone && index === length - 1,
  };
}

/** Accessible name of the previous / next link; says so when it wraps around. */
export function stepLabel(direction: "previous" | "next", wraps: boolean): string {
  if (direction === "previous") return wraps ? en.photoContext.previousWrap : en.photoContext.previous;
  return wraps ? en.photoContext.nextWrap : en.photoContext.next;
}
