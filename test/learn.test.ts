import test from "node:test";
import assert from "node:assert/strict";

import { importLearnProjection } from "../src/adapters/learn.js";

test("Learn import preserves IDs and evidence status", () => {
  const imported = importLearnProjection({
    state: "annotated",
    sources: [{
      id: "learn:source:1",
      path: "/materials/review.md",
      evidence_status: "verified",
    }],
    claims: [{ id: "learn:claim:1", source_ids: ["learn:source:1"], text: "Review evidence." }],
  });

  assert.deepEqual(imported.sources[0], {
    path: "/materials/review.md",
    external_id: "learn:source:1",
    evidence_status: "verified",
    trust: "learn_projection",
    allowed_use: "compile",
  });
  assert.equal(imported.claims[0]?.id, "learn:claim:1");
});

test("Learn import rejects learner-owned state recursively", () => {
  assert.throws(() => importLearnProjection({
    state: "annotated",
    sources: [],
    learner: { mastery: 0.8 },
  }), /LEARN_STATE_FORBIDDEN:mastery/);
});

test("Learn import requires annotated-or-better material state", () => {
  assert.throws(() => importLearnProjection({ state: "raw", sources: [] }), /LEARN_STATE_TOO_EARLY:raw/);
});
