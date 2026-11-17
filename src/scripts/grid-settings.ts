import { parseGapIndex } from "@/lib/grid/gap";
import type { RailMode } from "@/lib/grid/sizes";
import type { GridScale } from "@/lib/preferences-config";
import { getPreference } from "@/scripts/preferences";

/** What the grid's `sizes` and markup depend on, as the preferences have it now. */
type GridSettings = { scale: GridScale; gap: number; rail: RailMode };

export function gridSettings(): GridSettings {
  return {
    scale: getPreference("gridScale"),
    gap: parseGapIndex(getPreference("gridGap")),
    rail: getPreference("rail"),
  };
}
