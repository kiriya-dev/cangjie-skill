import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { PlayPlan, ValidationResult } from "../src/domain/types.js";
import { readJson, readPack } from "../src/io/pack-store.js";
import type { PipelineState } from "../src/domain/types.js";
import { buildCliFixture, invokeCli } from "./cli-helpers.js";

test("CLI ingests, builds, validates, plays, and inspects one portable pack", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-cli-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const pack = await buildCliFixture(directory);

  const first = await readPack(pack);
  const rootSpanIds = first.spans.filter((span) => span.parent_span_id === undefined).map((span) => span.source_span_id);
  const firstWindowIds = first.windows.map((window) => window.window_id);
  const resumed = await invokeCli(["build", "--pack", pack, "--profile", "portable"]);
  const second = await readPack(pack);
  const pipeline = await readJson<PipelineState>(join(pack, "state", "pipeline.json"));

  const validation = await invokeCli(["validate", "--pack", pack]);
  const played = await invokeCli([
    "play", "--pack", pack, "--goal", "apply the evidence review loop", "--mode", "apply", "--host", "codex",
  ]);
  const inspected = await invokeCli(["inspect", "--pack", pack, "--view", "coverage"]);

  assert.equal(validation.code, 0, validation.stderr);
  assert.equal(resumed.code, 0, resumed.stderr);
  assert.ok((resumed.json as { reused_batches: number }).reused_batches > 0);
  assert.deepEqual(second.spans.filter((span) => span.parent_span_id === undefined).map((span) => span.source_span_id), rootSpanIds);
  assert.deepEqual(second.windows.map((window) => window.window_id), firstWindowIds);
  const receiptIds = new Set(second.receipts.map((receipt) => receipt.receipt_id));
  for (const stage of pipeline.completed_stages) {
    const receiptId = pipeline.stage_receipt_ids[stage];
    assert.ok(receiptId, `completed stage ${stage} has no receipt pointer`);
    assert.ok(receiptIds.has(receiptId), `completed stage ${stage} points to a missing receipt`);
  }
  assert.equal((validation.json as ValidationResult).ok, true);
  assert.equal(played.code, 0, played.stderr);
  assert.equal((played.json as PlayPlan).mode, "apply");
  assert.ok((played.json as PlayPlan).selected_units.length > 0);
  assert.deepEqual(inspected.json, {
    source_span_count: 1,
    covered_span_count: 1,
    coverage_ratio: 1,
    uncovered_span_ids: [],
    unresolved_contradiction_ids: [],
    incomplete_procedure_ids: [],
  });
});

test("CLI rejects unknown commands with structured diagnostics on stderr", async () => {
  const result = await invokeCli(["unknown"]);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /UNKNOWN_COMMAND/);
  assert.equal(result.stdout, "");
});

test("CLI preserves excluded/reference sources but compiles only allowed inputs", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-cli-policy-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const compiledSource = join(directory, "compile.md");
  const referenceSource = join(directory, "reference.md");
  const excludedSource = join(directory, "excluded.md");
  const packPath = join(directory, "pack");
  await writeFile(compiledSource, "# Compile\n\nAllowed knowledge.", "utf8");
  await writeFile(referenceSource, "# Reference\n\nREFERENCE_ONLY_SENTINEL", "utf8");
  await writeFile(excludedSource, "# Excluded\n\nEXCLUDED_SENTINEL", "utf8");

  const ingest = await invokeCli([
    "ingest", "--pack", packPath,
    "--source", compiledSource,
    "--reference-source", referenceSource,
    "--exclude-source", excludedSource,
  ]);
  const build = await invokeCli(["build", "--pack", packPath, "--profile", "portable"]);
  const pack = await readPack(packPath);

  assert.equal(ingest.code, 0, ingest.stderr);
  assert.equal(build.code, 0, build.stderr);
  assert.deepEqual(pack.sources.map((source) => source.allowed_use), ["compile", "reference_only", "excluded"]);
  assert.ok(pack.knowledge_units.every((unit) => !/REFERENCE_ONLY_SENTINEL|EXCLUDED_SENTINEL/u.test(unit.statement)));
});

test("CLI re-ingest performs persisted incremental compilation and writes invalidation receipts", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-cli-incremental-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "corpus.md");
  const packPath = join(directory, "pack");
  const corpus = Array.from({ length: 20 }, (_, index) => [
    `## Section ${index.toString().padStart(2, "0")}`,
    "",
    `Procedure ${index.toString().padStart(2, "0")}`,
    `1. Inspect evidence ${index.toString().padStart(2, "0")}.`,
    `Stop: review ${index.toString().padStart(2, "0")} completes.`,
    "",
  ].join("\n")).join("");
  await writeFile(source, corpus, "utf8");
  assert.equal((await invokeCli(["ingest", "--pack", packPath, "--source", source])).code, 0);
  assert.equal((await invokeCli(["build", "--pack", packPath, "--profile", "portable"])).code, 0);
  const before = await readPack(packPath);
  const edited = corpus.replace("Inspect evidence 10", "Inspect evidence XX");
  assert.equal(edited.length, corpus.length);
  await writeFile(source, edited, "utf8");

  assert.equal((await invokeCli(["ingest", "--pack", packPath, "--source", source])).code, 0);
  const rebuilt = await invokeCli(["build", "--pack", packPath, "--profile", "portable"]);
  const after = await readPack(packPath);
  const invalidations = await readJson<Array<{ rebuild: string[] }>>(join(packPath, "state", "invalidations.json"));

  assert.equal(rebuilt.code, 0, rebuilt.stderr);
  const output = rebuilt.json as { metrics: { extracted_windows: number; reused_units: number; windows: number } };
  assert.ok(output.metrics.extracted_windows < output.metrics.windows);
  assert.ok(output.metrics.reused_units > 0);
  assert.ok(invalidations.length > 0);
  assert.ok(invalidations.at(-1)!.rebuild.length > 0);
  const beforeIds = new Set(before.knowledge_units.map((unit) => unit.unit_id));
  assert.ok(after.knowledge_units.filter((unit) => beforeIds.has(unit.unit_id)).length >= 19);
});

test("CLI imports an allowed Learn projection and preserves claim lineage end to end", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-cli-learn-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "material.md");
  const projection = join(directory, "projection.json");
  const packPath = join(directory, "pack");
  await writeFile(source, "Primary source material.\n", "utf8");
  await writeFile(projection, JSON.stringify({
    state: "verified",
    sources: [{ id: "learn:source:primary", path: source, evidence_status: "verified" }],
    claims: [{
      id: "learn:claim:review",
      source_ids: ["learn:source:primary"],
      text: "Verified review evidence supports the decision.",
      evidence_status: "verified",
    }],
  }), "utf8");

  const ingest = await invokeCli(["ingest", "--pack", packPath, "--learn-projection", projection]);
  const build = await invokeCli(["build", "--pack", packPath, "--profile", "learn"]);
  const pack = await readPack(packPath);

  assert.equal(ingest.code, 0, ingest.stderr);
  assert.equal(build.code, 0, build.stderr);
  assert.equal(pack.sources[0]?.external_id, "learn:source:primary");
  assert.equal(pack.sources[0]?.evidence_status, "verified");
  const claim = pack.knowledge_units.find((unit) => unit.external_ids?.includes("learn:claim:review"));
  assert.ok(claim);
  assert.equal(claim.truth_class, "external_verified");
  assert.ok(claim.evidence_refs.length > 0);
});
