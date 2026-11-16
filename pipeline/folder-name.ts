export type ParsedFolderName = {
  /** yyyy-mm-dd */
  date: string;
  title: string;
};

const COMPACT = /^(\d{4})(\d{2})(\d{2})\s*-\s*(.+)$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:\s+-\s+|\s+)(.+)$/;

export function isValidDate(year: number, month: number, day: number): boolean {
  if (year < 1800 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

/** Parses `YYYYMMDD - Title` or `YYYY-MM-DD Title`. Returns null if the name matches neither. */
export function parseFolderName(name: string): ParsedFolderName | null {
  const match = COMPACT.exec(name) ?? ISO.exec(name);
  if (!match) return null;
  const [, yearText, monthText, dayText, rawTitle] = match;
  if (!yearText || !monthText || !dayText || !rawTitle) return null;
  const title = rawTitle.trim();
  if (title === "") return null;
  if (!isValidDate(Number(yearText), Number(monthText), Number(dayText))) return null;
  return { date: `${yearText}-${monthText}-${dayText}`, title };
}

/** Date prefix `YYYYMMDD` of a photo file name as yyyy-mm-dd, or null. */
export function parseFileNameDate(fileName: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?!\d)/.exec(fileName);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  if (!yearText || !monthText || !dayText) return null;
  if (!isValidDate(Number(yearText), Number(monthText), Number(dayText))) return null;
  return `${yearText}-${monthText}-${dayText}`;
}
