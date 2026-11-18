/**
 * Who may see a photo. The rules (docs/access-control.md): a photo is private when it has the
 * keyword `private`, shows a recognised person who is not on the allowlist, or has a face region
 * without a name; it also takes the visibility of its album or story folder. The strictest wins:
 * private, then unlisted, then public. Pure; the facts come from `photo-metadata.ts`.
 */
import { createHmac } from "node:crypto";
import type { Visibility } from "../src/lib/media-spec.ts";
import type { PeopleRegistry } from "./people.ts";
import type { PhotoFacts } from "./photo-metadata.ts";

/** The album or story folder a photo is in, as far as visibility is concerned. */
export type Container = {
  kind: "album" | "story";
  id: string;
  visibility: Visibility;
  unlistedSlug?: string;
};

const RANK: Record<Visibility, number> = { public: 0, unlisted: 1, private: 2 };

export function strictest(a: Visibility, b: Visibility): Visibility {
  return RANK[a] >= RANK[b] ? a : b;
}

export type Resolved = {
  visibility: Visibility;
  reasons: string[];
  /** Ids of every recognised person, allowed or not. */
  people: string[];
  /** The slug of the unlisted section the photo belongs to; set only when it is unlisted. */
  unlistedSlug?: string;
};

export function resolveVisibility(
  facts: PhotoFacts,
  registry: PeopleRegistry,
  container: Container | undefined,
): Resolved {
  const reasons: string[] = [];
  if (facts.privateKeyword) reasons.push("keyword");
  const people: string[] = [];
  for (const name of facts.names) {
    const id = registry.idOf(name);
    if (!people.includes(id)) people.push(id);
    const reason = `person:${id}`;
    if (!registry.isAllowed(name) && !reasons.includes(reason)) reasons.push(reason);
  }
  if (facts.unnamedFace) reasons.push("unidentified-face");

  let visibility: Visibility = reasons.length > 0 ? "private" : "public";
  if (container && container.visibility !== "public") {
    reasons.push(`${container.kind}:${container.id}`);
    visibility = strictest(visibility, container.visibility);
  }
  return {
    visibility,
    reasons,
    people,
    ...(visibility === "unlisted" && container?.unlistedSlug !== undefined
      ? { unlistedSlug: container.unlistedSlug }
      : {}),
  };
}

/**
 * The secret path segment of an unlisted album or story: 22 characters of
 * `base64url(HMAC-SHA256(secret, "unlisted:" + id))`. Changing the secret changes every slug,
 * which revokes every unlisted link at once.
 */
export function unlistedSlug(secret: string, collectionId: string): string {
  return createHmac("sha256", secret)
    .update(`unlisted:${collectionId}`)
    .digest("base64url")
    .slice(0, 22);
}
