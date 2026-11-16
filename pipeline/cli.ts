import { ConfigError, parseConfig } from "./config.ts";
import { PipelineError, runPipeline } from "./pipeline.ts";
import type { Logger } from "./pipeline.ts";
import { formatSummary } from "./summary.ts";

const log: Logger = {
  info: (message) => console.log(message),
  verbose: (message) => console.log(message),
};

async function main(): Promise<number> {
  try {
    const config = parseConfig(process.argv.slice(2), process.env);
    log.info(`Content: ${config.contentDir}`);
    log.info(`Output:  ${config.outDir}`);
    log.info(
      `Concurrency: ${config.concurrency}${config.force ? ", forced (cache ignored)" : ""}`,
    );
    const result = await runPipeline(config, log);
    console.log(formatSummary(result));
    return 0;
  } catch (error) {
    if (error instanceof PipelineError) {
      console.error(`\nError: ${error.message}`);
      for (const detail of error.details) console.error(`  - ${detail}`);
      return 1;
    }
    if (error instanceof ConfigError) {
      console.error(`Configuration error: ${error.message}`);
      return 2;
    }
    console.error(error);
    return 1;
  }
}

process.exitCode = await main();
