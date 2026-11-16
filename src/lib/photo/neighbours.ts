export type Neighbours<T> = {
  /** The photo before the current one in timeline order, i.e. the newer one. */
  previous: T | undefined;
  /** The photo after the current one, i.e. the older one. */
  next: T | undefined;
  /** Up to `radius` photos on each side, with the current photo in the middle. */
  strip: { photo: T; offset: number }[];
};

/** Neighbours of `photos[index]` in a newest-first list. `offset` is negative for newer photos. */
export function neighboursAt<T>(
  photos: readonly T[],
  index: number,
  radius: number,
): Neighbours<T> {
  const strip: Neighbours<T>["strip"] = [];
  for (let offset = -radius; offset <= radius; offset++) {
    const photo = photos[index + offset];
    if (photo !== undefined) strip.push({ photo, offset });
  }
  return { previous: photos[index - 1], next: photos[index + 1], strip };
}
