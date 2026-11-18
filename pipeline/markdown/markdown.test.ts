import { describe, expect, it } from "vitest";
import { parseDocument, parseCoordinates, splitFrontMatter } from "./front-matter.ts";
import { renderDescription, renderStoryMarkdown } from "./render.ts";
import { parseLayoutLine, parseStoryBody, resolveWidths } from "./story-layout.ts";

const known = new Set(["p1", "p2", "p3", "p4", "p5"]);
const lookup = (name: string) => {
  const id = name.replace(/\.jpg$/i, "").toLowerCase();
  return known.has(id) ? id : undefined;
};
const parse = (body: string) => parseStoryBody(body, lookup, "story.md");

describe("front matter", () => {
  it("splits the YAML block from the body, tolerating BOM and CRLF", () => {
    expect(splitFrontMatter("﻿---\r\ntitle: A\r\n---\r\nBody")).toEqual({
      yaml: "title: A",
      body: "Body",
    });
    expect(splitFrontMatter("Body only")).toBeNull();
  });

  it("parses the example from the requirements", () => {
    const result = parseDocument(
      "---\ntitle: Harbour City in the Steppe\nsubtitle: Second day\ndate: 2023-04-09\nplace: Aktau\nmain-photos: 20230418-DSC00240\ntype: story\ncoordinates: 43.650011,51.150011\n---\nBody",
      "a.md",
    );
    expect(result).toMatchObject({
      ok: true,
      meta: { title: "Harbour City in the Steppe", type: "story", date: "2023-04-09" },
      body: "Body",
    });
  });

  it("defaults the type to event and rejects impossible dates", () => {
    expect(parseDocument("---\ntitle: A\n---\n", "a.md")).toMatchObject({
      ok: true,
      meta: { type: "event" },
    });
    expect(parseDocument("---\ntitle: A\ndate: 2026-02-30\n---\n", "a.md").ok).toBe(
      false,
    );
    expect(parseDocument("---\ntitle: [\n---\n", "a.md").ok).toBe(false);
  });

  it("reads coordinates and rejects out-of-range values", () => {
    expect(parseCoordinates("43.66, 51.14")).toEqual({ lat: 43.66, lon: 51.14 });
    expect(parseCoordinates("95,10")).toBeUndefined();
    expect(parseCoordinates("north")).toBeUndefined();
  });
});

