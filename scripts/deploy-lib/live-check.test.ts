import { describe, expect, it } from "vitest";
import { evaluate, liveProbes, privateTargets, renderRows, runLiveCheck } from "./live-check.ts";
import type { LiveFacts, Reply } from "./live-check.ts";

const site = "https://demo.example.com";
const facts: LiveFacts = { siteUrl: site, noindex: true, privatePhotoId: "p1", privateMediaPath: "private/2026/p1.w800.aaaaaaaa.jpg" };
const home = `<head><meta name="robots" content="noindex, nofollow"><link rel="canonical" href="${site}/"></head>`;
const ok = (body = ""): Reply => ({ status: 200, headers: { "x-frame-options": "DENY", "strict-transport-security": "max-age=1" }, body });
const missing: Reply = { status: 404, headers: {}, body: "" };

/** What a healthy site answers, by path. */
function healthy(path: string): Reply {
  if (path === "/") return ok(home);
  if (path === "/robots.txt") return ok("User-agent: *\nDisallow: /\n");
  if (path === "/login/") return ok();
  return missing;
}

describe("liveProbes", () => {
  it("is a small fixed list that asks for nothing attack-shaped", () => {
    const probes = liveProbes(facts);
    expect(probes.map((probe) => probe.path)).toEqual(["/", "/robots.txt", "/login/", "/photo/p1/", "/media/private/2026/p1.w800.aaaaaaaa.jpg", "/gate.php"]);
    expect(probes.length).toBeLessThanOrEqual(10);
    expect(probes.map((probe) => probe.path).join(" ")).not.toMatch(/htaccess|chronicle-private|login$/);
  });

  it("leaves the private requests out when the index has no private photo", () => {
    expect(liveProbes({ ...facts, privatePhotoId: null, privateMediaPath: null }).map((probe) => probe.path)).toEqual(["/", "/robots.txt", "/login/", "/gate.php"]);
  });
});

describe("privateTargets", () => {
  const photo = (id: string, visibility: string, path: string) => ({ id, visibility, variants: { jpeg: { path } } });
  it("takes the first private photo", () => {
    const photos = [photo("a", "public", "2026/a.jpg"), photo("b", "private", "private/2026/b.jpg"), photo("c", "private", "private/2026/c.jpg")];
    expect(privateTargets(photos)).toEqual({ privatePhotoId: "b", privateMediaPath: "private/2026/b.jpg" });
  });
  it("has none when nothing is private", () => {
    expect(privateTargets([photo("a", "public", "2026/a.jpg")])).toEqual({ privatePhotoId: null, privateMediaPath: null });
  });
});

describe("evaluate", () => {
  const probe = (path: string) => {
    const found = liveProbes(facts).find((candidate) => candidate.path === path);
    if (found === undefined) throw new Error(path);
    return found;
  };

  it("accepts the answers of a healthy site", () => {
    for (const { path } of liveProbes(facts)) expect(evaluate(probe(path), healthy(path), facts)).toEqual([]);
  });

  it("finds what is wrong with the home page", () => {
    const bare: Reply = { status: 200, headers: {}, body: "<head></head>" };
    expect(evaluate(probe("/"), bare, facts)).toEqual(["no noindex meta (CHRONICLE_NOINDEX=1)", "canonical is not the site URL", "no X-Frame-Options", "no HSTS"]);
    expect(evaluate(probe("/"), ok(home), { ...facts, noindex: false })).toEqual(["noindex meta, but CHRONICLE_NOINDEX is not set"]);
    expect(evaluate(probe("/"), ok(home.replace(site, "https://other.example.com")), facts)).toEqual(["canonical is not the site URL"]);
    expect(evaluate(probe("/"), { ...ok(home), status: 503 }, facts)).toEqual(["expected 200"]);
  });

  it("compares robots.txt with the environment", () => {
    expect(evaluate(probe("/robots.txt"), ok(`User-agent: *\n\nSitemap: ${site}/sitemap-index.xml\n`), facts)).toEqual(["does not match the environment"]);
  });

  it("wants 404 for the private paths and the gate, and 200 for the login page", () => {
    for (const path of ["/photo/p1/", "/media/private/2026/p1.w800.aaaaaaaa.jpg", "/gate.php"]) {
      expect(evaluate(probe(path), { status: 200, headers: {}, body: "" }, facts)).toEqual(["expected 404"]);
      expect(evaluate(probe(path), { status: 403, headers: {}, body: "" }, facts)).toEqual(["expected 404"]);
    }
    expect(evaluate(probe("/login/"), missing, facts)).toEqual(["expected 200"]);
  });
});

describe("runLiveCheck", () => {
  it("makes the requests one at a time with a pause between them, and reports a table without the private path or id", async () => {
    const events: string[] = [];
    const rows = await runLiveCheck(facts, async (path) => { events.push(`get ${path}`); return healthy(path); }, async () => { events.push("pause"); });
    expect(events.filter((event) => event === "pause")).toHaveLength(5);
    expect(events.map((event) => event.slice(0, 4))).toEqual(["get ", "paus", "get ", "paus", "get ", "paus", "get ", "paus", "get ", "paus", "get "]);
    expect(rows.every((row) => row.ok)).toBe(true);
    const table = renderRows(rows);
    expect(table).toContain("PASS  private page, no cookie");
    expect(table).not.toMatch(/p1|private\/2026/);
  });

  it("fails a row for a failed request, a wrong answer, and does not retry", async () => {
    let calls = 0;
    const rows = await runLiveCheck(
      facts,
      async (path) => {
        calls += 1;
        if (path === "/robots.txt") throw new TypeError("fetch failed (https://demo.example.com/robots.txt)");
        return path === "/gate.php" ? { status: 200, headers: {}, body: "" } : healthy(path);
      },
      async () => undefined,
    );
    expect(calls).toBe(6);
    expect(rows.filter((row) => !row.ok).map((row) => [row.label, row.status])).toEqual([["robots.txt", null], ["gate.php", 200]]);
    const table = renderRows(rows);
    expect(table).toContain("FAIL  robots.txt");
    expect(table).toContain("no response (TypeError)");
    expect(table).not.toContain("demo.example.com");
  });
});
