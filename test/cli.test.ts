import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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
