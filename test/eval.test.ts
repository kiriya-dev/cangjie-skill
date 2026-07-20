import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { invokeCli } from "./cli-helpers.js";

test("declared evaluation scenarios execute against a representative compiled pack", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-declared-eval-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "evaluation.md");
  const pack = join(directory, "pack");
  await writeFile(source, [
    "## Section Fact",
    "Locate the section fact.",
    "",
    "## Corpus Orientation",
    "Orient across the corpus.",
    "",
    "## Inspect Dependency",
    "Inspect Dependency",
    "1. Inspect the review input.",
    "Stop: inspection is recorded.",
    "Precedes: Review Dependency",
    "",
    "## Review Dependency",
    "Review Dependency",
    "1. Review the inspected input.",
    "Stop: review is recorded.",
    "Depends on: Inspect Dependency",
    "",
    "## Cache Claim A",
    "Competing cache claims say caching improves accuracy.",
    "",
    "## Cache Claim B",
    "Contradicts: Competing cache claims say caching improves accuracy.",
    "Competing cache claims say caching reduces accuracy.",
    "",
    "## Evidence Review",
    "Evidence Review",
    "1. Apply the evidence review.",
    "Stop: review completes.",
    "",
    "## Cross-section Workflow",
    "Cross-section Workflow",
    "1. Compose a cross-section workflow.",
    "Stop: workflow is composed.",
    "Depends on: Evidence Review",
  ].join("\n"), "utf8");

  assert.equal((await invokeCli(["ingest", "--pack", pack, "--source", source])).code, 0);
  assert.equal((await invokeCli(["build", "--pack", pack, "--profile", "portable"])).code, 0);
  const result = await invokeCli(["eval", "--pack", pack]);

  assert.equal(result.code, 0, JSON.stringify(result.json, null, 2));
  assert.equal((result.json as { ok: boolean }).ok, true);
});
