/**
 * When a video was taken, as the repository keeps it: wall time plus UTC offset (`takenAt`, `utcOffset`).
 * A video file has no capture offset: QuickTime's `CreateDate` is a UTC instant. The order of sources
 * (docs/video-plan.md, "Metadata"):
 *
 * 1. a capture field with a zone in the file (QuickTime `CreationDate`): as written;
 * 2. Lightroom's capture time (wall time, from the catalogue) when the owner edited it (it differs from the
 *    file's UTC instant; Lightroom otherwise stores that instant), with the offset derived from the file's
 *    UTC instant, rounded to 15 minutes;
 * 3. the file's UTC instant, with the offset of the nearest photo of the same folder, else the owner's
 *    zone (a warning);
 * 4. the date in the file name at midnight (a warning), as for photos.
 *
 * Zero dates, dates before 1990 and dates in the future are never taken. Everything is computed in UTC
 * arithmetic and with `Intl` for the owner's zone: the machine's own time zone is never consulted.
 */
import { parseFileNameDate } from "./folder-name.ts";

/** The owner's time zone, for a video that gives no other hint of where it was taken. */
const OWNER_ZONE = "Europe/Berlin";

const MINUTE = 60_000;
const QUARTER_HOUR = 15 * MINUTE;
const DAY = 24 * 60 * MINUTE;
const MAX_OFFSET = 14 * 60 * MINUTE;
const FIRST_YEAR = 1990;

export type TakenAtInput = {
  fileName: string;
  /** QuickTime `CreateDate` as ExifTool prints it (`2026:01:12 13:34:00`): a UTC instant. */
  createDate?: string | undefined;
  /** QuickTime `CreationDate` (Apple): wall time with a zone (`2026:01:12 14:34:00+01:00`). */
  creationDate?: string | undefined;
  /** Lightroom's `captureTime`: wall time without a zone (`2026-01-12T14:58:58.028`). */
  lightroomWall?: string | undefined;
  /** `takenAt` and `utcOffset` of the photos in the video's folder. */
  neighbours: readonly { takenAt: string; utcOffset: string | null }[];
  now: Date;
  zone?: string;
};

type TakenAt = { takenAt: string; utcOffset: string | null; warnings: string[] };

const DATE = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/;

type Parsed = { wallMs: number; offsetMs: number | null };

/** The wall time as milliseconds read as UTC, and the zone the text carries (null: none). */
function parse(text: string | undefined): Parsed | undefined {
  const match = text === undefined ? null : DATE.exec(text.trim());
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, zone] = match;
  if (year === "0000" || month === "00" || day === "00") return undefined;
  const wallMs = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  if (Number.isNaN(wallMs)) return undefined;
  if (zone === undefined) return { wallMs, offsetMs: null };
  if (zone === "Z") return { wallMs, offsetMs: 0 };
  const parts = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
  if (!parts?.[2] || !parts[3]) return undefined;
  const offsetMs = (parts[1] === "-" ? -1 : 1) * (Number(parts[2]) * 60 + Number(parts[3])) * MINUTE;
  return Math.abs(offsetMs) <= MAX_OFFSET ? { wallMs, offsetMs } : undefined;
}

/** Not a zero date, not before 1990, not in the future (a day of slack for clocks). */
function plausible(ms: number, now: Date): boolean {
  return new Date(ms).getUTCFullYear() >= FIRST_YEAR && ms <= now.getTime() + DAY;
}

const two = (value: number): string => String(value).padStart(2, "0");

/** `+01:00`. */
function formatOffset(offsetMs: number): string {
  const minutes = Math.round(Math.abs(offsetMs) / MINUTE);
  return `${offsetMs < 0 ? "-" : "+"}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

function formatWall(wallMs: number): string {
  const date = new Date(wallMs);
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}T${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())}`;
}

