import type { StoryBlock } from "@/lib/schema";

/** Photos of a story in the order they appear in its text, each once. */
export function storyPhotoOrder(blocks: readonly StoryBlock[]): string[] {
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.kind !== "layout") continue;
    for (const row of block.rows) {
      for (const cell of row.cells) {
        if (cell.kind === "photo") seen.add(cell.photoId);
      }
    }
  }
  return [...seen];
}
