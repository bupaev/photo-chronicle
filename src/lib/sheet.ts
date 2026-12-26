/**
 * When a dragged bottom sheet closes: the drag is projected ahead by its speed at the release, as
 * a scroll with momentum would go on, and the sheet closes when that point is past its middle. So
 * a long slow drag closes it, a short flick closes it, and a flick back up keeps it.
 */
const MOMENTUM_MS = 400;

type SheetRelease = {
  /** How far down the sheet was dragged, px. */
  offset: number;
  /** Speed at the release, px per ms; positive is down. */
  velocity: number;
  /** Height of the sheet, px. */
  height: number;
};

export function sheetCloses({ offset, velocity, height }: SheetRelease): boolean {
  return offset > 0 && offset + velocity * MOMENTUM_MS > height / 2;
}
