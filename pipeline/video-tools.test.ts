import { afterEach, describe, expect, it } from "vitest";
import { checkVideoTools, parseFfmpegVersion, progressFraction } from "./video-tools.ts";

describe("parseFfmpegVersion", () => {
  it("takes the token after `version`", () => {
    expect(parseFfmpegVersion("ffmpeg version 9.0.2 Copyright (c) 2000-2026 the FFmpeg developers\nbuilt with")).toBe("9.0.2");
    expect(parseFfmpegVersion("ffmpeg version n7.1-3-g1234 Copyright")).toBe("n7.1-3-g1234");
    expect(parseFfmpegVersion("something else\nmore")).toBe("something else");
  });
});

describe("progressFraction", () => {
  it("reads the time of a progress line as a fraction of the duration", () => {
    expect(progressFraction("out_time_us=2500000", 10)).toBe(0.25);
    expect(progressFraction("out_time_us=99000000", 10)).toBe(1);
    expect(progressFraction("frame=12", 10)).toBeUndefined();
    expect(progressFraction("out_time_us=N/A", 10)).toBeUndefined();
    expect(progressFraction("out_time_us=1", 0)).toBeUndefined();
  });
});

describe("checkVideoTools", () => {
  const path = process.env["PATH"];
  afterEach(() => {
    if (path === undefined) delete process.env["PATH"];
    else process.env["PATH"] = path;
  });

  it("says how to install ffmpeg when it is missing", async () => {
    process.env["PATH"] = "";
    await expect(checkVideoTools()).rejects.toThrow(/ffmpeg was not found.*brew install ffmpeg/);
  });
});
