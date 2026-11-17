import { en } from "@/i18n/en";

export type Neighbours<T> = {
  /** The photo before the current one in the sequence (the newer one on the timeline); wraps to the last. */
  previous: T | undefined;
  /** The photo after the current one (the older one on the timeline); wraps to the first. */
  next: T | undefined;
  /** `previous` is the last photo of the sequence: stepping back wraps around. */
  wrapsPrevious: boolean;
  /** `next` is the first photo of the sequence: stepping on wraps around. */
  wrapsNext: boolean;
  /** Up to `radius` photos on each side, with the current photo in the middle. */
  strip: { photo: T; offset: number }[];
};

const mod = (value: number, length: number): number => ((value % length) + length) % length;

/**
 * Neighbours of `photos[index]` in a newest-first list. Stepping wraps around: the photo after the
 * last is the first and the photo before the first is the last, and so does the filmstrip. A
 * sequence of one photo has no neighbours; one shorter than the strip shows each photo once,
 * centred on the current one. `offset` is negative for the photos before the current one.
 */
export function neighboursAt<T>(
  photos: readonly T[],
  index: number,
  radius: number,
): Neighbours<T> {
  const length = photos.length;
  const strip: Neighbours<T>["strip"] = [];
  const count = Math.min(length, 2 * radius + 1);
  const first = -Math.floor((count - 1) / 2);
  for (let step = 0; step < count; step++) {
    const offset = first + step;
    const photo = photos[mod(index + offset, length)];
    if (photo !== undefined) strip.push({ photo, offset });
  }
  const alone = length < 2;
  return {
    previous: alone ? undefined : photos[mod(index - 1, length)],
    next: alone ? undefined : photos[mod(index + 1, length)],
    wrapsPrevious: !alone && index === 0,
    wrapsNext: !alone && index === length - 1,
    strip,
  };
}

/** Accessible name of the previous / next link; says so when it wraps around. */
export function stepLabel(direction: "previous" | "next", wraps: boolean): string {
  if (direction === "previous") return wraps ? en.photo.previousWrap : en.photo.previous;
  return wraps ? en.photo.nextWrap : en.photo.next;
}
