import * as en from "@/i18n/en";

/** `340 KB`, `1.3 MB`, `17.6 MB`, `1.24 GB` (decimal units, as the operating systems show file sizes). */
export function formatBytes(bytes: number): string {
  const units = en.download.units;
  if (bytes < 1000) return `${Math.max(0, Math.round(bytes))} ${units.byte}`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} ${units.kilobyte}`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} ${units.megabyte}`;
  return `${(bytes / 1_000_000_000).toFixed(2)} ${units.gigabyte}`;
}
