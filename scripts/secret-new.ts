/**
 * `pnpm secret:new`: prints a fresh random value for CHRONICLE_SECRET (the key of the unlisted
 * links) or CHRONICLE_SESSION_SECRET (the session cookies' key, which wants hex: `--hex`). It writes
 * nothing; paste it into `.env`. Run it once for each key: they must differ.
 */
import { randomBytes } from "node:crypto";

const bytes = randomBytes(32);
console.log(process.argv.includes("--hex") ? bytes.toString("hex") : bytes.toString("base64url"));
