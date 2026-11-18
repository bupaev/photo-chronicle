import { safeNext } from "@/lib/safe-next";

/**
 * The login page: shows the error state after a failed attempt (`?error=1`) and keeps a validated
 * `next` (the page the visitor wanted) in the form. The gate (`gate/lib/next.php`) validates it
 * again; this only avoids carrying something odd around and is not a security control.
 */
const params = new URLSearchParams(location.search);

const error = document.getElementById("login-error");
if (params.get("error") === "1" && error) error.hidden = false;

const next = document.getElementById("login-next");
if (next instanceof HTMLInputElement) next.value = safeNext(params.get("next"));
