import { describe, expect, it } from "vitest";
import { parseSoundChoice, startsMuted, unmutesOnGesture } from "./video-sound";

describe("parseSoundChoice", () => {
  it("accepts the two choices and nothing else", () => {
    expect(parseSoundChoice("unmuted")).toBe("unmuted");
    expect(parseSoundChoice("muted")).toBe("muted");
    expect(parseSoundChoice("loud")).toBeUndefined();
    expect(parseSoundChoice(null)).toBeUndefined();
  });
});

describe("startsMuted", () => {
  it("is always muted on autoplay", () => {
    expect(startsMuted(true, undefined)).toBe(true);
    expect(startsMuted(true, "unmuted")).toBe(true);
  });

  it("follows the visitor's choice when they press Play", () => {
    expect(startsMuted(false, undefined)).toBe(false);
    expect(startsMuted(false, "unmuted")).toBe(false);
    expect(startsMuted(false, "muted")).toBe(true);
  });
});

describe("unmutesOnGesture", () => {
  it("applies an unmute choice to a muted autoplay only", () => {
    expect(unmutesOnGesture(true, "unmuted")).toBe(true);
    expect(unmutesOnGesture(true, "muted")).toBe(false);
    expect(unmutesOnGesture(true, undefined)).toBe(false);
    expect(unmutesOnGesture(false, "unmuted")).toBe(false);
  });
});
