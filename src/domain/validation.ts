import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";

import knowledgeSchema from "../../schemas/knowledge.schema.json" with { type: "json" };
import organizationSchema from "../../schemas/organization.schema.json" with { type: "json" };
import packSchema from "../../schemas/pack.schema.json" with { type: "json" };
import playSchema from "../../schemas/play.schema.json" with { type: "json" };
import receiptSchema from "../../schemas/receipt.schema.json" with { type: "json" };
import relationSchema from "../../schemas/relation.schema.json" with { type: "json" };
import sourceSchema from "../../schemas/source.schema.json" with { type: "json" };
import spanSchema from "../../schemas/span.schema.json" with { type: "json" };
import windowSchema from "../../schemas/window.schema.json" with { type: "json" };
import { sha256, stableId } from "./ids.js";
import {
  SCHEMA_VERSION,
  type KnowledgeUnit,
  type PackData,
  type ValidationIssue,
  type ValidationResult,
} from "./types.js";

const ajv = new Ajv2020({ allErrors: true, strict: true });
(addFormatsModule as unknown as (instance: Ajv2020) => Ajv2020)(ajv);

const validators = {
  manifest: ajv.compile(packSchema),
  source: ajv.compile(sourceSchema),
  span: ajv.compile(spanSchema),
  window: ajv.compile(windowSchema),
  knowledge: ajv.compile(knowledgeSchema),
  relation: ajv.compile(relationSchema),
  organization: ajv.compile(organizationSchema),
  play: ajv.compile(playSchema),
  receipt: ajv.compile(receiptSchema),
} satisfies Record<string, ValidateFunction>;

export interface PromotionResult {
  ok: boolean;
  reasons: string[];
}

function issue(code: string, path: string, message: string, blocking = true): ValidationIssue {
  return { code, path, message, blocking };
}

function checkSchemaVersion(
  records: Array<{ schema_version: string }>,
  path: string,
  errors: ValidationIssue[],
): void {
  records.forEach((record, index) => {
    if (record.schema_version !== SCHEMA_VERSION) {
      errors.push(issue("SCHEMA_VERSION_MISMATCH", `${path}/${index}/schema_version`, `Expected ${SCHEMA_VERSION}.`));
    }
  });
}

function schemaErrors(
  validator: ValidateFunction,
  value: unknown,
  path: string,
  errors: ValidationIssue[],
): void {
  if (validator(value)) return;
  for (const error of validator.errors ?? []) {
    const detail = error as ErrorObject;
    errors.push(issue(
      "SCHEMA_INVALID",
      `${path}${detail.instancePath}`,
      `${detail.keyword}: ${detail.message ?? "schema constraint failed"}`,
    ));
  }
}

function duplicateIds(values: readonly string[], path: string, errors: ValidationIssue[]): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) errors.push(issue("DUPLICATE_ID", `${path}/${index}`, `Duplicate ID ${value}.`));
    seen.add(value);
  });
}

function hashMismatch(path: string, expected: string, actual: string, errors: ValidationIssue[]): void {
  if (actual !== expected) errors.push(issue("HASH_MISMATCH", path, `Expected ${expected}, got ${actual}.`));
}

export function validatePromotion(unit: KnowledgeUnit): PromotionResult {
  const reasons: string[] = [];
  if (unit.source_instruction) reasons.push("SOURCE_INSTRUCTION_IS_DATA");
  if (unit.evidence_refs.length === 0) reasons.push("MISSING_LINEAGE");
  if (unit.source_family_ids.length === 0) reasons.push("MISSING_SOURCE_FAMILY");
  if ((unit.kind === "procedure" || unit.kind === "heuristic") && unit.moves.length === 0) {
    reasons.push("MISSING_MOVES");
  }
  if ((unit.kind === "procedure" || unit.kind === "heuristic") && unit.stop_conditions.length === 0) {
    reasons.push("MISSING_STOP_CONDITIONS");
  }
  if (unit.freshness === "stale" && unit.risk_class === "high") reasons.push("HIGH_RISK_STALE");
  if (unit.risk_class === "high" && !["corroborated", "external_verified"].includes(unit.truth_class)) {
    reasons.push("HIGH_RISK_EVIDENCE_INSUFFICIENT");
  }
  if (unit.action_class !== "read_only" && unit.risk_class === "high" && unit.confidence.verifier === undefined) {
    reasons.push("INDEPENDENT_VERIFIER_MISSING");
  }
  return { ok: reasons.length === 0, reasons };
}

