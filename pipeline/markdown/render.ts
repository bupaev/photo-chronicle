import MarkdownIt from "markdown-it";
import type { MarkdownIt as Parser, RendererRule } from "markdown-it";

/**
 * The only place that turns markdown into HTML. Raw HTML in the source is never passed through
 * (`html: false` escapes it), and markdown-it refuses `javascript:`, `vbscript:` and `data:`
 * link targets, so the result can be inserted into pages as is.
 */

/** Album descriptions: paragraphs with bold, italic, strikethrough, links and inline code. */
const inline = new MarkdownIt("zero", { html: false, linkify: false, breaks: false });
inline.enable([
  "paragraph",
  "newline",
  "escape",
  "backticks",
  "strikethrough",
  "emphasis",
  "link",
  "entity",
]);

/** Story prose and text blocks: headings, lists, quotes and links on top of the inline set. */
const full = new MarkdownIt("commonmark", { html: false, linkify: false, breaks: false });
full.enable("strikethrough");
// Remote images are not allowed in stories: photos come from the album folder.
full.disable("image");

/** The page owns the `h1`, so story headings start at `h2` (and stop at `h6`). */
function shiftHeadings(md: Parser): void {
  const shift = (tag: string): string => `h${Math.min(6, Number(tag.slice(1)) + 1)}`;
  const open = md.renderer.rules.heading_open;
  const close = md.renderer.rules.heading_close;
  const fallback: RendererRule = (tokens, index, options, _env, self) =>
    self.renderToken(tokens, index, options);
  md.renderer.rules.heading_open = (tokens, index, options, env, self) => {
    const token = tokens[index];
    if (token) token.tag = shift(token.tag);
    return (open ?? fallback)(tokens, index, options, env, self);
  };
  md.renderer.rules.heading_close = (tokens, index, options, env, self) => {
    const token = tokens[index];
    if (token) token.tag = shift(token.tag);
    return (close ?? fallback)(tokens, index, options, env, self);
  };
}
shiftHeadings(full);

/** HTML for an album description; empty string when the source has no text. */
export function renderDescription(markdown: string): string {
  return inline.render(markdown).trim();
}

/** HTML for story prose and text blocks; empty string when the source has no text. */
export function renderStoryMarkdown(markdown: string): string {
  return full.render(markdown).trim();
}
