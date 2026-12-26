/** ASCII names for URLs: the ids of albums and stories (pipeline) and of tags (`collection/tags.ts`). */

const CYRILLIC: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  є: "ye",
  і: "i",
  ї: "yi",
  ґ: "g",
};

const GERMAN_AND_LIGATURES: Record<string, string> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ł: "l",
  þ: "th",
};

/** Lowercases and maps Cyrillic, German umlauts and other Latin diacritics to ASCII. */
export function transliterate(text: string): string {
  let result = "";
  for (const char of text.toLowerCase()) {
    result += CYRILLIC[char] ?? GERMAN_AND_LIGATURES[char] ?? char;
  }
  return result.normalize("NFKD").replace(/\p{M}+/gu, "");
}

/** ASCII slug: lowercase letters, digits and single hyphens. Empty if nothing usable remains. */
export function slugify(text: string): string {
  return transliterate(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
