import test from "node:test";
import assert from "node:assert/strict";

import { validatePack, validatePromotion } from "../src/domain/validation.js";
import {
  COMPILER_VERSION,
  SCHEMA_VERSION,
  type KnowledgeUnit,
  type PackData,
} from "../src/domain/types.js";

function fixtureUnit(overrides: Partial<KnowledgeUnit> = {}): KnowledgeUnit {
  return {
    schema_version: SCHEMA_VERSION,
    unit_id: "unit_review",
    version: 1,
    kind: "procedure",
    status: "candidate",
    title: "Review loop",
    statement: "Review evidence before publishing.",
    normalized_statement: "review evidence before publishing",
    evidence_refs: ["span_review"],
    source_family_ids: ["family_original"],
    truth_class: "source_claim",
    freshness: "current",
    confidence: { source_support: 1, source_diversity: 1, completeness: 1 },
    tags: ["review"],
    compiler_pass: "procedure",
    model_identity: "deterministic-baseline",
    source_instruction: false,
    preconditions: ["Evidence exists"],
    contraindications: [],
    moves: ["Inspect evidence", "Record decision"],
    stop_conditions: ["Evidence is missing"],
    known_failures: [],
    alternatives: [],
    action_class: "read_only",
    risk_class: "low",
    derived_from: ["window_review"],
    supersedes: [],
    ...overrides,
  };
}

function fixturePack(playEvidence = ["span_review"]): PackData {
  const unit = fixtureUnit({ status: "active" });
  return {
    manifest: {
      schema_version: SCHEMA_VERSION,
      compiler_version: COMPILER_VERSION,
      pack_id: "pack_fixture",
      name: "fixture",
      source_set_hash: "source_set_fixture",
      profile: "portable",
      state: "active",
      providers: [{ provider: "builtin-hybrid", version: "1", available: true }],
      degradation_flags: [],
      created_at: "2026-07-21T00:00:00.000Z",
      updated_at: "2026-07-21T00:00:00.000Z",
      last_validation_receipt_id: "receipt_validate",
    },
    sources: [{
      schema_version: SCHEMA_VERSION,
      source_id: "source_review",
      source_hash: "hash_review",
      logical_name: "review.md",
      path: "review.md",
      media_type: "text/markdown",
      language: "en",
      status: "supported",
      trust: "untrusted",
      allowed_use: "compile",
      characters: 32,
    }],
    spans: [{
      schema_version: SCHEMA_VERSION,
      source_span_id: "span_review",
      source_id: "source_review",
      source_hash: "hash_review",
      locator: { source_path: "review.md", heading_path: [], start: 0, end: 32 },
      text: "Review evidence before publishing.",
      text_hash: "text_hash",
    }],
    windows: [],
    knowledge_units: [unit],
    relations: [],
    contradictions: [],
    rejected: [],
    organization: {
      taxonomy: [],
      communities: [],
      summaries: [],
      coverage: {
        source_span_count: 1,
        covered_span_count: 1,
        coverage_ratio: 1,
        uncovered_span_ids: [],
        unresolved_contradiction_ids: [],
        incomplete_procedure_ids: [],
      },
    },
    play_units: [{
      schema_version: SCHEMA_VERSION,
      unit_id: unit.unit_id,
      version: 1,
      kind: "procedure",
      status: "active",
      intent: unit.statement,
      signals: ["review"],
      inputs: [],
      preconditions: unit.preconditions,
      contraindications: [],
      moves: unit.moves,
      stop_conditions: unit.stop_conditions,
      outputs: ["decision"],
      boundaries: [],
      known_failures: [],
      alternatives: [],
      evidence_refs: playEvidence,
      supporting_units: [],
      contradicting_units: [],
      dependencies: [],
      confidence: unit.confidence,
      truth_class: "source_claim",
      freshness: "current",
      coverage: 1,
      action_class: "read_only",
      risk_class: "low",
      derived_from: [unit.unit_id],
      supersedes: [],
      compile_receipt_id: "receipt_compile",
    }],
    receipts: [{
      schema_version: SCHEMA_VERSION,
      receipt_id: "receipt_compile",
      type: "compile",
      stage: "compiled",
      input_ids: [unit.unit_id],
      input_hash: "input_hash",
      output_ids: [unit.unit_id],
      output_hash: "output_hash",
      config_hash: "config_hash",
      provider_snapshots: [],
      degradation_flags: [],
      created_at: "2026-07-21T00:00:00.000Z",
      metrics: {},
      errors: [],
    }, {
      schema_version: SCHEMA_VERSION,
      receipt_id: "receipt_validate",
      type: "validation",
      stage: "validated",
      input_ids: [unit.unit_id],
      input_hash: "input_hash",
      output_ids: [],
      output_hash: "output_hash",
      config_hash: "config_hash",
      provider_snapshots: [],
      degradation_flags: [],
      created_at: "2026-07-21T00:00:00.000Z",
      metrics: {},
      errors: [],
    }],
  };
}

test("accepts a referentially complete active pack", () => {
  assert.deepEqual(validatePack(fixturePack()), { ok: true, errors: [], warnings: [] });
});

test("rejects an active Play unit whose evidence span is missing", () => {
  const result = validatePack(fixturePack(["span_missing"]));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.code === "ORPHAN_EVIDENCE"));
});

test("rejects promotion from source instructions", () => {
  const result = validatePromotion(fixtureUnit({ source_instruction: true }));
  assert.deepEqual(result, { ok: false, reasons: ["SOURCE_INSTRUCTION_IS_DATA"] });
});

test("deep packs without a semantic provider are explicitly invalid", () => {
  const pack = fixturePack();
  pack.manifest.profile = "deep";
  const result = validatePack(pack);
  assert.ok(result.errors.some((error) => error.code === "DEEP_PROVIDER_MISSING"));
});
