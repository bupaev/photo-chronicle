import type { StoryBlock, StoryCell } from "../../src/lib/schema.ts";
import { renderStoryMarkdown } from "./render.ts";

/**
 * The Obsidian layout syntax of stories (docs/requirements.md, "Markdown File Format"):
 *
 *     ![[a.jpg]] ![[b.jpg | 30%]] [[]]     one row: photos, optionally sharing it with the text
 *     ![[c.jpg]]                           consecutive lines form one layout, one row per line
 *     [[]]                                 the text slot on its own line: text below the photos
 *     > The text of the layout.            the blockquote right after the layout is its text
 *
 * Everything else is ordinary markdown and becomes prose blocks.
 */

export type LayoutToken =
  { kind: "photo"; name: string; width?: number; badWidth?: string } | { kind: "text" };

const TOKEN = /!\[\[([^\]]*)\]\]|\[\[\s*\]\]/g;
const PERCENT = /^(\d+(?:\.\d+)?)\s*%$/;

function parseEmbed(inner: string): LayoutToken {
  const bar = inner.indexOf("|");
  const target = (bar === -1 ? inner : inner.slice(0, bar)).trim();
  // `folder/name.jpg` embeds resolve by the file name alone.
  const name = target.split("/").at(-1)?.trim() ?? "";
  const option = bar === -1 ? "" : inner.slice(bar + 1).trim();
  const percent = PERCENT.exec(option);
  if (percent) {
    const width = Number(percent[1]);
    if (width > 0 && width <= 100) return { kind: "photo", name, width };
    return { kind: "photo", name, badWidth: option };
  }
  // A number without % (Obsidian pixel width) is not supported; free text is an alt text.
  if (/^\d+(x\d+)?$/.test(option)) return { kind: "photo", name, badWidth: option };
  return { kind: "photo", name };
}

