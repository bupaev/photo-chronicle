import { describe, expect, it } from "vitest";
import {
  fileName,
  formatAperture,
  formatCamera,
  formatCoordinates,
  formatDateTime,
  formatExposure,
  formatLocation,
  formatPixelSize,
  formatShutter,
  locationParts,
  osmUrl,
  resolveTitle,
} from "./format";
import { photoJpeg, photoSrcset, photoVariants } from "./image";
import { neighboursAt, stepLabel } from "./neighbours";
import { placeholderDataUrl } from "@/lib/build/placeholder";
import { photoSizes } from "./sizes";

const variant = (width: number, height: number, hash = "3f9a1c72", ext = "avif") => ({
  width,
  height,
  path: `2026/p.w${Math.max(width, height)}.${hash}.${ext}`,
  bytes: 1000,
});

describe("date and title", () => {
  it("formats the wall-clock time without shifting it", () => {
    expect(formatDateTime("2026-09-10T16:24:22")).toBe("10 September 2026, 16:24");
    expect(formatDateTime("2026-01-01T00:05:00")).toBe("1 January 2026, 00:05");
  });

  it("falls back to the date without time when there is no title", () => {
    expect(resolveTitle({ title: "Laughter", takenAt: "2026-09-10T16:24:22" })).toBe(
      "Laughter",
    );
    expect(resolveTitle({ takenAt: "2026-09-10T16:24:22" })).toBe("10 September 2026");
  });
});

describe("exposure", () => {
  it("joins the known parts", () => {
    expect(
      formatExposure({ focalLength: 70, aperture: 4, shutter: "1/160", iso: 5000 }),
    ).toBe("70 mm · ƒ/4 · 1/160 s · ISO 5000");
  });

  it("skips missing parts and may be empty", () => {
    expect(formatExposure({ aperture: 2.8, iso: 100 })).toBe("ƒ/2.8 · ISO 100");
    expect(formatExposure({})).toBe("");
    expect(formatExposure(undefined)).toBe("");
  });

  it("falls back to the 35 mm equivalent focal length", () => {
    expect(formatExposure({ focalLength35: 35 })).toBe("35 mm");
  });

  it("writes apertures and shutters compactly", () => {
    expect(formatAperture(4)).toBe("ƒ/4");
    expect(formatAperture(1.8)).toBe("ƒ/1.8");
    expect(formatShutter("1/160")).toBe("1/160 s");
    expect(formatShutter("2")).toBe("2 s");
    expect(formatShutter("2.5")).toBe("2.5 s");
    expect(formatShutter("0.3")).toBe("0.3 s");
    expect(formatShutter("4/1")).toBe("4 s");
  });
});

describe("size, camera, tags, file", () => {
  it("formats the pixel size", () => {
    expect(formatPixelSize(4096, 2731)).toBe("4096 × 2731");
  });

  it("does not repeat the make", () => {
    expect(formatCamera({ make: "SONY", model: "ILCE-7CM2" })).toBe("SONY ILCE-7CM2");
    expect(formatCamera({ make: "Canon", model: "Canon EOS R5" })).toBe("Canon EOS R5");
    expect(formatCamera({ model: "X100V" })).toBe("X100V");
    expect(formatCamera(undefined)).toBe("");
  });

  it("strips folders from the file name", () => {
    expect(fileName("20260910 - Rain in Lisbon/20260910-DSC00454.jpg")).toBe(
      "20260910-DSC00454.jpg",
    );
    expect(fileName("a.jpg")).toBe("a.jpg");
  });
});

describe("place", () => {
  it("formats coordinates with hemispheres", () => {
    expect(formatCoordinates({ lat: 52.520824, lon: 13.409406 })).toBe(
      "52.5208° N, 13.4094° E",
    );
    expect(formatCoordinates({ lat: -33.8688, lon: -70.5 })).toBe(
      "33.8688° S, 70.5000° W",
    );
    expect(formatCoordinates({ lat: 0, lon: 0 })).toBe("0.0000° N, 0.0000° E");
  });

  it("joins the location and drops consecutive duplicates", () => {
    expect(
      formatLocation({
        sublocation: "Tiergarten",
        city: "Berlin",
        state: "Berlin",
        country: "Germany",
      }),
    ).toBe("Tiergarten, Berlin, Germany");
    expect(formatLocation({ city: "Paris", country: "France" })).toBe("Paris, France");
    expect(formatLocation({ country: "Germany" })).toBe("Germany");
    expect(formatLocation({})).toBe("");
    expect(formatLocation(undefined)).toBe("");
  });

  it("marks the city and the country as searchable location parts", () => {
    expect(
      locationParts({ sublocation: "Tiergarten", city: "Berlin", country: "Germany" }),
    ).toEqual([
      { text: "Tiergarten", facet: null },
      { text: "Berlin", facet: "city" },
      { text: "Germany", facet: "country" },
    ]);
    expect(
      locationParts({ city: "Berlin", state: "Berlin", country: "Germany" }),
    ).toEqual([
      { text: "Berlin", facet: "city" },
      { text: "Germany", facet: "country" },
    ]);
    expect(locationParts(undefined)).toEqual([]);
  });

  it("builds the OpenStreetMap link", () => {
    expect(osmUrl({ lat: 52.520824, lon: 13.409406 })).toBe(
      "https://www.openstreetmap.org/?mlat=52.520824&mlon=13.409406#map=16/52.520824/13.409406",
    );
  });
});

