/**
 * What `pnpm gate:config` writes for the login gate: `config.php` (the secret and the site's
 * origin; it never leaves the server and the staging folder) and `gate.php` (the entry point of the
 * public docroot, `gate/gate.php` with the server path of the private folder filled in).
 * Everything is validated here with the same rules as `gate/lib/config.php`, which checks again.
 */

import { isIP } from "node:net";

const HEX_SECRET = /^[0-9a-fA-F]{64,}$/;
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/;
/** An absolute path with no quote, backslash, NUL or line break, so it can be put in a PHP string as it is. */
const SERVER_PATH = /^\/[^'\\\0\r\n]+$/;
const IP_HEADER = /^[A-Z0-9_]{1,64}$/;
const IP_ADDRESS = /^[0-9a-fA-F:.]{2,45}$/;

type GateConfigInput = {
  /** Hex, at least 64 digits (32 random bytes): `openssl rand -hex 32`. */
  sessionSecret: string | undefined;
  /** `https://photo.paulbu.com`: scheme and host, no path. */
  siteOrigin: string | undefined;
  /** The unlisted-links key; the session secret must be a different one. */
  unlistedSecret?: string | undefined;
  /** Only for the local http test server. */
  cookieSecure?: boolean;
  clientIpHeader?: string | undefined;
  /** The addresses of the proxies that set `clientIpHeader`; the header is believed only from them. */
  trustedProxies?: readonly string[] | undefined;
  /** Where the gate looks for its folders when they are not next to config.php (the end-to-end test server). */
  paths?: Partial<
    Record<
      "site_dir" | "private_media_dir" | "users_file" | "state_dir" | "shares_file" | "shares_dir",
      string
    >
  >;
};

/** A PHP single-quoted string; only values that cannot contain a quote or a backslash get here. */
function php(value: string): string {
  if (/['\\\0\r\n]/.test(value))
    throw new Error("Refusing to write an unsafe value into PHP.");
  return `'${value}'`;
}

/** The text of `config.php`. The secret goes into the file and nowhere else; errors never contain it. */
export function renderConfig(input: GateConfigInput): string {
  const { sessionSecret, siteOrigin } = input;
  if (
    !sessionSecret ||
    !HEX_SECRET.test(sessionSecret) ||
    sessionSecret.length % 2 !== 0
  ) {
    throw new Error(
      "CHRONICLE_SESSION_SECRET must be hex with at least 64 digits (32 random bytes). Make one with: openssl rand -hex 32",
    );
  }
  if (new Set(sessionSecret.toLowerCase()).size < 8) {
    throw new Error(
      "CHRONICLE_SESSION_SECRET looks like a placeholder, not random bytes.",
    );
  }
  if (input.unlistedSecret && input.unlistedSecret === sessionSecret) {
    throw new Error(
      "CHRONICLE_SESSION_SECRET must differ from CHRONICLE_SECRET (the unlisted links' key).",
    );
  }
  if (!siteOrigin || !ORIGIN.test(siteOrigin)) {
    throw new Error(
      "CHRONICLE_SITE_ORIGIN must look like https://photo.example.com (lowercase, no path, no trailing slash).",
    );
  }
  const secure = input.cookieSecure ?? true;
  if (
    secure &&
    !siteOrigin.startsWith("https://") &&
    !/^http:\/\/(?:127\.0\.0\.1|localhost)/.test(siteOrigin)
  ) {
    throw new Error("CHRONICLE_SITE_ORIGIN must be https: the session cookie is Secure.");
  }
  const lines = [
    `  'session_secret' => ${php(sessionSecret)},`,
    `  'site_origin' => ${php(siteOrigin)},`,
  ];
  if (!secure) lines.push("  'cookie_secure' => false,");
  const proxies = input.trustedProxies ?? [];
  for (const proxy of proxies) {
    if (!IP_ADDRESS.test(proxy) || isIP(proxy) === 0) {
      throw new Error("CHRONICLE_GATE_TRUSTED_PROXIES must be a comma-separated list of IP addresses.");
    }
  }
  if (input.clientIpHeader !== undefined && input.clientIpHeader !== "") {
    if (!IP_HEADER.test(input.clientIpHeader)) {
      throw new Error(
        "CHRONICLE_GATE_CLIENT_IP_HEADER must be a $_SERVER key such as HTTP_X_FORWARDED_FOR.",
      );
    }
    if (proxies.length === 0) {
      throw new Error(
        "CHRONICLE_GATE_CLIENT_IP_HEADER needs CHRONICLE_GATE_TRUSTED_PROXIES: the header is believed only from those addresses.",
      );
    }
    lines.push(`  'client_ip_header' => ${php(input.clientIpHeader)},`);
    lines.push(`  'trusted_proxies' => [${proxies.map(php).join(", ")}],`);
  } else if (proxies.length > 0) {
    throw new Error("CHRONICLE_GATE_TRUSTED_PROXIES is set without CHRONICLE_GATE_CLIENT_IP_HEADER.");
  }
  for (const [key, value] of Object.entries(input.paths ?? {})) {
    if (!SERVER_PATH.test(value))
      throw new Error(`${key} must be an absolute path without quotes or backslashes.`);
    lines.push(`  ${php(key)} => ${php(value)},`);
  }
  return `<?php\n// Written by "pnpm gate:config". Secret: keep it out of the web root and out of git.\nreturn [\n${lines.join("\n")}\n];\n`;
}

/** The entry point for the docroot: the template with the server path of the private folder. */
export function renderBootstrap(
  template: string,
  privateDir: string | undefined,
): string {
  if (!privateDir || !SERVER_PATH.test(privateDir) || privateDir.endsWith("/")) {
    throw new Error(
      "CHRONICLE_GATE_PRIVATE_DIR must be the absolute path of the private folder on the server, without a trailing slash (e.g. /home/u123456/chronicle-private).",
    );
  }
  const placeholder = "'__PRIVATE_DIR__'";
  if (!template.includes(placeholder))
    throw new Error("gate/gate.php has no placeholder to fill in.");
  return template.replace(placeholder, php(privateDir));
}
