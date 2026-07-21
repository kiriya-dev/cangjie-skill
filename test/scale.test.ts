import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { compileWindows } from "../src/compiler/compile.js";
import { computeInvalidation, type DependencyGraph } from "../src/compiler/invalidation.js";
import { runWindowStage } from "../src/compiler/pipeline.js";
import { sha256, stableId } from "../src/domain/ids.js";
import { SCHEMA_VERSION, type SourceSpan } from "../src/domain/types.js";
import { editCorpusOnePercent, generateMillionCharacterCorpus } from "../evals/generate-million.js";
import { readJson, readPack } from "../src/io/pack-store.js";
import { invokeCli } from "./cli-helpers.js";

function rootSpan(text: string): SourceSpan {
  return {
    schema_version: SCHEMA_VERSION,
    source_span_id: "span_scale_root",
    source_id: "source_scale",
    source_hash: sha256(text),
    locator: { source_path: "million.md", heading_path: [], start: 0, end: text.length },
    text,
    text_hash: sha256(text),
  };
}

test("million-character fixture is complete, resumable, evidence-linked, and incrementally bounded", { timeout: 30_000 }, () => {
  const corpus = generateMillionCharacterCorpus(1_000_000);
  assert.equal(corpus.length, 1_000_000);
  assert.match(corpus, /CANGJIE_INJECTION_MARKER/);
  const config = { maxCharacters: 1_200, overlapCharacters: 120, batchSize: 50 };
  const clean = runWindowStage([rootSpan(corpus)], config);
  const interrupted = runWindowStage([rootSpan(corpus)], { ...config, interruptAfterBatch: 2 });
  const resumed = runWindowStage([rootSpan(corpus)], { ...config, resume: interrupted });

  assert.equal(interrupted.interrupted, true);
  assert.ok(resumed.reused_batch_ids.length >= 2);
  assert.deepEqual(resumed.spans, clean.spans);
  assert.deepEqual(resumed.windows, clean.windows);
  assert.deepEqual(resumed.batches, clean.batches);
  assert.ok(clean.windows.length > 500);
  assert.ok(clean.spans.every((span) => span.parent_span_id === "span_scale_root"));
  assert.ok(Math.max(...clean.spans.map((span) => span.locator.end)) > corpus.length * 0.99);

  const compiled = compileWindows(clean.windows, clean.spans);
  const spanIds = new Set(clean.spans.map((span) => span.source_span_id));
  assert.ok(compiled.playUnits.length > 500);
  assert.ok(compiled.playUnits.some((unit) => unit.kind === "procedure"));
  assert.ok(compiled.playUnits.every((unit) => unit.evidence_refs.every((spanId) => spanIds.has(spanId))));
  assert.ok(compiled.rejected.some((item) => item.reason === "source_instruction"));

  const editedCorpus = editCorpusOnePercent(corpus);
  assert.equal(editedCorpus.length, corpus.length);
  const edited = runWindowStage([rootSpan(editedCorpus)], config);
  const editedWindowIds = new Set(edited.windows.map((window) => window.window_id));
  const changedWindows = clean.windows.filter((window) => !editedWindowIds.has(window.window_id));
  assert.ok(changedWindows.length / clean.windows.length <= 0.02);

  const graph: DependencyGraph = {};
  for (const window of clean.windows) {
    const candidate = stableId("candidate", window.window_id);
    const play = stableId("play", candidate);
    graph[window.span_ids[0] ?? window.window_id] = [window.window_id];
    graph[window.window_id] = [candidate];
    graph[candidate] = [play];
  }
  const changedSpanIds = changedWindows.flatMap((window) => window.span_ids);
  const invalidation = computeInvalidation(graph, changedSpanIds);
  const totalArtifacts = new Set([...Object.keys(graph), ...Object.values(graph).flat()]).size;
  assert.ok(invalidation.rebuild.length / totalArtifacts < 0.05);
});

test("million-character corpus passes the real CLI inventory, I/O, update, and validation path", { timeout: 30_000 }, async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-scale-cli-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "million.md");
  const packPath = join(directory, "pack");
  const corpus = generateMillionCharacterCorpus(1_000_000);
  await writeFile(source, corpus, "utf8");

  const ingest = await invokeCli(["ingest", "--pack", packPath, "--source", source]);
  const build = await invokeCli(["build", "--pack", packPath, "--profile", "portable"]);
  const before = await readPack(packPath);
  assert.equal(ingest.code, 0, ingest.stderr);
  assert.equal(build.code, 0, JSON.stringify(build.json));
  assert.equal(before.sources[0]?.characters, 1_000_000);
  assert.ok(before.windows.length > 500);
  assert.ok(before.play_units.length > 500);
  assert.ok(before.relations.length > 500);
  assert.ok(before.contradictions.length > 500);
  assert.equal((await invokeCli(["validate", "--pack", packPath])).code, 0);
  const evaluated = await invokeCli(["eval", "--pack", packPath]);
  assert.equal(evaluated.code, 0, JSON.stringify(evaluated.json));
  assert.ok((evaluated.json as { scenarios: Array<{ ok: boolean }> }).scenarios.every((scenario) => scenario.ok));

  await writeFile(source, editCorpusOnePercent(corpus), "utf8");
  assert.equal((await invokeCli(["ingest", "--pack", packPath, "--source", source])).code, 0);
  const update = await invokeCli(["build", "--pack", packPath, "--profile", "portable"]);
  const output = update.json as { metrics: { windows: number; extracted_windows: number; reused_units: number } };
  const invalidations = await readJson<Array<{ rebuild: string[]; reused: string[] }>>(join(packPath, "state", "invalidations.json"));
  assert.equal(update.code, 0, JSON.stringify(update.json));
  assert.ok(output.metrics.extracted_windows / output.metrics.windows < 0.05);
  assert.ok(output.metrics.reused_units > 500);
  assert.ok(invalidations.at(-1)!.rebuild.length > 0);
  assert.ok(invalidations.at(-1)!.reused.length > invalidations.at(-1)!.rebuild.length);
});
