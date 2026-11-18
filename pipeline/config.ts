import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { PipelineConfig } from "./pipeline.ts";
import { PEOPLE_FILE_NAME } from "./scan.ts";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Photos encoded in parallel; AVIF encoding is already multi-threaded, so stay modest. */
export function defaultConcurrency(cpuCount: number = availableParallelism()): number {
  return Math.max(1, Math.floor(cpuCount / 2));
}

/** Root folder of the Lightroom catalogues (`CHRONICLE_LIGHTROOM_CATALOGS`), optional: it is only needed for videos. */
export function parseLightroomCatalogsRoot(
  env: Record<string, string | undefined>,
  cwd: string = process.cwd(),
): string | undefined {
  const root = env["CHRONICLE_LIGHTROOM_CATALOGS"]?.trim();
  return root ? resolve(cwd, root) : undefined;
}

export function parseConfig(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  cwd: string = process.cwd(),
): PipelineConfig {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      force: { type: "boolean", default: false },
      verbose: { type: "boolean", default: false },
      concurrency: { type: "string" },
    },
    strict: true,
  });

  const contentDir = env["CHRONICLE_CONTENT_DIR"]?.trim();
  if (!contentDir) {
    throw new ConfigError("CHRONICLE_CONTENT_DIR is required (set it in .env)");
  }
  const outDir = env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle";

  let concurrency = defaultConcurrency();
  if (values.concurrency !== undefined) {
    concurrency = Number(values.concurrency);
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new ConfigError(
        `--concurrency must be a positive integer, got "${values.concurrency}"`,
      );
    }
  }

  const secret = env["CHRONICLE_SECRET"]?.trim();
  const lightroomCatalogs = parseLightroomCatalogsRoot(env, cwd);
  return {
    ...(lightroomCatalogs === undefined ? {} : { lightroomCatalogs }),
    contentDir: resolve(cwd, contentDir),
    peopleFile: join(resolve(cwd, contentDir), PEOPLE_FILE_NAME),
    ...(secret ? { secret } : {}),
    outDir: resolve(cwd, outDir),
    force: values.force,
    verbose: values.verbose,
    concurrency,
  };
}
