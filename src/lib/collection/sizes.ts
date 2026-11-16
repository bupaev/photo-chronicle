const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * `sizes` for a card in the album and story lists: one column on mobile, two with the compact
 * rail, three beside the wide rail; the column is capped at the 1400 px content width.
 */
export function cardSizes(): string {
  return [
    "(max-width: 768px) calc(100vw - 16px)",
    "(max-width: 1215px) calc((100vw - 148px) / 2)",
    "calc((min(100vw - 216px, 1352px) - 40px) / 3)",
  ].join(", ");
}

/**
 * `sizes` for a photo that takes `widthPercent` of a story row (the story column is at most
 * 1360 px wide and the viewport minus the rail and padding below that); full width on mobile.
 */
export function storyPhotoSizes(widthPercent: number): string {
  const share = round(widthPercent / 100);
  return ["(max-width: 768px) 100vw", `calc(min(100vw - 216px, 1360px) * ${share})`].join(
    ", ",
  );
}
