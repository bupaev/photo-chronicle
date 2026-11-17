import { describe, expect, it } from "vitest";
import { listStepsBack } from "./back";

const origin = "https://photo.example";

describe("listStepsBack", () => {
  it("goes through history when the visitor came from that list", () => {
    expect(listStepsBack(`${origin}/albums/`, `${origin}/albums/`, origin)).toBe(1);
    expect(listStepsBack(`${origin}/stories/`, `${origin}/stories/`, origin)).toBe(1);
  });

  it("accepts the link in its relative form", () => {
    expect(listStepsBack(`${origin}/albums/`, "/albums/", origin)).toBe(1);
  });

  it("follows the link from any other page, another site or no referrer", () => {
    expect(listStepsBack(`${origin}/stories/`, `${origin}/albums/`, origin)).toBe(0);
    expect(listStepsBack(`${origin}/album/a/`, `${origin}/albums/`, origin)).toBe(0);
    expect(listStepsBack(`${origin}/`, `${origin}/albums/`, origin)).toBe(0);
    expect(listStepsBack("https://other.example/albums/", `${origin}/albums/`, origin)).toBe(0);
    expect(listStepsBack("", `${origin}/albums/`, origin)).toBe(0);
  });
});
