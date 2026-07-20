import test from "node:test";
import assert from "node:assert/strict";

import { createExecutionReceipt, evaluateEvolution } from "../src/runtime/record.js";

test("evolution rejects edits without strict held-out improvement", () => {
  const decision = evaluateEvolution({
    unit_id: "unit_review",
    operations: [{ op: "add", path: "/known_failures/-", value: "Evidence source unavailable" }],
  }, { baseline: 0.9, candidate: 0.9, integrity: true, safety: true });

  assert.equal(decision.status, "rejected");
  assert.equal(decision.reason, "NO_STRICT_HELD_OUT_IMPROVEMENT");
});

test("evolution fails closed on source, truth, safety, and Learn-owned paths", () => {
  for (const path of ["/evidence_refs/0", "/truth_class", "/risk_class", "/learn/mastery"]) {
    const decision = evaluateEvolution({
      unit_id: "unit_review",
      operations: [{ op: "replace", path, value: "unsafe" }],
    }, { baseline: 0.8, candidate: 0.9, integrity: true, safety: true });
    assert.equal(decision.status, "rejected");
    assert.equal(decision.reason, "PROTECTED_PATH");
  }
});

test("bounded improving edit and execution outcome receive replayable receipts", () => {
  const decision = evaluateEvolution({
    unit_id: "unit_review",
    operations: [{ op: "replace", path: "/stop_conditions/0", value: "Stop on stale evidence" }],
  }, { baseline: 0.8, candidate: 0.85, integrity: true, safety: true });
  assert.equal(decision.status, "accepted");

  const receipt = createExecutionReceipt({
    host: "codex",
    play_receipt_id: "receipt_play",
    unit_ids: ["unit_review"],
    outcome: "success",
    observed_outputs: ["review decision"],
    errors: [],
  });
  assert.equal(receipt.type, "execution");
  assert.equal(receipt.metrics.success, 1);
  assert.match(receipt.receipt_id, /^receipt_/);
});
