import test from "node:test";
import assert from "node:assert/strict";

import { sha256, stableId } from "../src/domain/ids.js";
import { validatePack, validatePromotion } from "../src/domain/validation.js";
import {
  COMPILER_VERSION,
  SCHEMA_VERSION,
  type KnowledgeUnit,
  type PackData,
} from "../src/domain/types.js";

const SOURCE_PATH = "/fixture/review.md";
const SOURCE_TEXT = "Review evidence before publishing.";
const SOURCE_ID = stableId("source", { path: SOURCE_PATH, externalId: undefined });
const SOURCE_HASH = sha256(SOURCE_TEXT);
const TEXT_HASH = sha256(SOURCE_TEXT);
const SPAN_ID = stableId("span", { sourceId: SOURCE_ID, start: 0, end: SOURCE_TEXT.length, textHash: TEXT_HASH });
const WINDOW_ID = stableId("window", { fixture: "review" });
const UNIT_ID = stableId("unit", { fixture: "review" });
const COMPILE_RECEIPT_ID = stableId("receipt", { fixture: "compile" });
const VALIDATION_RECEIPT_ID = stableId("receipt", { fixture: "validation" });

function fixtureUnit(overrides: Partial<KnowledgeUnit> = {}): KnowledgeUnit {
  return {
    schema_version: SCHEMA_VERSION,
    unit_id: UNIT_ID,
    version: 1,
    kind: "procedure",
    status: "candidate",
    title: "Review loop",
    statement: "Review evidence before publishing.",
    normalized_statement: "review evidence before publishing",
    evidence_refs: [SPAN_ID],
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
    derived_from: [WINDOW_ID],
    supersedes: [],
    ...overrides,
  };
}

function fixturePack(playEvidence = [SPAN_ID]): PackData {
  const unit = fixtureUnit({ status: "active" });
  const sources: PackData["sources"] = [{
    schema_version: SCHEMA_VERSION,
    source_id: SOURCE_ID,
    source_hash: SOURCE_HASH,
    logical_name: "review.md",
    path: SOURCE_PATH,
    media_type: "text/markdown",
    language: "en",
    status: "supported",
    trust: "untrusted",
    allowed_use: "compile",
    characters: SOURCE_TEXT.length,
  }];
  return {
    manifest: {
      schema_version: SCHEMA_VERSION,
      compiler_version: COMPILER_VERSION,
      pack_id: stableId("pack", { fixture: true }),
      name: "fixture",
      source_set_hash: stableId("source_set", sources.map(({ source_id, source_hash, path, status, allowed_use }) => ({
        source_id,
        source_hash,
        path,
        status,
        allowed_use,
      }))),
      profile: "portable",
      state: "active",
      providers: [{ provider: "builtin-hybrid", version: "1", available: true }],
      degradation_flags: [],
      created_at: "2026-07-21T00:00:00.000Z",
      updated_at: "2026-07-21T00:00:00.000Z",
      last_validation_receipt_id: VALIDATION_RECEIPT_ID,
    },
    sources,
    spans: [{
      schema_version: SCHEMA_VERSION,
      source_span_id: SPAN_ID,
      source_id: SOURCE_ID,
      source_hash: SOURCE_HASH,
      locator: { source_path: SOURCE_PATH, heading_path: [], start: 0, end: SOURCE_TEXT.length },
      text: SOURCE_TEXT,
      text_hash: TEXT_HASH,
    }],
    windows: [{
      schema_version: SCHEMA_VERSION,
      window_id: WINDOW_ID,
      source_id: SOURCE_ID,
      span_ids: [SPAN_ID],
      heading_path: [],
      context_header: "Source: review.md | Section: root",
      text: SOURCE_TEXT,
      text_hash: TEXT_HASH,
      input_hash: stableId("input", { fixture: "review" }),
      batch_id: stableId("batch", { fixture: "review" }),
      ordinal: 0,
    }],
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
      compile_receipt_id: COMPILE_RECEIPT_ID,
    }],
    receipts: [{
      schema_version: SCHEMA_VERSION,
      receipt_id: COMPILE_RECEIPT_ID,
      type: "compile",
      stage: "compiled",
      input_ids: [unit.unit_id],
      input_hash: stableId("input", { fixture: "compile" }),
      output_ids: [unit.unit_id],
      output_hash: stableId("output", { fixture: "compile" }),
      config_hash: stableId("config", { fixture: "compile" }),
      provider_snapshots: [],
      degradation_flags: [],
      created_at: "2026-07-21T00:00:00.000Z",
      metrics: {},
      errors: [],
    }, {
      schema_version: SCHEMA_VERSION,
      receipt_id: VALIDATION_RECEIPT_ID,
      type: "validation",
      stage: "validated",
      input_ids: [unit.unit_id],
      input_hash: stableId("input", { fixture: "validate" }),
      output_ids: [],
      output_hash: stableId("output", { fixture: "validate" }),
      config_hash: stableId("config", { fixture: "validate" }),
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
  const result = validatePack(fixturePack([stableId("span", { missing: true })]));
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

test("rejects schema drift, malformed hashes, invalid locators, duplicate IDs, and orphan links", () => {
  const pack = fixturePack();
  (pack.manifest as unknown as Record<string, unknown>).created_at = "not-a-date";
  (pack.knowledge_units[0] as unknown as Record<string, unknown>).kind = "bogus";
  (pack.knowledge_units[0] as unknown as Record<string, unknown>).unexpected = true;
  pack.sources[0]!.source_hash = "short";
  pack.spans[0]!.text_hash = "short";
  pack.spans[0]!.locator.start = 40;
  pack.spans[0]!.locator.end = 2;
  pack.spans.push({ ...pack.spans[0]!, parent_span_id: stableId("span", { missing: true }) });

  const result = validatePack(pack);

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.code === "SCHEMA_INVALID"));
  assert.ok(result.errors.some((error) => error.code === "HASH_MISMATCH"));
  assert.ok(result.errors.some((error) => error.code === "LOCATOR_INVALID"));
  assert.ok(result.errors.some((error) => error.code === "DUPLICATE_ID"));
  assert.ok(result.errors.some((error) => error.code === "ORPHAN_SPAN_LINK"));
});
