import test from "node:test";
import assert from "node:assert/strict";

import { compileWindows } from "../src/compiler/compile.js";
import { computeInvalidation, type DependencyGraph } from "../src/compiler/invalidation.js";
import { runWindowStage } from "../src/compiler/pipeline.js";
import { sha256, stableId } from "../src/domain/ids.js";
import { SCHEMA_VERSION, type SourceSpan } from "../src/domain/types.js";
import { editCorpusOnePercent, generateMillionCharacterCorpus } from "../evals/generate-million.js";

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
