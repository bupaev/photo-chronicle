import { expect, test } from "./fixtures/test.ts";
import { publicClip } from "./fixtures/content.ts";
import { clipFile } from "./video-files.ts";

/**
 * A public video on the static preview server: the browser asks for byte ranges to play and seek, and
 * the answers must be exact (docs/video-plan.md, "Serving"). Plain HTTP requests, no page.
 *
 * `astro preview` (sirv) is only the stand-in for the host's web server: it answers a suffix range
 * (`bytes=-N`) with the wrong span and sends no `Accept-Ranges` on HEAD, so those two are not asserted
 * here; the suffix range is tested against the gate (`e2e/gate/video-range.spec.ts`), which is our code.
 */
const clip = clipFile(publicClip);
const size = clip.bytes.length;

test.describe("a public video, static server", () => {
  test("answers HEAD with the size and the type", async ({ request }) => {
    const response = await request.head(clip.url);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-length"]).toBe(String(size));
    expect(response.headers()["content-type"]).toBe("video/mp4");
  });

  test("answers the first two bytes with a 206 and exactly those bytes", async ({ request }) => {
    const response = await request.get(clip.url, { headers: { Range: "bytes=0-1" } });
    expect(response.status()).toBe(206);
    expect(response.headers()["content-range"]).toBe(`bytes 0-1/${size}`);
    expect(response.headers()["content-length"]).toBe("2");
    expect((await response.body()).equals(clip.bytes.subarray(0, 2))).toBe(true);
  });

  test("answers a middle range and an open-ended one", async ({ request }) => {
    const middle = await request.get(clip.url, { headers: { Range: "bytes=100-299" } });
    expect(middle.status()).toBe(206);
    expect(middle.headers()["content-range"]).toBe(`bytes 100-299/${size}`);
    expect((await middle.body()).equals(clip.bytes.subarray(100, 300))).toBe(true);
    const open = await request.get(clip.url, { headers: { Range: `bytes=${size - 10}-` } });
    expect(open.status()).toBe(206);
    expect((await open.body()).equals(clip.bytes.subarray(size - 10))).toBe(true);
  });

  test("refuses a range that starts beyond the end with a 416", async ({ request }) => {
    const response = await request.get(clip.url, { headers: { Range: `bytes=${size}-` } });
    expect(response.status()).toBe(416);
    expect(response.headers()["content-range"]).toBe(`bytes */${size}`);
  });

  test("serves the whole file without a Range header", async ({ request }) => {
    const response = await request.get(clip.url);
    expect(response.status()).toBe(200);
    expect((await response.body()).equals(clip.bytes)).toBe(true);
  });
});
