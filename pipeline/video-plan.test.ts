import { describe, expect, it } from "vitest";
import {
  buildEncodeArgs,
  buildFrameArgs,
  chooseFrameRate,
  encodingHash,
  encodingIdentity,
  filterChain,
  fitSize,
  keyFrameInterval,
  planEncode,
  posterTime,
  spriteTimes,
  videoHash8,
} from "./video-plan.ts";
import { isHdrTransfer, parseProbe, parseRational } from "./video-probe.ts";
import type { VideoProbe } from "./video-probe.ts";

describe("fitSize", () => {
  it("fits landscape and portrait 4K to 1080p", () => {
    expect(fitSize(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(fitSize(2160, 3840)).toEqual({ width: 1080, height: 1920 });
  });

  it("never upscales", () => {
    expect(fitSize(640, 360)).toEqual({ width: 640, height: 360 });
    expect(fitSize(360, 640)).toEqual({ width: 360, height: 640 });
    expect(fitSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
  });

  it("rounds down to even numbers, also without scaling", () => {
    expect(fitSize(1281, 721)).toEqual({ width: 1280, height: 720 });
    expect(fitSize(321, 241)).toEqual({ width: 320, height: 240 });
    expect(fitSize(3, 3)).toEqual({ width: 2, height: 2 });
  });

  it("fits a square and an odd aspect inside the box", () => {
    expect(fitSize(3000, 3000)).toEqual({ width: 1080, height: 1080 });
    expect(fitSize(4000, 1000)).toEqual({ width: 1920, height: 480 });
    expect(fitSize(1000, 4000)).toEqual({ width: 480, height: 1920 });
  });
});

describe("chooseFrameRate", () => {
  const rate = (num: number, den = 1) => ({ num, den });
  it("keeps the source rate up to 30, as a ratio", () => {
    expect(chooseFrameRate(rate(24000, 1001), false)).toEqual({ expression: "24000/1001", value: 24000 / 1001 });
    expect(chooseFrameRate(rate(25), false).expression).toBe("25");
    expect(chooseFrameRate(rate(30000, 1001), false).expression).toBe("30000/1001");
    expect(chooseFrameRate(rate(30), false).expression).toBe("30");
  });

  it("caps higher rates at 30", () => {
    expect(chooseFrameRate(rate(60), false).expression).toBe("30");
    expect(chooseFrameRate(rate(50), false).expression).toBe("30");
    expect(chooseFrameRate(rate(31), false).expression).toBe("30");
  });

  it("gives 30 for a variable, missing or nonsense rate", () => {
    expect(chooseFrameRate(rate(24), true).expression).toBe("30");
    expect(chooseFrameRate(null, false).expression).toBe("30");
    expect(chooseFrameRate(rate(90000), false).expression).toBe("30");
    expect(chooseFrameRate(rate(1, 100), false).expression).toBe("30");
  });

  it("puts a key frame every two seconds", () => {
    expect(keyFrameInterval(30)).toBe(60);
    expect(keyFrameInterval(24000 / 1001)).toBe(48);
    expect(keyFrameInterval(29.97)).toBe(60);
  });
});

const probeJson = (overrides: Record<string, unknown> = {}, audio = true, formatDuration = "7.0") => ({
  streams: [
    {
      index: 0,
      codec_type: "video",
      codec_name: "hevc",
      width: 3840,
      height: 2160,
      r_frame_rate: "30/1",
      avg_frame_rate: "30/1",
      ...overrides,
    },
    ...(audio ? [{ index: 1, codec_type: "audio", codec_name: "aac", disposition: { default: 1 } }] : []),
  ],
  format: { duration: formatDuration },
});

function probeOf(json: unknown): VideoProbe {
  const parsed = parseProbe(json);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.probe;
}

describe("parseProbe", () => {
  it("reads size, rate, duration and audio", () => {
    expect(probeOf(probeJson())).toMatchObject({
      width: 3840,
      height: 2160,
      rotation: 0,
      variableFrameRate: false,
      duration: 7,
      hasAudio: true,
      audioIndex: 0,
    });
  });

  it("swaps the size for a display matrix of 90 or 270 degrees", () => {
    for (const rotation of [-90, 90, 270, -270]) {
      const probe = probeOf(probeJson({ side_data_list: [{ side_data_type: "Display Matrix", rotation }] }));
      expect([probe.width, probe.height]).toEqual([2160, 3840]);
      expect([90, 270]).toContain(probe.rotation);
    }
    const flipped = probeOf(probeJson({ side_data_list: [{ side_data_type: "Display Matrix", rotation: 180 }] }));
    expect([flipped.width, flipped.height, flipped.rotation]).toEqual([3840, 2160, 180]);
    const legacy = probeOf(probeJson({ tags: { rotate: "90" } }));
    expect([legacy.width, legacy.height]).toEqual([2160, 3840]);
  });

  it("applies a non-square pixel aspect", () => {
    const probe = probeOf(probeJson({ width: 1440, height: 1080, sample_aspect_ratio: "4:3" }));
    expect([probe.width, probe.height]).toEqual([1920, 1080]);
    expect(probeOf(probeJson({ sample_aspect_ratio: "0:1" })).width).toBe(3840);
  });

  it("detects a variable frame rate and tolerates a CFR file's rounding", () => {
    expect(probeOf(probeJson({ r_frame_rate: "30/1", avg_frame_rate: "24400/1000" })).variableFrameRate).toBe(true);
    expect(probeOf(probeJson({ r_frame_rate: "24000/1001", avg_frame_rate: "23976024/1000000" })).variableFrameRate).toBe(false);
    expect(probeOf(probeJson({ r_frame_rate: "30/1", avg_frame_rate: "0/0" })).variableFrameRate).toBe(false);
  });

  it("takes the default audio track, else the first, and none", () => {
    const json = probeJson();
    json.streams.push({ index: 2, codec_type: "audio", codec_name: "aac", disposition: { default: 0 } } as never);
    expect(probeOf(json).audioIndex).toBe(0);
    json.streams[1] = { index: 1, codec_type: "audio", codec_name: "aac", disposition: { default: 0 } } as never;
    json.streams[2] = { index: 2, codec_type: "audio", codec_name: "aac", disposition: { default: 1 } } as never;
    expect(probeOf(json).audioIndex).toBe(1);
    expect(probeOf(probeJson({}, false))).toMatchObject({ hasAudio: false, audioIndex: undefined });
  });

  it("ignores cover art and data streams, and refuses a file without a video stream", () => {
    const cover = probeJson();
    cover.streams.unshift({ index: 3, codec_type: "video", codec_name: "mjpeg", width: 500, height: 500, disposition: { attached_pic: 1 } } as never);
    expect(probeOf(cover).codec).toBe("hevc");
    const onlyCover = { streams: [cover.streams[0]], format: {} };
    expect(parseProbe(onlyCover).ok).toBe(false);
    expect(parseProbe({ streams: [{ codec_type: "audio" }], format: {} }).ok).toBe(false);
    expect(parseProbe("nonsense").ok).toBe(false);
  });

  it("reports the colour transfer", () => {
    expect(probeOf(probeJson({ color_transfer: "smpte2084" })).colorTransfer).toBe("smpte2084");
  });

  it("falls back to the stream's duration", () => {
    const json = { streams: [{ codec_type: "video", width: 4, height: 4, duration: "1.5" }], format: {} };
    expect(probeOf(json).duration).toBe(1.5);
  });
});

describe("HDR", () => {
  it("is PQ and HLG, not SDR or unknown", () => {
    expect(isHdrTransfer("smpte2084")).toBe(true);
    expect(isHdrTransfer("arib-std-b67")).toBe(true);
    expect(isHdrTransfer("bt709")).toBe(false);
    expect(isHdrTransfer(undefined)).toBe(false);
  });

  it("adds the tone mapping chain before the frame rate filter", () => {
    const sdr = planEncode(probeOf(probeJson()));
    const hdr = planEncode(probeOf(probeJson({ color_transfer: "arib-std-b67" })));
    expect(sdr.hdr).toBe(false);
    expect(hdr.hdr).toBe(true);
    const chain = filterChain({ hdr: true, fps: "30", width: 1920, height: 1080 });
    expect(chain.startsWith("zscale=t=linear")).toBe(true);
    expect(chain).toContain("tonemap=tonemap=hable");
    expect(chain.indexOf("tonemap")).toBeLessThan(chain.indexOf("fps="));
    expect(filterChain({ hdr: false, fps: "30", width: 1920, height: 1080 })).not.toContain("zscale");
  });
});

describe("buildEncodeArgs", () => {
  const plan = planEncode(probeOf(probeJson({ r_frame_rate: "24000/1001", avg_frame_rate: "24000/1001" })));
  const args = buildEncodeArgs("in.mov", "out.mp4", plan);
  const after = (flag: string) => args[args.indexOf(flag) + 1];

  it("is the recipe of the plan", () => {
    expect(after("-i")).toBe("in.mov");
    expect(args.at(-1)).toBe("out.mp4");
    expect(args.slice(args.indexOf("-map"), args.indexOf("-map") + 4)).toEqual(["-map", "0:V:0", "-map", "0:a:0?"]);
    expect(after("-vf")).toBe(
      "fps=24000/1001,scale=w=1920:h=1080:flags=lanczos:in_range=auto:out_range=tv,format=yuv420p,setsar=1",
    );
    expect(after("-preset")).toBe("slow");
    expect(after("-crf")).toBe("23");
    expect(after("-g")).toBe("48");
    expect(after("-maxrate")).toBe("8M");
    expect(after("-fflags")).toBe("+bitexact");
    expect(after("-movflags")).toBe("+faststart");
    expect(after("-map_metadata")).toBe("-1");
    expect(after("-map_metadata:s")).toBe("-1");
    expect(after("-map_chapters")).toBe("-1");
    expect(args).toEqual(expect.arrayContaining(["-dn", "-sn", "-nostdin"]));
    expect(args.slice(args.indexOf("-c:a"), args.indexOf("-c:a") + 8)).toEqual(["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"]);
  });

  it("maps the chosen audio track, and has no audio options without one", () => {
    const second = buildEncodeArgs("in", "out", { ...plan, audioIndex: 1 });
    expect(second).toContain("0:a:1?");
    const silent = buildEncodeArgs("in", "out", { ...plan, audioIndex: undefined });
    expect(silent).toContain("-an");
    expect(silent).not.toContain("-c:a");
    expect(silent.some((arg) => arg.startsWith("0:a"))).toBe(false);
  });

  it("is an array with no shell quoting (paths with spaces and quotes stay one argument)", () => {
    const odd = buildEncodeArgs("a b's.mov", "o ut.mp4", plan);
    expect(odd).toContain("a b's.mov");
    expect(odd.at(-1)).toBe("o ut.mp4");
  });
});

describe("frames, poster and sprite", () => {
  it("takes the poster at 2 s, or at the middle of a clip under 4 s", () => {
    expect(posterTime(10)).toBe(2);
    expect(posterTime(4)).toBe(2);
    expect(posterTime(3)).toBe(1.5);
    expect(posterTime(0.5)).toBe(0.25);
  });

  it("puts the nine sprite frames in the middle of nine equal bins", () => {
    const times = spriteTimes(9);
    expect(times).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5]);
    const short = spriteTimes(0.5);
    expect(short).toHaveLength(9);
    expect(short.every((time) => time >= 0 && time <= 0.5)).toBe(true);
    expect([...short].sort((a, b) => a - b)).toEqual(short);
  });

  it("asks ffmpeg for one PNG frame on stdout", () => {
    const args = buildFrameArgs("r.mp4", 2, { width: 480, height: 270 });
    expect(args).toEqual(expect.arrayContaining(["-ss", "2.000", "-frames:v", "1", "pipe:1"]));
    expect(args[args.indexOf("-vf") + 1]).toBe("scale=w=480:h=270:flags=lanczos");
    expect(buildFrameArgs("r.mp4", 0).includes("-vf")).toBe(false);
  });
});

describe("encoding identity", () => {
  it("names the recipe, the filter template and the ffmpeg version", () => {
    const identity = encodingIdentity("9.0.2");
    expect(JSON.parse(identity)).toMatchObject({ recipe: 1, preset: "slow", crf: 23, ffmpeg: "9.0.2" });
    expect(identity).toContain("fps=<F>");
    expect(encodingIdentity("9.0.3")).not.toBe(identity);
    expect(encodingHash(identity)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("makes hash8 from the source hash and the identity", () => {
    const a = videoHash8("a".repeat(64), encodingIdentity("9.0.2"));
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    expect(videoHash8("b".repeat(64), encodingIdentity("9.0.2"))).not.toBe(a);
    expect(videoHash8("a".repeat(64), encodingIdentity("9.0.3"))).not.toBe(a);
    expect(videoHash8("a".repeat(64), encodingIdentity("9.0.2"))).toBe(a);
  });

  it("parses frame rate ratios", () => {
    expect(parseRational("30000/1001")).toEqual({ num: 30000, den: 1001 });
    expect(parseRational("0/0")).toBeNull();
    expect(parseRational("N/A")).toBeNull();
    expect(parseRational(undefined)).toBeNull();
  });
});
