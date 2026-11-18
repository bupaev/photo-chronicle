/**
 * `pnpm gate:config`: writes the two files of the login gate that depend on this installation into
 * the local staging folder `.chronicle-private/` (which mirrors `~/chronicle-private/` on the
 * server; docs/publishing.md):
 *
 *   config.php   the session secret and the site's origin, from `.env`; mode 600
 *   gate.php     the entry point for the public docroot, with the server path filled in
 *
 * From `.env`: CHRONICLE_SESSION_SECRET (hex, 64+ digits; `openssl rand -hex 32`; not the key of
 * the unlisted links), CHRONICLE_SITE_URL (the site's origin, https://photos.paulbu.com by default), CHRONICLE_GATE_PRIVATE_DIR
 * (the server path of the private folder), optionally CHRONICLE_GATE_CLIENT_IP_HEADER together with CHRONICLE_GATE_TRUSTED_PROXIES. The secret
 * is written to the file and never printed.
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { requireProductionEnv } from "./deploy-lib/production-env.ts";
import { siteUrl } from "../src/lib/build/site-env.ts";
import { renderBootstrap, renderConfig } from "./gate-lib/gate-config.ts";
import { writePrivateFile } from "./gate-lib/users-store.ts";

async function main(): Promise<void> {
  requireProductionEnv(); // the gate is for the live site: its settings are in .env.production
  const env = process.env;
  const staging = resolve(env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private");
  const config = renderConfig({
    sessionSecret: env["CHRONICLE_SESSION_SECRET"]?.trim(),
    siteOrigin: siteUrl(),
    unlistedSecret: env["CHRONICLE_SECRET"]?.trim(),
    clientIpHeader: env["CHRONICLE_GATE_CLIENT_IP_HEADER"]?.trim(),
    trustedProxies: (env["CHRONICLE_GATE_TRUSTED_PROXIES"] ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry !== ""),
  });
  const template = await readFile(join(import.meta.dirname, "../gate/gate.php"), "utf8");
  const bootstrap = renderBootstrap(template, env["CHRONICLE_GATE_PRIVATE_DIR"]?.trim());

  await writePrivateFile(join(staging, "config.php"), config);
  await writePrivateFile(join(staging, "gate.php"), bootstrap);
  console.log(
    `Wrote ${join(staging, "config.php")} (mode 600) and ${join(staging, "gate.php")}.`,
  );
  console.log(
    "config.php goes to the private folder, gate.php to the public docroot; the secret is not shown.",
  );
  // The gate finds the share links next to config.php by default; nothing to configure for them.
  console.log(
    "Share links (pnpm share) live in the same private folder: shares.json and shares/<id>/ (docs/publishing.md).",
  );
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
