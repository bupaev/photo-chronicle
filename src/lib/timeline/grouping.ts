import { monthKey } from "./dates";

export type MonthGroup<T> = { key: string; items: T[] };

/** Groups consecutive items by month, keeping their order (newest first stays newest first). */
export function groupByMonth<T extends { takenAt: string }>(
  items: readonly T[],
): MonthGroup<T>[] {
  const groups: MonthGroup<T>[] = [];
  for (const item of items) {
    const key = monthKey(item.takenAt);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, items: [item] });
  }
  return groups;
}
