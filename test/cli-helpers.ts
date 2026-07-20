import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { runCli, type CliIo } from "../src/cli.js";

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
  json: unknown;
}

export async function invokeCli(args: string[]): Promise<CliResult> {
  let stdout = "";
  let stderr = "";
  const io: CliIo = {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  };
  const code = await runCli(args, io);
  return {
    code,
    stdout,
    stderr,
    json: stdout.trim().length > 0 ? JSON.parse(stdout) : undefined,
  };
}

export async function buildCliFixture(directory: string): Promise<string> {
  await mkdir(directory, { recursive: true });
  const source = join(directory, "review.md");
  const pack = join(directory, "pack");
  await writeFile(source, [
    "# Evidence Review",
    "Review Loop",
    "Precondition: source evidence exists.",
    "1. Inspect source evidence.",
    "2. Record the decision.",
    "Stop: evidence is missing or stale.",
  ].join("\n"), "utf8");
  const ingest = await invokeCli(["ingest", "--pack", pack, "--source", source]);
  if (ingest.code !== 0) throw new Error(`fixture ingest failed: ${ingest.stderr}`);
  const build = await invokeCli(["build", "--pack", pack, "--profile", "portable"]);
  if (build.code !== 0) throw new Error(`fixture build failed: ${build.stderr}`);
  return pack;
}