describe("image", () => {
  const photo = {
    variants: {
      avif: [
        variant(400, 267),
        variant(800, 533),
        variant(1600, 1067),
        variant(2560, 1707),
        variant(4096, 2731),
      ],
      jpeg: variant(2048, 1366, "3f9a1c72", "jpg"),
    },
  };

  it("leaves the 4096 variant out of srcset", () => {
    const srcset = photoSrcset(photo, "/media");
    expect(srcset).toBe(
      [
        "/media/2026/p.w400.3f9a1c72.avif 400w",
        "/media/2026/p.w800.3f9a1c72.avif 800w",
        "/media/2026/p.w1600.3f9a1c72.avif 1600w",
        "/media/2026/p.w2560.3f9a1c72.avif 2560w",
      ].join(", "),
    );
    expect(srcset).not.toContain("4096");
  });

  it("uses a portrait photo's real pixel width", () => {
    const portrait = {
      variants: { ...photo.variants, avif: [variant(267, 400), variant(533, 800)] },
    };
    expect(photoSrcset(portrait, "/m")).toBe(
      "/m/2026/p.w400.3f9a1c72.avif 267w, /m/2026/p.w800.3f9a1c72.avif 533w",
    );
  });

  it("keeps the photo's own size when it is small", () => {
    const small = { variants: { ...photo.variants, avif: [variant(3000, 2000)] } };
    expect(photoVariants(small)).toHaveLength(1);
  });

  it("picks the JPEG url", () => {
    expect(photoJpeg(photo, "https://m.example").url).toBe(
      "https://m.example/2026/p.w2048.3f9a1c72.jpg",
    );
  });
});

describe("sizes", () => {
  it("describes both info states", () => {
    expect(photoSizes(1.5, false)).toBe(
      "(max-width: 768px) min(100vw, calc((100vh - 184px) * 1.5)), min(100vw - 144px, calc((100vh - 160px) * 1.5))",
    );
    expect(photoSizes(1.5, true)).toContain("min(100vw - 484px,");
  });
});

describe("neighbours", () => {
  const list = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  it("takes a window around the photo", () => {
    const result = neighboursAt(list, 5, 3);
    expect(result.previous).toBe(4);
    expect(result.next).toBe(6);
    expect(result.strip.map((entry) => entry.photo)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(result.strip.map((entry) => entry.offset)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
  });

  it("wraps around at both ends, in the links and in the strip", () => {
    const first = neighboursAt(list, 0, 3);
    expect(first.previous).toBe(9);
    expect(first.wrapsPrevious).toBe(true);
    expect(first.next).toBe(1);
    expect(first.wrapsNext).toBe(false);
    expect(first.strip.map((entry) => entry.photo)).toEqual([7, 8, 9, 0, 1, 2, 3]);
    expect(first.strip.map((entry) => entry.offset)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    const last = neighboursAt(list, 9, 3);
    expect(last.next).toBe(0);
    expect(last.wrapsNext).toBe(true);
    expect(last.wrapsPrevious).toBe(false);
    expect(last.strip.map((entry) => entry.photo)).toEqual([6, 7, 8, 9, 0, 1, 2]);
  });

  it("shows no neighbours for a single photo", () => {
    const only = neighboursAt([42], 0, 3);
    expect(only.previous).toBeUndefined();
    expect(only.next).toBeUndefined();
    expect(only.wrapsPrevious).toBe(false);
    expect(only.wrapsNext).toBe(false);
    expect(only.strip).toEqual([{ photo: 42, offset: 0 }]);
  });

  it("leads two photos to each other, both ways marked by the end they are at", () => {
    const first = neighboursAt(["a", "b"], 0, 3);
    expect([first.previous, first.next]).toEqual(["b", "b"]);
    expect([first.wrapsPrevious, first.wrapsNext]).toEqual([true, false]);
    const second = neighboursAt(["a", "b"], 1, 3);
    expect([second.previous, second.next]).toEqual(["a", "a"]);
    expect([second.wrapsPrevious, second.wrapsNext]).toEqual([false, true]);
    expect(second.strip.map((entry) => entry.photo)).toEqual(["b", "a"]);
  });

  it("shows each photo once when the sequence is shorter than the strip", () => {
    const short = ["a", "b", "c", "d", "e"];
    for (let index = 0; index < short.length; index++) {
      const { strip } = neighboursAt(short, index, 3);
      expect(strip.map((entry) => entry.photo).sort()).toEqual(short);
      expect(strip.find((entry) => entry.offset === 0)?.photo).toBe(short[index]);
    }
    expect(neighboursAt(short, 0, 3).strip.map((entry) => entry.photo)).toEqual([
      "d",
      "e",
      "a",
      "b",
      "c",
    ]);
    // Exactly as long as the strip: the whole sequence, each photo once.
    const exact = neighboursAt([0, 1, 2, 3, 4, 5, 6], 6, 3);
    expect(exact.strip.map((entry) => entry.photo)).toEqual([3, 4, 5, 6, 0, 1, 2]);
  });

  it("names the link that wraps", () => {
    expect(stepLabel("next", false)).toBe("Next photo");
    expect(stepLabel("next", true)).toBe("Next photo — back to the first");
    expect(stepLabel("previous", false)).toBe("Previous photo");
    expect(stepLabel("previous", true)).toBe("Previous photo — go to the last");
  });
});

describe("placeholder", () => {
  it("decodes a ThumbHash to a PNG data URL", () => {
    expect(placeholderDataUrl("3jgKBYIOmXt/m3RdVfRYdkgLqlgG")).toMatch(
      /^data:image\/png;base64,/,
    );
  });
});
