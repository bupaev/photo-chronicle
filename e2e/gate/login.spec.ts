import { expect, test } from "../fixtures/test.ts";
import { GATE_COOKIE, GATE_ORIGIN, GATE_USERS } from "../gate-env.ts";
import { clientIp, header, postLogin, raw, sessionCookie } from "./helpers.ts";

/** The login page and the login endpoint: errors, the rate limit, redirects, login CSRF. */

/** A login that does not exist, different for each test so that the per-login failure counts do not add up. */
const ghost = (title: string): string => `ghost-${clientIp(title).split(":")[3]}`;

test.describe("the login page", () => {
  test("has a login and a password field with the right autocomplete, and posts to /login", async ({
    page,
  }, info) => {
    await page.context().setExtraHTTPHeaders({ "X-E2E-Client-IP": clientIp(info.title) });
    await page.goto("/login/");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    await expect(page.locator("form")).toHaveAttribute("action", "/login");
    await expect(page.locator("form")).toHaveAttribute("method", "post");
    await expect(page.getByLabel("Login")).toHaveAttribute("autocomplete", "username");
    await expect(page.getByLabel("Password")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "password");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(page.getByRole("alert")).toBeHidden();
  });

  test("shows the error state for ?error=1 and keeps only a safe next", async ({
    page,
  }) => {
    await page.goto("/login/?error=1&next=%2Falbums%2F");
    await expect(page.getByRole("alert")).toHaveText("Wrong login or password.");
    await expect(page.locator("#login-next")).toHaveValue("/albums/");
    for (const hostile of [
      "//evil.example",
      "https://evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
    ]) {
      await page.goto(`/login/?next=${encodeURIComponent(hostile)}`);
      await expect(page.locator("#login-next"), hostile).toHaveValue("/");
    }
  });

  test("a wrong password shows the error and does not sign in", async ({
    page,
  }, info) => {
    await page.context().setExtraHTTPHeaders({ "X-E2E-Client-IP": clientIp(info.title) });
    await page.goto("/login/");
    await page.getByLabel("Login").fill("wrongpass");
    await page.getByLabel("Password").fill("not the password at all");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login\/\?error=1$/);
    await expect(page.getByRole("alert")).toBeVisible();
    expect((await page.context().cookies()).map((cookie) => cookie.name)).not.toContain(
      GATE_COOKIE,
    );
  });

  test("an unknown login gets exactly the same answer as a wrong password", async ({}, info) => {
    const ip = clientIp(info.title);
    const wrong = await postLogin(
      { login: "wrongpass", password: "x-not-the-password" },
      ip,
    );
    const unknown = await postLogin(
      { login: ghost(info.title), password: "x-not-the-password" },
      ip,
    );
    expect(unknown.status).toBe(wrong.status);
    expect(header(unknown, "Location")).toBe(header(wrong, "Location"));
    expect(sessionCookie(unknown)).toBeNull();
  });
});

test.describe("the rate limit", () => {
  test("makes a login wait after repeated failures, even for the right password, with Retry-After (never a lock-out)", async ({}, info) => {
    // A different address for each attempt: this is the limit on the login, not on the address.
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await postLogin(
        { login: "lockout", password: "wrong wrong wrong" },
        clientIp(`${info.title}-${attempt}`),
      );
      expect(response.status, `attempt ${attempt}`).toBe(303);
    }
    const locked = await postLogin(
      { login: "lockout", password: GATE_USERS.lockout },
      clientIp(`${info.title}-6`),
    );
    expect(locked.status).toBe(429);
    expect(Number(header(locked, "Retry-After"))).toBeGreaterThan(0);
    expect(Number(header(locked, "Retry-After"))).toBeLessThanOrEqual(30);
    expect(sessionCookie(locked)).toBeNull();
    expect(locked.body).toContain("Too many failed attempts");
    // The other accounts are not affected.
    expect(
      sessionCookie(
        await postLogin(
          { login: "viewer", password: GATE_USERS.viewer },
          clientIp(`${info.title}-7`),
        ),
      ),
    ).not.toBeNull();
  });

  test("locks an address after five failures, whatever logins it tries", async ({}, info) => {
    const ip = clientIp(info.title);
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(
        (
          await postLogin(
            { login: `guess-${attempt}`, password: "wrong wrong wrong" },
            ip,
          )
        ).status,
      ).toBe(303);
    }
    const locked = await postLogin({ login: "viewer", password: GATE_USERS.viewer }, ip);
    expect(locked.status).toBe(429);
    expect(header(locked, "Retry-After")).toMatch(/^\d+$/);
    // Another address is fine.
    expect(
      sessionCookie(
        await postLogin(
          { login: "viewer", password: GATE_USERS.viewer },
          clientIp(`${info.title}-other`),
        ),
      ),
    ).not.toBeNull();
  });
});

