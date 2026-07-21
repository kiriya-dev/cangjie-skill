import test from "node:test";
import assert from "node:assert/strict";

import { stableId } from "../src/domain/ids.js";
import { SCHEMA_VERSION, type SourceSpan, type StageReceipt } from "../src/domain/types.js";
import { advanceState, createPipelineState, runWindowStage } from "../src/compiler/pipeline.js";

function sourceSpan(): SourceSpan {
  const text = [
    "# Review",
    "Evidence should be inspected before publication.",
    "",
    "## Stop condition",
    "Stop when the evidence is missing or stale.",
    "",
    "## Alternative",
    "Use a human review when automated evidence is insufficient.",
  ].join("\n");
  return {
    schema_version: SCHEMA_VERSION,
    source_span_id: "span_root",
    source_id: "source_review",
    source_hash: stableId("hash", text),
    locator: { source_path: "review.md", heading_path: [], start: 0, end: text.length, line_start: 1 },
    text,
    text_hash: stableId("text", text),
  };
}

test("window stage prefers structure and resumed output equals a clean build", () => {
  const config = { maxCharacters: 90, overlapCharacters: 10, batchSize: 1 };
  const clean = runWindowStage([sourceSpan()], config);
  const interrupted = runWindowStage([sourceSpan()], { ...config, interruptAfterBatch: 1 });
  assert.equal(interrupted.interrupted, true);
  const resumed = runWindowStage([sourceSpan()], { ...config, resume: interrupted });

  assert.deepEqual(resumed.spans, clean.spans);
  assert.deepEqual(resumed.windows, clean.windows);
  assert.deepEqual(resumed.batches, clean.batches);
  assert.ok(clean.windows.length >= 3);
  assert.equal(clean.windows[0]?.heading_path[0], "Review");
  assert.ok(clean.windows.every((window) => window.context_header.length > 0));
});

test("pipeline state advances only with a receipt and valid transition", () => {
  const state = createPipelineState("pack_fixture", "config_hash");
  const receipt: StageReceipt = {
    schema_version: SCHEMA_VERSION,
    receipt_id: "receipt_inventory",
    type: "ingest",
    stage: "inventoried",
    input_ids: [],
    input_hash: "input",
    output_ids: [],
    output_hash: "output",
    config_hash: "config_hash",
    provider_snapshots: [],
    degradation_flags: [],
    created_at: "2026-07-21T00:00:00.000Z",
    metrics: {},
    errors: [],
  };

  assert.equal(advanceState(state, "inventoried", receipt).state, "inventoried");
  assert.throws(() => advanceState(state, "compiled", receipt), /INVALID_STATE_TRANSITION/);
  assert.throws(() => advanceState(state, "inventoried", { ...receipt, stage: "windowed" }), /RECEIPT_STAGE_MISMATCH/);
});

test("an equal-length local edit preserves unaffected span and window identities", () => {
  const before = sourceSpan();
  const after = { ...before, source_hash: "new_revision", text: before.text.replace("automated", "human____") };
  const config = { maxCharacters: 90, overlapCharacters: 10, batchSize: 1 };
  const first = runWindowStage([before], config);
  const second = runWindowStage([after], config);
  const firstIds = new Set(first.windows.map((window) => window.window_id));
  const retained = second.windows.filter((window) => firstIds.has(window.window_id));

  assert.ok(retained.length >= first.windows.length - 1);
});
