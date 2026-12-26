import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { escapeHtml } from "@/lib/html";
import { searchHref, type SearchQuery } from "./query";
import { relatedTags } from "./related-tags";

/** Tags shown before "Show all", on a phone and on wider screens. */
const SHOWN = { mobile: 5, desktop: 10 } as const;

/**
 * The links that add one more tag to a search, for the tag page (at build time) and the results
 * page (in the browser): `<li>` items for a `.tag-links` list (`styles/tag-links.scss`).
 * The tags past the first ones are marked `data-extra` (on a phone only, or everywhere) and hidden
 * by the CSS until the button at the end is pressed (`scripts/tag-links.ts`).
 */
export function renderTagLinks(
  photos: readonly { tags: readonly string[] }[],
  query: Partial<SearchQuery>,
): string {
  const related = relatedTags(photos);
  const links = related
    .map(({ tag, count }, index) => {
      const extra =
        index < SHOWN.mobile ? "" : ` data-extra="${index < SHOWN.desktop ? "mobile" : "all"}"`;
      const href = searchHref({ ...query, tags: [...(query.tags ?? []), tag] });
      const name = fill(count === 1 ? en.tags.combineOne : en.tags.combineMany, {
        label: tag,
        count: String(count),
      });
      return (
        `<li${extra}><a class="tag-link" href="${escapeHtml(href)}" aria-label="${escapeHtml(name)}">` +
        `${escapeHtml(tag)} <span class="tag-count">${count}</span></a></li>`
      );
    })
    .join("");
  if (related.length <= SHOWN.mobile) return links;
  const label = escapeHtml(fill(en.tags.showAll, { count: String(related.length) }));
  const where = related.length <= SHOWN.desktop ? "mobile" : "all";
  return (
    `${links}<li class="tag-more" data-more="${where}"><button class="tag-more-button" type="button" ` +
    `aria-expanded="false" data-tags-all="${label}">${label}</button></li>`
  );
}
