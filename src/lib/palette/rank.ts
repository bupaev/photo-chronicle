import { normalizeText } from "@/lib/search/normalize";

/**
 * How well one normalised word matches a normalised label: 4 for the start of the label, 3 for
 * the start of any of its words, 1 for any other substring, 0 for no match.
 */
export function wordScore(word: string, label: string): number {
  if (label.startsWith(word)) return 4;
  if (label.includes(` ${word}`)) return 3;
  return label.includes(word) ? 1 : 0;
}

/**
 * Score of a label for a query's words: every word must match (AND), and the score is the sum
 * of the word scores, so prefix matches rank above substring matches. 0 means "no match"; an
 * empty word list matches everything with score 1.
 */
export function rankLabel(label: string, words: readonly string[]): number {
  if (words.length === 0) return 1;
  const normalized = normalizeText(label);
  let total = 0;
  for (const word of words) {
    const score = wordScore(word, normalized);
    if (score === 0) return 0;
    total += score;
  }
  return total;
}

/** Items with a positive score, best first; equal scores keep their original order. */
export function rankItems<T>(
  items: readonly T[],
  words: readonly string[],
  text: (item: T) => string,
): T[] {
  return items
    .map((item, index) => ({ item, index, score: rankLabel(text(item), words) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}