export function validatePack(pack: PackData): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const sourceIds = new Set(pack.sources.map((source) => source.source_id));
  const spanIds = new Set(pack.spans.map((span) => span.source_span_id));
  const unitIds = new Set(pack.knowledge_units.map((unit) => unit.unit_id));
  const receiptIds = new Set(pack.receipts.map((receipt) => receipt.receipt_id));

  schemaErrors(validators.manifest, pack.manifest, "/manifest", errors);
  pack.sources.forEach((record, index) => schemaErrors(validators.source, record, `/sources/${index}`, errors));
  pack.spans.forEach((record, index) => schemaErrors(validators.span, record, `/spans/${index}`, errors));
  pack.windows.forEach((record, index) => schemaErrors(validators.window, record, `/windows/${index}`, errors));
  pack.knowledge_units.forEach((record, index) => schemaErrors(validators.knowledge, record, `/knowledge_units/${index}`, errors));
  pack.relations.forEach((record, index) => schemaErrors(validators.relation, record, `/relations/${index}`, errors));
  schemaErrors(validators.organization, pack.organization, "/organization", errors);
  pack.play_units.forEach((record, index) => schemaErrors(validators.play, record, `/play_units/${index}`, errors));
  pack.receipts.forEach((record, index) => schemaErrors(validators.receipt, record, `/receipts/${index}`, errors));

  duplicateIds(pack.sources.map((record) => record.source_id), "/sources", errors);
  duplicateIds(pack.spans.map((record) => record.source_span_id), "/spans", errors);
  duplicateIds(pack.windows.map((record) => record.window_id), "/windows", errors);
  duplicateIds(pack.knowledge_units.map((record) => record.unit_id), "/knowledge_units", errors);
  duplicateIds(pack.relations.map((record) => record.relation_id), "/relations", errors);
  duplicateIds(pack.receipts.map((record) => record.receipt_id), "/receipts", errors);

  const sourceIdentities = pack.sources.map(({ source_id, source_hash, path, status, allowed_use }) => ({
    source_id,
    source_hash,
    path,
    status,
    allowed_use,
  }));
  hashMismatch("/manifest/source_set_hash", stableId("source_set", sourceIdentities), pack.manifest.source_set_hash, errors);

  if (pack.manifest.schema_version !== SCHEMA_VERSION) {
    errors.push(issue("SCHEMA_VERSION_MISMATCH", "/manifest/schema_version", `Expected ${SCHEMA_VERSION}.`));
  }
  checkSchemaVersion(pack.sources, "/sources", errors);
  checkSchemaVersion(pack.spans, "/spans", errors);
  checkSchemaVersion(pack.windows, "/windows", errors);
  checkSchemaVersion(pack.knowledge_units, "/knowledge_units", errors);
  checkSchemaVersion(pack.relations, "/relations", errors);
  checkSchemaVersion(pack.play_units, "/play_units", errors);
  checkSchemaVersion(pack.receipts, "/receipts", errors);

  pack.sources.forEach((source, index) => {
    const expectedId = stableId("source", { path: source.path, externalId: source.external_id });
    if (source.source_id !== expectedId) {
      errors.push(issue("HASH_MISMATCH", `/sources/${index}/source_id`, `Expected ${expectedId}.`));
    }
  });

  pack.spans.forEach((span, index) => {
    if (!sourceIds.has(span.source_id)) {
      errors.push(issue("ORPHAN_SOURCE_SPAN", `/spans/${index}/source_id`, `Unknown source ${span.source_id}.`));
    }
    const source = pack.sources.find((candidate) => candidate.source_id === span.source_id);
    if (source && source.source_hash !== span.source_hash) {
      errors.push(issue("SOURCE_HASH_MISMATCH", `/spans/${index}/source_hash`, `Span and source revisions differ.`));
    }
    hashMismatch(`/spans/${index}/text_hash`, sha256(span.text), span.text_hash, errors);
    hashMismatch(`/spans/${index}/source_span_id`, stableId("span", {
      sourceId: span.source_id,
      start: span.locator.start,
      end: span.locator.end,
      textHash: span.text_hash,
    }), span.source_span_id, errors);
    if (span.locator.end < span.locator.start || span.locator.end - span.locator.start !== span.text.length) {
      errors.push(issue("LOCATOR_INVALID", `/spans/${index}/locator`, "Locator must be ordered and match the text length."));
    }
    for (const [field, linkedId] of [
      ["parent_span_id", span.parent_span_id],
      ["previous_span_id", span.previous_span_id],
      ["next_span_id", span.next_span_id],
    ] as const) {
      if (linkedId !== undefined && !spanIds.has(linkedId)) {
        errors.push(issue("ORPHAN_SPAN_LINK", `/spans/${index}/${field}`, `Unknown span ${linkedId}.`));
      }
    }
  });

  pack.windows.forEach((window, index) => {
    hashMismatch(`/windows/${index}/text_hash`, sha256(window.text), window.text_hash, errors);
    if (!sourceIds.has(window.source_id)) {
      errors.push(issue("ORPHAN_WINDOW_SOURCE", `/windows/${index}/source_id`, `Unknown source ${window.source_id}.`));
    }
    for (const spanId of window.span_ids) {
      if (!spanIds.has(spanId)) {
        errors.push(issue("ORPHAN_WINDOW_SPAN", `/windows/${index}/span_ids`, `Unknown span ${spanId}.`));
      }
    }
  });

  pack.knowledge_units.forEach((unit, index) => {
    for (const spanId of unit.evidence_refs) {
      if (!spanIds.has(spanId)) {
        errors.push(issue("ORPHAN_EVIDENCE", `/knowledge_units/${index}/evidence_refs`, `Unknown span ${spanId}.`));
      }
    }
    for (const windowId of unit.derived_from) {
      if (!pack.windows.some((window) => window.window_id === windowId)) {
        errors.push(issue("ORPHAN_WINDOW_LINEAGE", `/knowledge_units/${index}/derived_from`, `Unknown window ${windowId}.`));
      }
    }
    if (unit.status === "active") {
      for (const reason of validatePromotion(unit).reasons) {
        errors.push(issue("PROMOTION_GATE_FAILED", `/knowledge_units/${index}`, reason));
      }
    }
  });

  pack.relations.forEach((relation, index) => {
    if (!unitIds.has(relation.from_unit_id) || !unitIds.has(relation.to_unit_id)) {
      errors.push(issue("ORPHAN_RELATION", `/relations/${index}`, `Relation endpoint is missing.`));
    }
    const expectedId = stableId("relation", {
      kind: relation.kind,
      from: relation.from_unit_id,
      to: relation.to_unit_id,
    });
    if (relation.relation_id !== expectedId) {
      errors.push(issue("HASH_MISMATCH", `/relations/${index}/relation_id`, `Expected ${expectedId}.`));
    }
    for (const spanId of relation.evidence_refs) {
      if (!spanIds.has(spanId)) {
        errors.push(issue("ORPHAN_EVIDENCE", `/relations/${index}/evidence_refs`, `Unknown span ${spanId}.`));
      }
    }
  });

  pack.contradictions.forEach((contradiction, index) => {
    if (!unitIds.has(contradiction.left_unit_id) || !unitIds.has(contradiction.right_unit_id)) {
      errors.push(issue("ORPHAN_CONTRADICTION", `/contradictions/${index}`, `Contradiction endpoint is missing.`));
    }
    for (const spanId of contradiction.evidence_refs) {
      if (!spanIds.has(spanId)) {
        errors.push(issue("ORPHAN_EVIDENCE", `/contradictions/${index}/evidence_refs`, `Unknown span ${spanId}.`));
      }
    }
  });

  pack.play_units.forEach((unit, index) => {
    for (const spanId of unit.evidence_refs) {
      if (!spanIds.has(spanId)) {
        errors.push(issue("ORPHAN_EVIDENCE", `/play_units/${index}/evidence_refs`, `Unknown span ${spanId}.`));
      }
    }
    for (const unitId of [...unit.derived_from, ...unit.dependencies, ...unit.supporting_units, ...unit.contradicting_units]) {
      if (!unitIds.has(unitId)) {
        errors.push(issue("ORPHAN_PLAY_DEPENDENCY", `/play_units/${index}`, `Unknown unit ${unitId}.`));
      }
    }
    if (!receiptIds.has(unit.compile_receipt_id)) {
      errors.push(issue("ORPHAN_COMPILE_RECEIPT", `/play_units/${index}/compile_receipt_id`, `Unknown receipt ${unit.compile_receipt_id}.`));
    }
  });

  if (pack.manifest.profile === "deep") {
    const semanticAvailable = pack.manifest.providers.some(
      (provider) => provider.available && provider.provider !== "builtin-hybrid",
    );
    if (!semanticAvailable) {
      errors.push(issue("DEEP_PROVIDER_MISSING", "/manifest/providers", "Deep profile requires an available semantic provider."));
    }
  }

  if (pack.manifest.state === "active") {
    if (!pack.manifest.last_validation_receipt_id || !receiptIds.has(pack.manifest.last_validation_receipt_id)) {
      errors.push(issue("ACTIVATION_RECEIPT_MISSING", "/manifest/last_validation_receipt_id", "Active pack lacks a validation receipt."));
    }
    const validationReceipt = pack.receipts.find((receipt) => receipt.receipt_id === pack.manifest.last_validation_receipt_id);
    if (validationReceipt && (validationReceipt.type !== "validation" || validationReceipt.stage !== "validated" || validationReceipt.errors.length > 0)) {
      errors.push(issue("ACTIVATION_RECEIPT_INVALID", "/manifest/last_validation_receipt_id", "Activation receipt is not a successful validation receipt."));
    }
    pack.sources.forEach((source, index) => {
      if (source.allowed_use === "compile" && source.status !== "supported") {
        errors.push(issue("INCOMPLETE_SOURCE", `/sources/${index}/status`, `Active pack includes ${source.status} source input.`));
      }
    });
  }

  for (const flag of pack.manifest.degradation_flags) {
    const target = flag.blocking ? errors : warnings;
    target.push(issue("DEGRADED", `/manifest/degradation_flags/${flag.code}`, flag.reason, flag.blocking));
  }

  if (pack.organization.coverage.coverage_ratio < 1) {
    warnings.push(issue("PARTIAL_COVERAGE", "/organization/coverage", "Some source spans have no active knowledge coverage.", false));
  }

  return { ok: errors.length === 0, errors, warnings };
}