describe("markdown rendering", () => {
  it("renders inline formatting in descriptions", () => {
    expect(renderDescription("A **b** *c* ~~d~~ [e](https://x.test)\n\nSecond")).toBe(
      '<p>A <strong>b</strong> <em>c</em> <s>d</s> <a href="https://x.test">e</a></p>\n<p>Second</p>',
    );
  });

  it("never passes raw HTML or script links through", () => {
    const html = renderStoryMarkdown(
      "<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))\n\n![y](http://x.test/a.png)",
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('href="javascript');
    expect(html).toContain("&lt;script&gt;");
    expect(renderDescription("<b>x</b>")).toBe("<p>&lt;b&gt;x&lt;/b&gt;</p>");
  });

  it("shifts story headings below the page title", () => {
    expect(renderStoryMarkdown("# One\n\n###### Six")).toBe("<h2>One</h2>\n<h6>Six</h6>");
  });
});

describe("parseLayoutLine", () => {
  it("reads photos, widths and the text slot", () => {
    expect(parseLayoutLine("![[a.jpg | 30%]] [[]]")).toEqual([
      { kind: "photo", name: "a.jpg", width: 30 },
      { kind: "text" },
    ]);
    expect(parseLayoutLine("[[]] ![[a.jpg]]")).toEqual([
      { kind: "text" },
      { kind: "photo", name: "a.jpg" },
    ]);
    expect(parseLayoutLine("![[dir/a.jpg|40%]]")).toEqual([
      { kind: "photo", name: "a.jpg", width: 40 },
    ]);
  });

  it("rejects lines with other content", () => {
    expect(parseLayoutLine("Some text ![[a.jpg]]")).toBeNull();
    expect(parseLayoutLine("[[a link]]")).toBeNull();
    expect(parseLayoutLine("")).toBeNull();
  });

  it("flags unusable widths", () => {
    expect(parseLayoutLine("![[a.jpg | 150%]]")).toEqual([
      { kind: "photo", name: "a.jpg", badWidth: "150%" },
    ]);
    expect(parseLayoutLine("![[a.jpg | 300]]")).toEqual([
      { kind: "photo", name: "a.jpg", badWidth: "300" },
    ]);
    expect(parseLayoutLine("![[a.jpg | a caption]]")).toEqual([
      { kind: "photo", name: "a.jpg" },
    ]);
  });
});

describe("resolveWidths", () => {
  it("shares the free space equally", () => {
    expect(resolveWidths([undefined, undefined])).toEqual([50, 50]);
    expect(resolveWidths([30, undefined])).toEqual([30, 70]);
    expect(resolveWidths([40, 40, undefined])).toEqual([40, 40, 20]);
    expect(resolveWidths([undefined, undefined, undefined])).toEqual([
      33.33, 33.33, 33.33,
    ]);
  });

  it("keeps explicit widths below 100 and scales overfull rows", () => {
    expect(resolveWidths([30])).toEqual([30]);
    expect(resolveWidths([60, 60])).toEqual([50, 50]);
    expect(resolveWidths([100, undefined])).toEqual([66.67, 33.33]);
  });
});

describe("parseStoryBody", () => {
  it("puts the text beside the photo", () => {
    const { blocks, warnings } = parse("![[p1.jpg | 30%]] [[]]\n> Hello **there**\n");
    expect(warnings).toEqual([]);
    expect(blocks).toEqual([
      {
        kind: "layout",
        rows: [
          {
            cells: [
              { kind: "photo", photoId: "p1", widthPercent: 30 },
              {
                kind: "text",
                html: "<p>Hello <strong>there</strong></p>",
                widthPercent: 70,
              },
            ],
          },
        ],
      },
    ]);
  });

  it("handles several rows sharing one text", () => {
    const { blocks } = parse("![[p1.jpg]] ![[p2.jpg]]\n![[p3.jpg]] [[]]\n> Shared");
    expect(blocks).toHaveLength(1);
    const block = blocks[0];
    expect(
      block?.kind === "layout" && block.rows.map((row) => row.cells.map((c) => c.kind)),
    ).toEqual([
      ["photo", "photo"],
      ["photo", "text"],
    ]);
  });

  it("puts a slot on its own line below the photos", () => {
    const { blocks } = parse("![[p1.jpg]] ![[p2.jpg]]\n[[]]\n> Below");
    const block = blocks[0];
    expect(block?.kind === "layout" && block.rows[1]?.cells).toMatchObject([
      { kind: "text", widthPercent: 100 },
    ]);
  });

  it("accepts the slot first and blank lines before the quote", () => {
    const { blocks, warnings } = parse("[[]] ![[p1.jpg]]\n\n> Text after a gap");
    expect(warnings).toEqual([]);
    expect(blocks).toHaveLength(1);
    const block = blocks[0];
    expect(block?.kind === "layout" && block.rows[0]?.cells.map((c) => c.kind)).toEqual([
      "text",
      "photo",
    ]);
  });

  it("splits prose and layouts and keeps document order", () => {
    const { blocks } = parse(
      "## Heading\n\nA paragraph.\n\n![[p1.jpg]]\n\n- one\n- two\n\n![[p2.jpg]]",
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      "prose",
      "layout",
      "prose",
      "layout",
    ]);
    expect(blocks[0]).toMatchObject({
      html: expect.stringContaining("<h3>Heading</h3>"),
    });
  });

  it("drops unknown photos with a warning and empty rows with them", () => {
    const { blocks, warnings } = parse("![[nope.jpg]]\n![[p1.jpg]] ![[gone.jpg]]");
    expect(warnings).toHaveLength(2);
    expect(blocks).toEqual([
      {
        kind: "layout",
        rows: [{ cells: [{ kind: "photo", photoId: "p1", widthPercent: 100 }] }],
      },
    ]);
  });

  it("warns about a slot without text and a second slot", () => {
    const missing = parse("![[p1.jpg]] [[]]\n\nNot a quote");
    expect(missing.warnings.join()).toContain("no blockquote");
    expect(missing.blocks.map((block) => block.kind)).toEqual(["layout", "prose"]);
    const twice = parse("![[p1.jpg]] [[]] [[]]\n> Text");
    expect(twice.warnings.join()).toContain("more than one");
  });

  it("places a quote after a slotless layout below the photos", () => {
    const { blocks } = parse("![[p1.jpg]]\n> Caption");
    const block = blocks[0];
    expect(block?.kind === "layout" && block.rows).toHaveLength(2);
  });

  it("does not attach a quote after a blank line to a slotless layout", () => {
    const { blocks } = parse("![[p1.jpg]]\n\n> Separate quote");
    expect(blocks.map((block) => block.kind)).toEqual(["layout", "prose"]);
  });
});

describe("front matter visibility", () => {
  const doc = (extra: string) => parseDocument(`---\ntitle: A\n${extra}---\n`, "a.md");

  it("defaults to public and reads the three values", () => {
    expect(doc("")).toMatchObject({ ok: true, meta: { visibility: "public" } });
    for (const value of ["public", "unlisted", "private"]) {
      expect(doc(`visibility: ${value}\n`)).toMatchObject({ ok: true, meta: { visibility: value } });
    }
  });

  it("fails on a value it does not know instead of publishing", () => {
    expect(doc("visibility: secret\n")).toMatchObject({ ok: false });
    expect(doc("visibility: Private\n")).toMatchObject({ ok: false });
  });

  it("fails on a misspelt key instead of ignoring it", () => {
    expect(doc("visbility: private\n")).toMatchObject({ ok: false, error: expect.stringContaining("visibility") });
    expect(doc("private: true\n")).toMatchObject({ ok: false });
    expect(doc("colour: red\n")).toMatchObject({ ok: true });
  });
});