test.describe("the login endpoint", () => {
  test("redirects to a safe next after signing in, and to / for every open-redirect attempt", async ({}, info) => {
    const ok = await postLogin(
      { login: "viewer", password: GATE_USERS.viewer, next: "/albums/?x=1" },
      clientIp(`${info.title}-ok`),
    );
    expect(ok.status).toBe(303);
    expect(header(ok, "Location")).toBe("/albums/?x=1");

    const attempts = [
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "https://evil.example",
      "http://evil.example/x",
      "javascript:alert(1)",
      "/%2F%2Fevil.example",
      "/%5Cevil.example",
      "///evil.example",
      "data:text/html,x",
      "/login/",
      "evil.example",
      "",
    ];
    for (const [index, next] of attempts.entries()) {
      const response = await postLogin(
        { login: "viewer", password: GATE_USERS.viewer, next },
        clientIp(`${info.title}-${index}`),
      );
      expect(response.status, next).toBe(303);
      expect(header(response, "Location"), next).toBe("/");
    }
  });

  test("keeps a safe next in the redirect back to the form after a failure", async ({}, info) => {
    const response = await postLogin(
      { login: ghost(info.title), password: "x", next: "/albums/" },
      clientIp(info.title),
    );
    expect(header(response, "Location")).toBe("/login/?error=1&next=%2Falbums%2F");
    const hostile = await postLogin(
      { login: ghost(info.title), password: "x", next: "//evil.example" },
      clientIp(info.title),
    );
    expect(header(hostile, "Location")).toBe("/login/?error=1");
  });

  test("refuses a login that does not come from this site (login CSRF)", async ({}, info) => {
    const fields = { login: "viewer", password: GATE_USERS.viewer, next: "/" };
    const ip = clientIp(info.title);
    for (const headers of [
      { Origin: "https://evil.example" },
      { Origin: "null" },
      { Origin: `${GATE_ORIGIN}.evil.example` },
      { Origin: `${GATE_ORIGIN}/` },
      { Origin: "http://localhost:4401" },
      { Origin: "https://evil.example", "Sec-Fetch-Site": "same-origin" },
    ]) {
      const response = await raw("/login", { method: "POST", form: fields, ip, headers });
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(sessionCookie(response)).toBeNull();
    }
    // No Origin at all: refused unless the browser says same-origin.
    const bare = await raw("/login", { method: "POST", form: fields, ip });
    expect(bare.status).toBe(403);
    const crossSite = await raw("/login", {
      method: "POST",
      form: fields,
      ip,
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
    const sameOrigin = await raw("/login", {
      method: "POST",
      form: fields,
      ip,
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(sameOrigin.status).toBe(303);
    expect(sessionCookie(sameOrigin)).not.toBeNull();
    // What a browser sends from a no-referrer page of this site: Origin null, but same-origin.
    const fromOwnPage = await raw("/login", {
      method: "POST",
      form: fields,
      ip,
      headers: { Origin: "null", "Sec-Fetch-Site": "same-origin" },
    });
    expect(fromOwnPage.status).toBe(303);
    const fromSandbox = await raw("/login", {
      method: "POST",
      form: fields,
      ip,
      headers: { Origin: "null", "Sec-Fetch-Site": "cross-site" },
    });
    expect(fromSandbox.status).toBe(403);
  });

  test("answers a GET of /login with the form, not with an error", async () => {
    const response = await raw("/login");
    expect(response.status).toBe(303);
    expect(header(response, "Location")).toBe("/login/");
  });
});
