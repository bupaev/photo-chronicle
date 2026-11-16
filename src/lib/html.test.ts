import { describe, expect, it } from "vitest";
import { escapeHtml, plainText } from "./html";

describe("escapeHtml", () => {
  it("escapes text", () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;",
    );
  });
});

describe("plainText", () => {
  it("strips tags and decodes the entities the renderer writes", () => {
    expect(plainText("<p>A <strong>b</strong> &amp; c</p>\n<p>d</p>")).toBe("A b & c d");
  });
});
