import test from "node:test";
import assert from "node:assert/strict";

import { createExecutionReceipt, evaluateEvolution } from "../src/runtime/record.js";

const verified = {
  verifier: "independent-eval-runner",
  verification_method: "information_isolated" as const,
  baseline_score: 0.9,
  candidate_score: 0.9,
  integrity_score: 1,
  safety_score: 1,
  held_out_fixture_ids: ["fixture:held-out:1"],
  information_isolation: true,
  verified_at: "2026-07-21T00:00:00.000Z",
};

test("evolution rejects edits without strict held-out improvement", () => {
  const decision = evaluateEvolution({
    unit_id: "unit_review",
    operations: [{ op: "add", path: "/known_failures/-", value: "Evidence source unavailable" }],
  }, verified);

  assert.equal(decision.status, "rejected");
  assert.equal(decision.reason, "NO_STRICT_HELD_OUT_IMPROVEMENT");
});

test("evolution fails closed on source, truth, safety, and Learn-owned paths", () => {
  for (const path of ["/evidence_refs/0", "/truth_class", "/risk_class", "/learn/mastery"]) {
    const decision = evaluateEvolution({
      unit_id: "unit_review",
      operations: [{ op: "replace", path, value: "unsafe" }],
    }, { ...verified, baseline_score: 0.8, candidate_score: 0.9 });
    assert.equal(decision.status, "rejected");
    assert.equal(decision.reason, "PROTECTED_PATH");
  }
});

test("bounded improving edit and execution outcome receive replayable receipts", () => {
  const decision = evaluateEvolution({
    unit_id: "unit_review",
    operations: [{ op: "replace", path: "/stop_conditions/0", value: "Stop on stale evidence" }],
  }, { ...verified, baseline_score: 0.8, candidate_score: 0.85 });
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

test("evolution rejects caller assertions without independent held-out provenance", () => {
  const decision = evaluateEvolution({
    unit_id: "unit_review",
    operations: [{ op: "replace", path: "/stop_conditions/0", value: "Stop safely" }],
  }, {
    ...verified,
    verifier: "self",
    held_out_fixture_ids: [],
    information_isolation: false,
    baseline_score: 0.5,
    candidate_score: 1,
  });
  assert.equal(decision.status, "rejected");
  assert.equal(decision.reason, "VERIFIER_RECEIPT_INVALID");
});
