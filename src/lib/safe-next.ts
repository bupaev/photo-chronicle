/**
 * The `next` parameter of the login page: where to go after signing in. A mirror, for the browser,
 * of `gate/lib/next.php`, which is the authority (the server re-validates whatever it is sent, so
 * this only keeps the visitor's own page address in the form, and drops anything odd). Both run
 * the same table, `gate/tests/next-cases.json`.
 *
 * Only a same-origin absolute path is kept: a single leading slash, nothing after it that a
 * browser could read as a host (`//`, `/\`), no backslash, no control character, no space, no
 * non-ASCII character, nothing that percent-decodes to any of those, and never the login or logout
 * endpoints themselves. Everything else becomes `/`.
 */

const MAX_LENGTH = 2048;
/** Unreserved and sub-delimiter characters, `:`, `@`, `%`, `/` and `?`; no `#`, `\`, quotes or `<>`. */
const ALLOWED = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/?]*$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const OWN_PATHS = /^\/(?:login|logout|gate\.php)(?:\/|$)/i;

export function safeNext(next: string | null | undefined): string {
  if (typeof next !== "string" || next.length === 0 || next.length > MAX_LENGTH)
    return "/";
  if (!ALLOWED.test(next) || next.startsWith("//")) return "/";
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return "/";
  }
  if (CONTROL.test(decoded) || decoded.includes("\\") || decoded.startsWith("//"))
    return "/";
  const path = next.split("?")[0] ?? "";
  if (OWN_PATHS.test(path)) return "/";
  return next;
}