/** The tokens of a layout line, or null when the line holds anything else. */
export function parseLayoutLine(line: string): LayoutToken[] | null {
  const tokens: LayoutToken[] = [];
  for (const match of line.matchAll(TOKEN)) {
    tokens.push(match[1] === undefined ? { kind: "text" } : parseEmbed(match[1]));
  }
  if (tokens.length === 0) return null;
  if (line.replace(TOKEN, "").trim() !== "") return null;
  return tokens;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * Widths in percent of a row. Cells without an explicit width share what the explicit ones leave,
 * equally; when nothing is left everything is scaled down to fit. Explicit widths that add up to
 * less than 100 stay as they are (the row is centred).
 */
export function resolveWidths(explicit: readonly (number | undefined)[]): number[] {
  const given = explicit.reduce<number>((sum, width) => sum + (width ?? 0), 0);
  const open = explicit.filter((width) => width === undefined).length;
  const share =
    open === 0 ? 0 : given < 100 ? (100 - given) / open : 100 / explicit.length;
  const widths = explicit.map((width) => width ?? share);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const scale = total > 100 ? 100 / total : 1;
  return widths.map((width) => round(width * scale));
}

export type ParsedStory = { blocks: StoryBlock[]; warnings: string[] };

type Row = LayoutToken[];

/** Consecutive layout lines starting at `start`, and the index after them. */
function readLayout(
  lines: readonly string[],
  start: number,
): { rows: Row[]; end: number } {
  const rows: Row[] = [];
  let index = start;
  while (index < lines.length) {
    const tokens = parseLayoutLine(lines[index] ?? "");
    if (!tokens) break;
    rows.push(tokens);
    index += 1;
  }
  return { rows, end: index };
}

const isQuote = (line: string | undefined): boolean =>
  line !== undefined && line.trimStart().startsWith(">");

/**
 * The blockquote that belongs to a layout: it starts right after the layout, or, when the layout
 * has a text slot, after blank lines. Returns its markdown without the `>` markers.
 */
function readQuote(
  lines: readonly string[],
  start: number,
  hasSlot: boolean,
): { text: string; end: number } | null {
  let index = start;
  if (hasSlot) {
    while (index < lines.length && (lines[index] ?? "").trim() === "") index += 1;
  }
  if (!isQuote(lines[index])) return null;
  const quoted: string[] = [];
  while (index < lines.length && isQuote(lines[index])) {
    quoted.push((lines[index] ?? "").trimStart().replace(/^>[ \t]?/, ""));
    index += 1;
  }
  return { text: quoted.join("\n"), end: index };
}

type Pending = { kind: "photo"; photoId: string } | { kind: "slot" };

type PhotoLookup = (name: string) => string | undefined;

function buildLayout(
  rows: readonly Row[],
  quote: string | null,
  lookup: PhotoLookup,
  context: string,
  warnings: string[],
): StoryBlock | null {
  const textHtml = quote === null ? "" : renderStoryMarkdown(quote);
  let slotUsed = false;
  const built: StoryCell[][] = [];

  for (const row of rows) {
    const explicit: (number | undefined)[] = [];
    const cells: Pending[] = [];
    for (const token of row) {
      if (token.kind === "text") {
        if (slotUsed) {
          warnings.push(
            `${context}: more than one [[]] in a layout, the extra one is ignored`,
          );
          continue;
        }
        slotUsed = true;
        cells.push({ kind: "slot" });
        explicit.push(undefined);
        continue;
      }
      const photoId = lookup(token.name);
      if (photoId === undefined) {
        warnings.push(
          `${context}: photo "${token.name}" not found in the folder, skipped`,
        );
        continue;
      }
      if (token.badWidth !== undefined) {
        warnings.push(
          `${context}: "${token.badWidth}" is not a usable width for "${token.name}" (use 1-100%), ignored`,
        );
      }
      cells.push({ kind: "photo", photoId });
      explicit.push(token.width);
    }
    const widths = resolveWidths(explicit);
    const resolved: StoryCell[] = [];
    cells.forEach((cell, position) => {
      const widthPercent = widths[position] ?? 100;
      if (cell.kind === "photo") {
        resolved.push({ kind: "photo", photoId: cell.photoId, widthPercent });
      } else if (textHtml !== "") {
        resolved.push({ kind: "text", html: textHtml, widthPercent });
      }
    });
    if (resolved.length > 0) built.push(resolved);
  }

  if (slotUsed && quote === null) {
    warnings.push(`${context}: [[]] has no blockquote after the layout, no text placed`);
  }
  // A blockquote after a layout without a slot is still the layout's text: it goes below.
  if (!slotUsed && textHtml !== "") {
    built.push([{ kind: "text", html: textHtml, widthPercent: 100 }]);
  }
  if (built.length === 0) return null;
  return { kind: "layout", rows: built.map((cells) => ({ cells })) };
}

/**
 * Splits a story body into prose and layout blocks. `lookup` maps a file name from an embed to a
 * photo id of the story's folder; unknown names are dropped with a warning.
 */
export function parseStoryBody(
  body: string,
  lookup: PhotoLookup,
  context: string,
): ParsedStory {
  const lines = body.split(/\r?\n/);
  const blocks: StoryBlock[] = [];
  const warnings: string[] = [];
  let prose: string[] = [];

  const flushProse = () => {
    const html = renderStoryMarkdown(prose.join("\n"));
    prose = [];
    if (html !== "") blocks.push({ kind: "prose", html });
  };

  let index = 0;
  while (index < lines.length) {
    const { rows, end } = readLayout(lines, index);
    if (rows.length === 0) {
      prose.push(lines[index] ?? "");
      index += 1;
      continue;
    }
    flushProse();
    const hasSlot = rows.some((row) => row.some((token) => token.kind === "text"));
    const quote = readQuote(lines, end, hasSlot);
    const block = buildLayout(rows, quote?.text ?? null, lookup, context, warnings);
    if (block) blocks.push(block);
    index = quote?.end ?? end;
  }
  flushProse();
  return { blocks, warnings };
}
