import { createHash, createHmac } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import {
  GATE_COOKIE,
  GATE_SHARE_COOKIE,
  GATE_DIR,
  GATE_IP_HEADER,
  GATE_ORIGIN,
  GATE_PORT,
  GATE_PRIVATE_MEDIA,
  GATE_SESSION_SECRET,
  GATE_USERS,
} from "../gate-env.ts";

/**
 * Helpers of the gate specs. The HTTP ones use node's `http` instead of Playwright's request
 * client on purpose: they send the path exactly as written (a client would normalise `..` and `%2e`
 * before the server ever saw them), follow no redirect, and send the cookie only when asked to.
 */

type RawResponse = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  /** Every Set-Cookie header, as sent. */
  cookies: string[];
  body: string;
  /** The body as received, for binary files (a video's bytes). */
  bytes: Buffer;
};

type RawOptions = {
  method?: string;
  /** The value of the session cookie. */
  cookie?: string;
  /** The value of the share cookie. */
  shareCookie?: string;
  ip?: string;
  headers?: Record<string, string>;
  form?: Record<string, string>;
};

/** A client address of its own for each test (the `/64` of an IPv6 documentation address). */
export function clientIp(title: string): string {
  const group = createHash("sha1").update(title).digest("hex").slice(0, 4);
  return `2001:db8:0:${group}::1`;
}

/** One request, path verbatim, no redirects. */
export function raw(path: string, options: RawOptions = {}): Promise<RawResponse> {
  const body = options.form ? new URLSearchParams(options.form).toString() : undefined;
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const cookies = [
    options.cookie ? `${GATE_COOKIE}=${options.cookie}` : "",
    options.shareCookie ? `${GATE_SHARE_COOKIE}=${options.shareCookie}` : "",
  ].filter((cookie) => cookie !== "");
  if (cookies.length > 0) headers["Cookie"] = cookies.join("; ");
  if (options.ip) headers[GATE_IP_HEADER] = options.ip;
  if (body !== undefined) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    headers["Content-Length"] = String(Buffer.byteLength(body));
  }
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: "127.0.0.1",
        port: GATE_PORT,
        path,
        method: options.method ?? "GET",
        headers,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const bytes = Buffer.concat(chunks);
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            cookies: response.headers["set-cookie"] ?? [],
            body: bytes.toString("utf8"),
            bytes,
          });
        });
      },
    );
    request.on("error", reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

export function header(response: RawResponse, name: string): string {
  const value = response.headers[name.toLowerCase()];
  return Array.isArray(value) ? value.join(", ") : (value ?? "");
}

/** The value of the session cookie a response sets, or null (also null for the clearing one). */
export function sessionCookie(response: RawResponse): string | null {
  for (const cookie of response.cookies) {
    const match = new RegExp(`^${GATE_COOKIE}=([^;]*)`).exec(cookie);
    if (match) return match[1] === "" ? null : (match[1] ?? null);
  }
  return null;
}

/** Posts the login form as the page does (right Origin). */
export function postLogin(
  fields: Record<string, string>,
  ip: string,
  headers: Record<string, string> = {},
): Promise<RawResponse> {
  return raw("/login", {
    method: "POST",
    form: fields,
    ip,
    headers: { Origin: GATE_ORIGIN, ...headers },
  });
}

/** Signs in through the endpoint and returns the cookie value. */
export async function signIn(
  login: keyof typeof GATE_USERS,
  ip: string,
): Promise<string> {
  const response = await postLogin({ login, password: GATE_USERS[login], next: "/" }, ip);
  const cookie = sessionCookie(response);
  if (response.status !== 303 || cookie === null)
    throw new Error(`sign-in as ${login} failed: ${response.status}`);
  return cookie;
}

/**
 * A session token made here, from the documented format (docs/access-control.md), with the test
 * server's secret: independent of the PHP that checks it.
 */
export function forgeToken(
  payload: { login: string; exp: number; epoch: string },
  secret = GATE_SESSION_SECRET,
): string {
  const b64 = (buffer: Buffer): string => buffer.toString("base64url");
  const text = b64(Buffer.from(JSON.stringify(payload)));
  const mac = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`pc-session-v1.${text}`)
    .digest();
  return `${text}.${b64(mac)}`;
}

/** The epoch of a user in the test server's users.json. */
export function epochOf(login: string): string {
  const file: unknown = JSON.parse(readFileSync(join(GATE_DIR, "users.json"), "utf8"));
  const users = (file as { users: Record<string, { epoch: string }> }).users;
  const user = users[login];
  if (!user) throw new Error(`no user ${login}`);
  return user.epoch;
}

/** A file of the private media folder, as the URL path the gate serves it under. */
export function privateMediaPath(): string {
  const year = readdirSync(GATE_PRIVATE_MEDIA).sort()[0] ?? "";
  const file =
    readdirSync(join(GATE_PRIVATE_MEDIA, year)).find((name) => name.endsWith(".avif")) ??
    "";
  if (year === "" || file === "") throw new Error("the e2e content has no private media");
  return `/media/private/${year}/${file}`;
}

/** The number of photos of a JSON data file that holds one record per photo. */
export async function recordCount(path: string, cookie?: string): Promise<number> {
  const response = await raw(path, cookie ? { cookie } : {});
  if (response.status !== 200) throw new Error(`${path}: ${response.status}`);
  return (JSON.parse(response.body) as unknown[]).length;
}

/** The URL path of a photo's private media file, as the gate serves it, from the pipeline output. */
export function privateMediaPathOf(photoId: string): string {
  for (const year of readdirSync(GATE_PRIVATE_MEDIA).sort()) {
    const file = readdirSync(join(GATE_PRIVATE_MEDIA, year)).find(
      (name) => name.startsWith(`${photoId}.w`) && name.endsWith(".avif"),
    );
    if (file !== undefined) return `/media/private/${year}/${file}`;
  }
  throw new Error(`the e2e content has no private media for ${photoId}`);
}

/** Signs in as the `viewer` account (an address of its own for the test) and gives the browser context the session cookie. Returns the cookie value. */
export async function asSession(context: BrowserContext, title: string): Promise<string> {
  const ip = clientIp(title);
  const value = await signIn("viewer", ip);
  await context.addCookies([
    { name: GATE_COOKIE, value, domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" },
  ]);
  await context.setExtraHTTPHeaders({ "X-E2E-Client-IP": ip });
  return value;
}
