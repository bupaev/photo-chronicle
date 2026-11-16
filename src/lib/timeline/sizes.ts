import type { GridScale } from "@/lib/preferences-config";

const MOBILE_QUERY = "(max-width: 768px)";
const COMPACT_QUERY = "(max-width: 1215px)";

/** Row heights and gaps from docs/ui-spec.md: [desktop/tablet, mobile]. */
export const ROW_HEIGHT = { small: [150, 96], medium: [260, 160] } as const;

const round = (value: number): number => Math.round(value * 10) / 10;

/**
 * `sizes` for a timeline image. In the justified grid an item is about `aspectRatio * rowHeight`
 * wide; in the large scale it is `min(content width, 85vh * aspectRatio)`.
 */
export function sizesFor(scale: GridScale, aspectRatio: number): string {
  if (scale === "large") {
    const height = `${round(85 * aspectRatio)}vh`;
    return [
      `${MOBILE_QUERY} min(calc(100vw - 16px), ${height})`,
      `${COMPACT_QUERY} min(calc(100vw - 128px), ${height})`,
      `min(calc(100vw - 216px), 1352px, ${height})`,
    ].join(", ");
  }
  const [regular, mobile] = ROW_HEIGHT[scale];
  return `${MOBILE_QUERY} ${round(aspectRatio * mobile)}px, ${round(aspectRatio * regular)}px`;
}
