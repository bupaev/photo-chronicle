/**
 * A "Back" link that goes through history when it can: the link is a real link to the page it
 * leads to (it works without JavaScript and in a new tab), and a plain click goes back `steps()`
 * entries instead when the visitor came from that page, which restores its scroll position.
 * `steps` is read at click time; 0 leaves the click to the link. Used by the photo page's Back
 * and by the back link of albums and stories.
 */
export function bindHistoryBack(link: HTMLAnchorElement, steps: () => number): void {
  link.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const count = steps();
    if (count === 0) return;
    event.preventDefault();
    history.go(-count);
  });
}
