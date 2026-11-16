const monthFormatter = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
// British English gives the day-first order ("10 September 2026").
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** `"2026-09"` for a local wall-clock string such as `"2026-09-10T14:31"`. */
export function monthKey(takenAt: string): string {
  return takenAt.slice(0, 7);
}

/** Wall-clock parts as a local `Date`, so the formatter never shifts the day. */
function localDate(year: number, month: number, day: number): Date {
  return new Date(year, month - 1, day);
}

/** `"September 2026"` for `"2026-09"`. */
export function formatMonth(key: string): string {
  const [year = "", month = ""] = key.split("-");
  return monthFormatter.format(localDate(Number(year), Number(month), 1));
}

/** `"10 September 2026"`-style date (English order) for a local wall-clock string. */
export function formatDate(takenAt: string): string {
  const [year = "", month = "", day = ""] = takenAt.slice(0, 10).split("-");
  return dateFormatter.format(localDate(Number(year), Number(month), Number(day)));
}
