import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AstroIntegration } from "astro";
import { parseUsers, verifyPassword } from "../scripts/gate-lib/users-store.ts";
import { DEV_SIGNED_IN, fullAudienceHost, isDevSignedIn } from "../src/lib/build/audience.ts";
import { safeNext } from "../src/lib/safe-next.ts";

/**
 * Signing in on the dev server. On the live site the login gate (gate/, PHP) answers `/login` and
 * `/logout`; `astro dev` has no gate, so without this the form posted to a static page, which just
 * came back. Here the same form checks the users this machine knows, those of `pnpm users` (the
 * site's own) and of `pnpm users --dev`, and switches the running server to the full audience, as
 * the gate switches a visitor to the full build. Never part of a build.
 *
 * The state is the server's, not a cookie's: the dev server has one visitor, its owner. For the same
 * reason it works on the local machine only (`fullAudienceHost`), and ends with the server. The
 * gate itself, with its sessions and limits, is what `pnpm gate:dev` runs.
 */

type ViteDevServer = Parameters<
  NonNullable<AstroIntegration["hooks"]["astro:server:setup"]>
>[0]["server"];

/** The stores `pnpm users --dev` and `pnpm users` write; either's users may sign in. */
function userStores(): string[] {
  const staging = process.env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private";
  return [".chronicle-private-dev", staging]
    .map((folder) => join(folder, "users.json"))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8"));
}

const MAX_BODY = 8192;

/** Whether the login and password are those of a user of one of the stores (the text of `users.json` files). */
export function checkDevLogin(stores: readonly string[], login: string, password: string): boolean {
  return stores.some((store) => {
    const { users } = parseUsers(store);
    const user = Object.hasOwn(users, login) ? users[login] : undefined;
    return user !== undefined && verifyPassword(password, user.hash);
  });
}

/** A form sent by a page of this server, not by another site open in the same browser. */
export function isOwnForm(headers: IncomingMessage["headers"]): boolean {
  if (headers.origin === undefined || headers.host === undefined) return false;
  try {
    return new URL(headers.origin).host === headers.host;
  } catch {
    return false;
  }
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  let body = "";
  for await (const chunk of request) {
    body += String(chunk);
    if (body.length > MAX_BODY) throw new Error("the login form is too long");
  }
  return new URLSearchParams(body);
}

function redirect(response: ServerResponse, location: string): void {
  response.writeHead(303, { Location: location, "Cache-Control": "no-store" });
  response.end();
}

/** Pages keep the paths and data they were first asked for, so the server's modules start afresh. */
function setSignedIn(server: ViteDevServer, signedIn: boolean): void {
  if (signedIn) process.env[DEV_SIGNED_IN] = "1";
  else delete process.env[DEV_SIGNED_IN];
  for (const environment of Object.values(server.environments)) {
    if (environment.name === "client") continue;
    environment.moduleGraph.invalidateAll();
    environment.hot.send({ type: "full-reload" });
  }
}

export function chronicleDevLogin(): AstroIntegration {
  return {
    name: "chronicle-dev-login",
    hooks: {
      "astro:server:setup": ({ server, logger }) => {
        const signIn = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
          // Private photos: refused (thrown) when the server can be reached from the network.
          fullAudienceHost(server.config.server.host);
          const form = await readForm(request);
          const next = safeNext(form.get("next"));
          const failed = `/login/?error=1&next=${encodeURIComponent(next)}`;
          const stores = userStores();
          if (stores.length === 0) logger.warn('No users yet: run "pnpm users --dev add <login>".');
          if (!checkDevLogin(stores, form.get("login") ?? "", form.get("password") ?? "")) {
            redirect(response, failed);
            return;
          }
          setSignedIn(server, true);
          logger.info("Signed in: private photos are shown until you sign out or stop the server.");
          redirect(response, next);
        };

        server.middlewares.use((request, response, next) => {
          const path = (request.url ?? "").split("?")[0];
          if (request.method === "GET" && path === "/login/" && isDevSignedIn()) {
            redirect(response, "/");
            return;
          }
          if (request.method !== "POST" || (path !== "/login" && path !== "/logout")) {
            next();
            return;
          }
          if (!isOwnForm(request.headers)) {
            response.writeHead(403).end();
            return;
          }
          if (path === "/logout") {
            setSignedIn(server, false);
            redirect(response, "/");
            return;
          }
          signIn(request, response).catch(next);
        });
      },
    },
  };
}