/** The offset of `zone` at an instant, from `Intl` (`GMT+1`, `GMT+05:30`, `GMT`). */
export function zoneOffsetMs(zone: string, instantMs: number): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
    .formatToParts(new Date(instantMs))
    .find((part) => part.type === "timeZoneName")?.value;
  const match = name === undefined ? null : /^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/.exec(name);
  if (!match) throw new Error(`Cannot read the offset of the time zone ${zone}`);
  if (match[1] === undefined) return 0;
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0)) * MINUTE;
}

/** The offset of the photo of the folder taken nearest to `instantMs`; a photo without an offset says nothing. */
function nearestOffset(
  neighbours: TakenAtInput["neighbours"],
  instantMs: number,
): number | undefined {
  let best: { distance: number; offsetMs: number } | undefined;
  for (const { takenAt, utcOffset } of neighbours) {
    const wall = parse(takenAt);
    const zone = parse(`2000-01-01T00:00:00${utcOffset ?? ""}`);
    if (!wall || zone?.offsetMs === null || zone?.offsetMs === undefined) continue;
    const distance = Math.abs(wall.wallMs - zone.offsetMs - instantMs);
    if (!best || distance < best.distance) best = { distance, offsetMs: zone.offsetMs };
  }
  return best?.offsetMs;
}

/** The capture time of a video, or null when no source gives a plausible one. */
export function resolveVideoTakenAt(input: TakenAtInput): TakenAt | null {
  const { now, fileName } = input;
  const zone = input.zone ?? OWNER_ZONE;

  const written = parse(input.creationDate);
  if (written?.offsetMs != null && plausible(written.wallMs - written.offsetMs, now)) {
    return { takenAt: formatWall(written.wallMs), utcOffset: formatOffset(written.offsetMs), warnings: [] };
  }

  const created = parse(input.createDate);
  // QuickTime dates are UTC; a stated zone is honoured, none means UTC.
  const instant =
    created && plausible(created.wallMs - (created.offsetMs ?? 0), now)
      ? created.wallMs - (created.offsetMs ?? 0)
      : undefined;

  const lightroom = parse(input.lightroomWall);
  // For a video, Lightroom stores the file's UTC instant as its capture time unless the owner edited it
  // (seen on 2026-11-18 with Sony and Pixel clips). A capture time equal to the instant therefore says
  // nothing about the zone: the instant rule below decides. A different one is a deliberate edit.
  const lightroomEdited =
    lightroom !== undefined && (instant === undefined || Math.round((lightroom.wallMs - instant) / QUARTER_HOUR) !== 0);
  if (lightroom && lightroomEdited && plausible(lightroom.wallMs, now)) {
    let offsetMs: number | undefined;
    if (instant !== undefined) {
      const derived = Math.round((lightroom.wallMs - instant) / QUARTER_HOUR) * QUARTER_HOUR;
      if (Math.abs(derived) <= MAX_OFFSET) offsetMs = derived;
    }
    offsetMs ??= nearestOffset(input.neighbours, lightroom.wallMs);
    return {
      takenAt: formatWall(lightroom.wallMs),
      utcOffset: offsetMs === undefined ? null : formatOffset(offsetMs),
      warnings: [],
    };
  }

  if (instant !== undefined) {
    const neighbour = nearestOffset(input.neighbours, instant);
    const offsetMs = neighbour ?? zoneOffsetMs(zone, instant);
    return {
      takenAt: formatWall(instant + offsetMs),
      utcOffset: formatOffset(offsetMs),
      warnings:
        neighbour === undefined
          ? [`${fileName}: capture offset unknown, using the time zone ${zone} for the UTC capture time`]
          : [],
    };
  }

  const date = parseFileNameDate(fileName);
  if (!date || !plausible(Date.parse(`${date}T00:00:00Z`), now)) return null;
  return {
    takenAt: `${date}T00:00:00`,
    utcOffset: null,
    warnings: [`${fileName}: no capture time in the file, using the file name date ${date} at 00:00:00`],
  };
}
