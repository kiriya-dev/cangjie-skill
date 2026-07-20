import test from "node:test";
import assert from "node:assert/strict";

import { computeInvalidation } from "../src/compiler/invalidation.js";

test("a one-percent edit invalidates only its dependency closure", () => {
  const graph = {
    span_changed: ["window_changed"],
    window_changed: ["candidate_changed"],
    candidate_changed: ["play_changed"],
    span_unchanged: ["window_unchanged"],
    window_unchanged: ["play_unchanged"],
  };

  const result = computeInvalidation(graph, ["span_changed"]);

  assert.deepEqual(result.rebuild, ["candidate_changed", "play_changed", "span_changed", "window_changed"]);
  assert.deepEqual(result.reused, ["play_unchanged", "span_unchanged", "window_unchanged"]);
  assert.deepEqual(result.reasons.play_changed, ["candidate_changed"]);
});

test("invalidation handles cycles without rebuilding unrelated artifacts", () => {
  const result = computeInvalidation({ a: ["b"], b: ["a"], c: ["d"] }, ["a"]);
  assert.deepEqual(result.rebuild, ["a", "b"]);
  assert.deepEqual(result.reused, ["c", "d"]);
});
