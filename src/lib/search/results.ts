import { fill } from "@/i18n/format";
import * as en from "@/i18n/en";

/** Results rendered at a time; "Show more" adds the next batch. */
export const PAGE_SIZE = 200;

/** The sentence for the live region: how many photos were found and how many are shown. */
export function resultsSummary(count: number, shown: number): string {
  if (count === 0) return en.search.empty;
  if (count === 1) return en.search.resultsOne;
  if (shown < count) {
    return fill(en.search.resultsPartial, { count: String(count), shown: String(shown) });
  }
  return fill(en.search.resultsMany, { count: String(count) });
}
