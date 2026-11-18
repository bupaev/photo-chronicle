import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderBootstrap, renderConfig } from "./gate-config.ts";

const SECRET = "3a7f09c4d1e8b25f6a90c37d84e1b6f2a5c9087d3e4f1b6a2c8d5e9f0a7b3c41";
const ORIGIN = "https://photo.example.test";
const GATE = join(import.meta.dirname, "../../gate");

function refusal(input: Parameters<typeof renderConfig>[0]): string {
  try {
    renderConfig(input);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected a refusal");
}

describe("renderConfig", () => {
  it("writes a config.php that the gate loads", () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-config-"));
    writeFileSync(
      join(dir, "config.php"),
      renderConfig({
        sessionSecret: SECRET,
        siteOrigin: ORIGIN,
        clientIpHeader: "HTTP_X_FORWARDED_FOR",
        trustedProxies: ["203.0.113.9"],
      }),
    );
    const code = `
      declare(strict_types=1);
      require $argv[1] . "/config.php";
      $config = gate_load_config($argv[2], "/pub");
      echo json_encode([bin2hex($config["secret"]), $config["site_origin"], $config["cookie_name"], $config["client_ip_header"], $config["users_file"] === $argv[2] . "/users.json"]);`;
    const out = execFileSync("php", ["-r", code, "--", join(GATE, "lib"), dir], {
      encoding: "utf8",
    });
    expect(JSON.parse(out)).toEqual([
      SECRET,
      ORIGIN,
      "__Host-pc_session",
      "HTTP_X_FORWARDED_FOR",
      true,
    ]);
  });

  it("believes a client-address header only together with the proxies that set it", () => {
    expect(() => renderConfig({ sessionSecret: SECRET, siteOrigin: ORIGIN, clientIpHeader: "HTTP_X_FORWARDED_FOR" })).toThrow(/TRUSTED_PROXIES/);
    expect(() => renderConfig({ sessionSecret: SECRET, siteOrigin: ORIGIN, trustedProxies: ["203.0.113.9"] })).toThrow(/CLIENT_IP_HEADER/);
    expect(() =>
      renderConfig({ sessionSecret: SECRET, siteOrigin: ORIGIN, clientIpHeader: "HTTP_X_FORWARDED_FOR", trustedProxies: ["nope"] }),
    ).toThrow(/IP addresses/);
    expect(renderConfig({ sessionSecret: SECRET, siteOrigin: ORIGIN })).not.toContain("trusted_proxies");
  });

  it("can name the folders and turn off Secure for the local http test server", () => {
    const text = renderConfig({
      sessionSecret: SECRET,
      siteOrigin: "http://127.0.0.1:4401",
      cookieSecure: false,
      paths: { site_dir: "/tmp/site", state_dir: "/tmp/state" },
    });
    expect(text).toContain("'cookie_secure' => false");
    expect(text).toContain("'site_dir' => '/tmp/site'");
  });

  it("names the places of the share links, which the gate loads", () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-config-"));
    writeFileSync(
      join(dir, "config.php"),
      renderConfig({
        sessionSecret: SECRET,
        siteOrigin: ORIGIN,
        paths: { shares_file: "/srv/p/shares.json", shares_dir: "/srv/p/shares" },
      }),
    );
    const code = `
      declare(strict_types=1);
      require $argv[1] . "/config.php";
      $config = gate_load_config($argv[2], "/pub");
      echo json_encode([$config["shares_file"], $config["shares_dir"], $config["share_cookie_name"]]);`;
    const out = execFileSync("php", ["-r", code, "--", join(GATE, "lib"), dir], { encoding: "utf8" });
    expect(JSON.parse(out)).toEqual(["/srv/p/shares.json", "/srv/p/shares", "__Host-pc_share"]);
    expect(() => renderConfig({ sessionSecret: SECRET, siteOrigin: ORIGIN, paths: { shares_dir: "shares" } })).toThrow(/absolute/);
  });

  it("refuses a missing, short, non-hex or placeholder secret, without ever echoing it", () => {
    for (const bad of [
      undefined,
      "",
      "abc",
      SECRET.slice(0, 62),
      SECRET.slice(0, 63),
      `z${SECRET.slice(1)}`,
      "0".repeat(64),
      "ab".repeat(32),
    ]) {
      const message = refusal({ sessionSecret: bad, siteOrigin: ORIGIN });
      expect(message).toMatch(/CHRONICLE_SESSION_SECRET/);
      if (bad) expect(message).not.toContain(bad);
    }
  });

  it("refuses the key of the unlisted links as the session secret", () => {
    expect(
      refusal({ sessionSecret: SECRET, siteOrigin: ORIGIN, unlistedSecret: SECRET }),
    ).toMatch(/must differ/);
  });

  it("refuses a bad origin, and Secure cookies on plain http", () => {
    for (const bad of [
      undefined,
      "",
      "photo.example.test",
      `${ORIGIN}/`,
      `${ORIGIN}/x`,
      "ftp://x.test",
      "https://PHOTO.test",
    ]) {
      expect(refusal({ sessionSecret: SECRET, siteOrigin: bad })).toMatch(
        /CHRONICLE_SITE_ORIGIN/,
      );
    }
    expect(
      refusal({ sessionSecret: SECRET, siteOrigin: "http://photo.example.test" }),
    ).toMatch(/https/);
  });

  it("refuses values that could break out of the PHP string", () => {
    expect(() =>
      renderConfig({
        sessionSecret: SECRET,
        siteOrigin: ORIGIN,
        paths: { site_dir: "/tmp/x'; evil(); '" },
      }),
    ).toThrow(/absolute path/);
    expect(() =>
      renderConfig({ sessionSecret: SECRET, siteOrigin: ORIGIN, clientIpHeader: "x'];" }),
    ).toThrow(/CLIENT_IP_HEADER/);
  });
});

describe("renderBootstrap", () => {
  const template = readFileSync(join(GATE, "gate.php"), "utf8");

  it("fills in the path and makes a PHP file that is valid", () => {
    const text = renderBootstrap(template, "/home/u123456/chronicle-private");
    expect(text).toContain("$chroniclePrivateDir = '/home/u123456/chronicle-private';");
    expect(text).not.toContain("__PRIVATE_DIR__");
    const dir = mkdtempSync(join(tmpdir(), "chronicle-bootstrap-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "gate.php"), text);
    execFileSync("php", ["-l", join(dir, "gate.php")], { stdio: "pipe" });
  });

  it("refuses a path that is not an absolute server path", () => {
    for (const bad of [
      undefined,
      "",
      "relative/dir",
      "/home/x/",
      "/home/x\\y",
      "/home/x';",
      "/home/x\n",
      "~/chronicle-private",
    ]) {
      expect(() => renderBootstrap(template, bad), String(bad)).toThrow(
        /CHRONICLE_GATE_PRIVATE_DIR/,
      );
    }
  });

  it("the template refuses to run until it is filled in", () => {
    const result = spawnSync("php", ["-d", "display_errors=0", join(GATE, "gate.php")], {
      encoding: "utf8",
    });
    // The require of a library under the placeholder path fails: a plain 500, nothing of PHP's message.
    expect(result.stdout).toBe("Server error\n");
    expect(result.stdout).not.toContain("__PRIVATE_DIR__");
  });
});
