/**
 * The people registry: `people.yaml` in the content root (personal data, never in the repository;
 * `docs/people.example.yaml` shows the format with fictitious names). A person on the allowlist
 * (`public: true`) may appear in public photos; every other recognised person makes the photo
 * private (`visibility.ts`). Names found in photos but missing here are still recorded, with an id
 * made from the name, and are not allowed.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import { slugify } from "../src/lib/slug.ts";

const personEntrySchema = z.object({
  /** The name as Lightroom writes it (compared ignoring case and Unicode normalisation form). */
  name: z.string().trim().min(1),
  /** Defaults to the transliterated slug of the name. */
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be lowercase letters, digits and single hyphens")
    .optional(),
  /** Allowlist: true lets photos of this person stay public. */
  public: z.boolean().default(false),
});

const registryFileSchema = z.array(personEntrySchema);

type PersonEntry = { id: string; name: string; public: boolean };

export class PeopleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeopleError";
  }
}

/** Compares names ignoring case, surrounding and repeated spaces, and NFC/NFD. */
export function normalizeName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** The id of a name that has no entry: its slug, or a short hash when nothing Latin remains. */
function autoId(name: string): string {
  const slug = slugify(name);
  if (slug !== "") return slug;
  return `p-${createHash("sha256").update(normalizeName(name)).digest("hex").slice(0, 8)}`;
}

export type PeopleRegistry = {
  entries: readonly PersonEntry[];
  /** The entry for a name as found in a photo, if the registry lists it. */
  find: (name: string) => PersonEntry | undefined;
  /** Id of a name: the entry's, else the automatic one. */
  idOf: (name: string) => string;
  /** Allowed to appear in public photos. */
  isAllowed: (name: string) => boolean;
};

export function createRegistry(entries: readonly PersonEntry[]): PeopleRegistry {
  const byName = new Map(entries.map((entry) => [normalizeName(entry.name), entry]));
  const find = (name: string) => byName.get(normalizeName(name));
  return {
    entries,
    find,
    idOf: (name) => find(name)?.id ?? autoId(name),
    isAllowed: (name) => find(name)?.public === true,
  };
}

/** Parses the text of `people.yaml`; problems are errors (a typo must not silently publish a person). */
export function parsePeople(text: string, file: string): PersonEntry[] {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new PeopleError(`${file}: not valid YAML: ${message}`);
  }
  const parsed = registryFileSchema.safeParse(raw ?? []);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "file"} ${issue.message}`)
      .join("; ");
    throw new PeopleError(`${file}: expected a list of { name, id, public } entries: ${issues}`);
  }
  const entries = parsed.data.map((entry) => ({
    name: entry.name,
    id: entry.id ?? autoId(entry.name),
    public: entry.public,
  }));
  const seenNames = new Set<string>();
  const seenIds = new Set<string>();
  for (const entry of entries) {
    const key = normalizeName(entry.name);
    if (seenNames.has(key)) throw new PeopleError(`${file}: the name "${entry.name}" is listed twice`);
    if (seenIds.has(entry.id)) throw new PeopleError(`${file}: the id "${entry.id}" is used twice`);
    seenNames.add(key);
    seenIds.add(entry.id);
  }
  return entries;
}

/** Reads the registry; a missing file is an empty one (nobody is allowed). */
export async function loadPeople(file: string): Promise<PeopleRegistry> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createRegistry([]);
    throw error;
  }
  return createRegistry(parsePeople(text, file));
}
