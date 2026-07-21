import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { playViaClaudeCode } from "../src/adapters/claude-code.js";
import { playViaCodex } from "../src/adapters/codex.js";
import type { PlayPlan, PlayRequest } from "../src/domain/types.js";
import { readPack } from "../src/io/pack-store.js";
import { buildCliFixture, invokeCli } from "./cli-helpers.js";

function parityProjection(plan: PlayPlan): unknown {
  return {
    schema_version: plan.schema_version,
    mode: plan.mode,
    selected_units: plan.selected_units,
    evidence: plan.evidence,
    uncertainty: plan.uncertainty,
    degradation_flags: plan.degradation_flags,
    read_only: plan.read_only,
  };
}

test("Claude Code and Codex invoke identical pack semantics", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-parity-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const pack = await buildCliFixture(directory);
  const packData = await readPack(pack);
  const request: PlayRequest = { goal: "trace evidence review", mode: "trace", depth: 2, breadth: 4 };
  const directClaude = playViaClaudeCode(packData, request);
  const directCodex = playViaCodex(packData, request);
  const common = ["play", "--pack", pack, "--goal", "trace evidence review", "--mode", "trace", "--depth", "2", "--breadth", "4"];

  const claude = await invokeCli([...common, "--host", "claude-code"]);
  const codex = await invokeCli([...common, "--host", "codex"]);

  assert.equal(claude.code, 0, claude.stderr);
  assert.equal(codex.code, 0, codex.stderr);
  assert.equal((claude.json as PlayPlan).host_adapter, "claude-code:v1");
  assert.equal((codex.json as PlayPlan).host_adapter, "codex:v1");
  assert.equal(directClaude.host_adapter, "claude-code:v1");
  assert.equal(directCodex.host_adapter, "codex:v1");
  assert.deepEqual(parityProjection(directClaude), parityProjection(directCodex));
  assert.deepEqual(parityProjection(claude.json as PlayPlan), parityProjection(codex.json as PlayPlan));
});
