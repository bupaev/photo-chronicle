import { expect, test } from "../fixtures/test.ts";
import { closedClip, sharedClip } from "../fixtures/content.ts";
import { GATE_SHARES } from "../gate-env.ts";
import { clipFile } from "../video-files.ts";
import { clientIp, header, raw, signIn } from "./helpers.ts";

/**
 * A private video behind the gate (docs/video-plan.md, "Serving"): the owner gets exact byte ranges,
 * an anonymous visitor gets a 404 (never a 403: nothing says the file exists), and a share guest gets
 * the video of the shared item and nothing else. Plain HTTP requests, exact bytes from the pipeline output.
 */
const shared = clipFile(sharedClip);
const closed = clipFile(closedClip);
const clipShare = GATE_SHARES.find((share) => share.name === "clip");
const albumShare = GATE_SHARES.find((share) => share.name === "album");
if (clipShare === undefined || albumShare === undefined) throw new Error("the e2e shares are missing");

test.describe("a private video, behind the gate", () => {
  test("signed in: HEAD, a first-bytes range, a suffix range and an unsatisfiable range", async ({}, info) => {
    const cookie = await signIn("viewer", clientIp(info.title));
    const size = shared.bytes.length;

    const head = await raw(shared.url, { method: "HEAD", cookie, ip: clientIp(info.title) });
    expect(head.status).toBe(200);
    expect(header(head, "content-length")).toBe(String(size));
    expect(header(head, "content-type")).toBe("video/mp4");
    expect(header(head, "accept-ranges")).toBe("bytes");

    const first = await raw(shared.url, { cookie, ip: clientIp(info.title), headers: { Range: "bytes=0-1" } });
    expect(first.status).toBe(206);
    expect(header(first, "content-range")).toBe(`bytes 0-1/${size}`);
    expect(first.bytes.equals(shared.bytes.subarray(0, 2))).toBe(true);

    const suffix = await raw(shared.url, { cookie, ip: clientIp(info.title), headers: { Range: "bytes=-100" } });
    expect(suffix.status).toBe(206);
    expect(header(suffix, "content-range")).toBe(`bytes ${size - 100}-${size - 1}/${size}`);
    expect(header(suffix, "content-length")).toBe("100");

    const beyond = await raw(shared.url, { cookie, ip: clientIp(info.title), headers: { Range: `bytes=${size}-` } });
    expect(beyond.status).toBe(416);
    expect(header(beyond, "content-range")).toBe(`bytes */${size}`);
  });

  test("signed in: the bytes of a range are exactly the file's", async ({}, info) => {
    const ip = clientIp(info.title);
    const cookie = await signIn("viewer", ip);
    const response = await raw(closed.url, { cookie, ip, headers: { Range: "bytes=100-299" } });
    expect(response.status).toBe(206);
    expect(response.bytes.equals(closed.bytes.subarray(100, 300))).toBe(true);
    const whole = await raw(closed.url, { cookie, ip });
    expect(whole.status).toBe(200);
    expect(whole.bytes.equals(closed.bytes)).toBe(true);
  });

  test("anonymous: a 404 for the file, a range request and HEAD alike", async ({}, info) => {
    const ip = clientIp(info.title);
    for (const url of [shared.url, closed.url]) {
      expect((await raw(url, { ip })).status).toBe(404);
      expect((await raw(url, { ip, headers: { Range: "bytes=0-1" } })).status).toBe(404);
      expect((await raw(url, { ip, method: "HEAD" })).status).toBe(404);
    }
  });

  test("a share guest: the shared clip answers with a 206, another private clip with a 404", async ({}, info) => {
    const ip = clientIp(info.title);
    const inside = await raw(shared.url, { shareCookie: clipShare.id, ip, headers: { Range: "bytes=0-1" } });
    expect(inside.status).toBe(206);
    expect(inside.bytes.equals(shared.bytes.subarray(0, 2))).toBe(true);
    const tail = await raw(shared.url, { shareCookie: clipShare.id, ip, headers: { Range: "bytes=-100" } });
    expect(tail.status).toBe(206);
    expect(tail.bytes.equals(shared.bytes.subarray(shared.bytes.length - 100))).toBe(true);

    for (const range of [undefined, "bytes=0-1"]) {
      const outside = await raw(closed.url, { shareCookie: clipShare.id, ip, ...(range ? { headers: { Range: range } } : {}) });
      expect(outside.status, `range ${range ?? "none"}`).toBe(404);
    }
    // The guest of another share does not get this clip either.
    expect((await raw(shared.url, { shareCookie: albumShare.id, ip, headers: { Range: "bytes=0-1" } })).status).toBe(404);
  });
});
