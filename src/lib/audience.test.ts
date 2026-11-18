import { describe, expect, it } from "vitest";
import { publicView, unlistedSections } from "./audience";
import type { Album, ChronicleIndex, Photo, Story } from "./schema";

const SLUG = "Sx3_q-Zk0AbCdEfGhIjKlM";

type Visibility = "public" | "unlisted" | "private";

function photo(id: string, visibility: Visibility, extra: Partial<Photo> = {}): Photo {
  const prefix = visibility === "private" ? "private/" : visibility === "unlisted" ? `u/${SLUG}/` : "";
  const variant = { width: 1, height: 1, bytes: 1 };
  return {
    id,
    file: `${id}.jpg`,
    albumId: null,
    width: 1,
    height: 1,
    aspectRatio: 1,
    takenAt: "2026-01-01T10:00:00",
    utcOffset: null,
    tags: ["street"],
    people: visibility === "private" ? ["boris"] : ["ada"],
    faces: [{ personId: "ada", x: 0.1, y: 0.1, w: 0.1, h: 0.1 }],
    visibility,
    visibilityReasons: visibility === "private" ? ["person:boris"] : [],
    thumbhash: "AAAA",
    sourceHash: "0".repeat(64),
    variants: {
      avif: [{ ...variant, path: `${prefix}2026/${id}.w1.abcd1234.avif` }],
      jpeg: { ...variant, path: `${prefix}2026/${id}.w1.abcd1234.jpg` },
    },
    ...extra,
  };
}

const header = (id: string, photoIds: string[], coverId: string, visibility: Visibility = "public") => ({
  id,
  dirName: id,
  title: id,
  date: "2026-01-01",
  photoIds,
  coverId,
  visibility,
});

const album = (id: string, photoIds: string[], coverId: string, visibility: Visibility = "public"): Album => ({
  ...header(id, photoIds, coverId, visibility),
  type: "event",
  ...(visibility === "unlisted" ? { unlistedSlug: SLUG } : {}),
});

const cell = (photoId: string) => ({ kind: "photo", photoId, widthPercent: 50 }) as const;
const text = (html: string) => ({ kind: "text", html, widthPercent: 50 }) as const;

const story = (id: string, visibility: Visibility = "public"): Story => ({
  ...header(id, ["p1", "p2", "p3"], "p2", visibility),
  ...(visibility === "unlisted" ? { unlistedSlug: SLUG } : {}),
  blocks: [
    { kind: "prose", html: "<p>Intro</p>" },
    { kind: "layout", rows: [{ cells: [cell("p1"), text("<p>t1</p>")] }] },
    { kind: "layout", rows: [{ cells: [cell("p2"), cell("p3")] }, { cells: [cell("p2"), text("<p>t2</p>")] }] },
  ],
});

const index: ChronicleIndex = {
  version: 2,
  accessPolicy: 2,
  photos: [
    photo("p1", "public", { albumId: "pub-album" }),
    photo("p2", "private", { albumId: "pub-album" }),
    photo("p3", "public", { albumId: "pub-album" }),
    photo("u1", "unlisted", { albumId: "unl-album" }),
    photo("u2", "private", { albumId: "unl-album" }),
    photo("x1", "private", { albumId: "priv-album" }),
    photo("loose", "public"),
    photo("loose-private", "private"),
    photo("s1", "unlisted", { storyId: "unl-story" }),
  ],
  albums: [
    album("pub-album", ["p1", "p2", "p3"], "p2"),
    album("unl-album", ["u1", "u2"], "u2", "unlisted"),
    album("priv-album", ["x1"], "x1", "private"),
    album("empty-album", ["loose-private"], "loose-private"),
  ],
  stories: [story("pub-story"), { ...header("unl-story", ["s1"], "s1", "unlisted"), unlistedSlug: "T".repeat(22), blocks: [] }],
  people: [
    { id: "ada", name: "Ada Testova", public: true },
    { id: "boris", name: "Boris Primerov", public: false },
  ],
};

describe("publicView", () => {
  const view = publicView(index);

  it("keeps public photos only", () => {
    expect(view.photos.map((p) => p.id)).toEqual(["p1", "p3", "loose"]);
  });

  it("strips people, faces and reasons from what it returns", () => {
    for (const p of view.photos) {
      expect(p.people).toEqual([]);
      expect(p.faces).toBeUndefined();
      expect(p.visibilityReasons).toEqual([]);
    }
    expect(JSON.stringify(view)).not.toMatch(/boris|ada|person:|faces|private\/|u\//);
  });

  it("keeps public albums with their public photos and moves the cover that is gone", () => {
    expect(view.albums.map((a) => a.id)).toEqual(["pub-album"]);
    expect(view.albums[0]).toMatchObject({ photoIds: ["p1", "p3"], coverId: "p1" });
  });

  it("omits an album with no public photo, and says so", () => {
    expect(view.omitted).toContain("empty-album: no public photos, left out");
    expect(view.albums.map((a) => a.id)).not.toContain("empty-album");
  });

  it("drops the cells of non-public photos from a public story", () => {
    const [only] = view.stories;
    expect(only?.id).toBe("pub-story");
    expect(only?.photoIds).toEqual(["p1", "p3"]);
    expect(only?.coverId).toBe("p1");
    const cells = (only?.blocks ?? []).flatMap((block) =>
      block.kind === "layout" ? block.rows.map((row) => row.cells.map((c) => (c.kind === "photo" ? c.photoId : "text"))) : [],
    );
    // The second layout's second row had p2 beside text: it is gone with its photo.
    expect(cells).toEqual([["p1", "text"], ["p3"]]);
  });

  it("never shows unlisted or private albums and stories, or their slugs", () => {
    expect(view.stories.map((s) => s.id)).toEqual(["pub-story"]);
    expect(JSON.stringify(view)).not.toContain(SLUG);
    expect(JSON.stringify(view)).not.toContain("T".repeat(22));
  });

  it("shows everything only when asked for the full audience", () => {
    const full = publicView(index, "full");
    expect(full.photos).toHaveLength(index.photos.length);
    expect(full.albums).toHaveLength(index.albums.length);
  });
});

describe("unlistedSections", () => {
  const sections = unlistedSections(index);

  it("makes one section per unlisted album or story that has something to show", () => {
    expect(sections.map((s) => [s.kind, s.slug, s.collection.id])).toEqual([
      ["album", SLUG, "unl-album"],
      ["story", "T".repeat(22), "unl-story"],
    ]);
  });

  it("shows the unlisted photos of the section and never a private one", () => {
    expect(sections[0]?.photos.map((p) => p.id)).toEqual(["u1"]);
    expect(sections[0]?.collection).toMatchObject({ photoIds: ["u1"], coverId: "u1" });
    expect(sections[1]?.photos.map((p) => p.id)).toEqual(["s1"]);
  });

  it("strips people, faces and reasons here too", () => {
    expect(JSON.stringify(sections)).not.toMatch(/boris|"ada"|person:|faces/);
  });
});
