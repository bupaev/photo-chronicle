/** Cuts text at a word boundary and adds an ellipsis when it was longer than `limit`. */
export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit).replace(/\s+\S*$/, "");
  return `${cut}…`;
}
