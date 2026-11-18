import type { Audience } from "@/lib/audience";

/**
 * Node-only. Which audience this run builds for: `CHRONICLE_AUDIENCE` unset or `public` is the
 * public site; `full` shows private photos too and is allowed only in `astro dev`, so the owner can
 * check them locally. A build with anything but `public` is refused (a full build is behind the
 * login gate of a later phase), and so is any other value.
 */
export function resolveAudience(value: string | undefined, dev: boolean): Audience {
  const requested = value?.trim().toLowerCase() ?? "";
  if (requested === "" || requested === "public") return "public";
  if (requested === "full" && dev) return "full";
  if (requested === "full") {
    throw new Error(
      'CHRONICLE_AUDIENCE=full is only for "astro dev": a build must contain nothing private. Unset CHRONICLE_AUDIENCE.',
    );
  }
  throw new Error(`CHRONICLE_AUDIENCE must be "public" or (in astro dev only) "full", got "${value}".`);
}

/** The audience of the running process (`astro dev` or `astro build`). */
export function currentAudience(dev: boolean): Audience {
  return resolveAudience(process.env["CHRONICLE_AUDIENCE"], dev);
}
