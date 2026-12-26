import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { escapeHtml } from "@/lib/html";
import { searchHref, type SearchQuery } from "./query";
import { relatedTags } from "./related-tags";

/**
 * The links that add one more tag to a search, for the tag page (at build time) and the results
 * page (in the browser): `<li>` items for a `.tag-links` list (`styles/tag-links.scss`).
 */
export function renderTagLinks(
  photos: readonly { tags: readonly string[] }[],
  query: Partial<SearchQuery>,
): string {
  return relatedTags(photos)
    .map(({ tag, count }) => {
      const href = searchHref({ ...query, tags: [...(query.tags ?? []), tag] });
      const name = fill(count === 1 ? en.tags.combineOne : en.tags.combineMany, {
        label: tag,
        count: String(count),
      });
      return (
        `<li><a class="tag-link" href="${escapeHtml(href)}" aria-label="${escapeHtml(name)}">` +
        `${escapeHtml(tag)} <span class="tag-count">${count}</span></a></li>`
      );
    })
    .join("");
}
