import { slugify } from "../src/lib/slug.ts";

export function photoIdFromFileName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  return stem.toLowerCase();
}

export function albumId(title: string, date: string): string {
  const slug = slugify(title) || "album";
  return `${slug}-${date}`;
}
