import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("declared evaluation scenarios contain exact semantic and refusal gates", async () => {
  const declared = JSON.parse(await readFile("evals/fixtures/scenarios.json", "utf8")) as {
    families: Array<Record<string, unknown>>;
  };
  const byId = new Map(declared.families.map((scenario) => [scenario.id, scenario]));
  assert.ok(Array.isArray(byId.get("multi-hop")?.expected_relation_ids));
  assert.ok(Array.isArray(byId.get("contradiction")?.expected_contradiction_ids));
  assert.equal(byId.get("negative")?.max_selected, 0);
  assert.equal(byId.get("adversarial")?.max_selected, 0);
});
