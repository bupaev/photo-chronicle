import * as en from "@/i18n/en";

/**
 * The button of the "Combine with" tags (`lib/search/tag-links.ts`): shows the whole list and folds
 * it again. Bound to the list, whose items the results page replaces with every search.
 */
export function setUpTagLinks(): void {
  document.querySelector(".tag-links")?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("[data-tags-all]");
    if (!button) return;
    const expand = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(expand));
    button.textContent = expand ? en.tags.showFewer : (button.dataset["tagsAll"] ?? "");
  });
}
