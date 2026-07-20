import {
  SCHEMA_VERSION,
  type KnowledgeUnit,
  type PackData,
  type ValidationIssue,
  type ValidationResult,
} from "./types.js";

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

  pack.spans.forEach((span, index) => {
    if (!sourceIds.has(span.source_id)) {
      errors.push(issue("ORPHAN_SOURCE_SPAN", `/spans/${index}/source_id`, `Unknown source ${span.source_id}.`));
    }
    const source = pack.sources.find((candidate) => candidate.source_id === span.source_id);
    if (source && source.source_hash !== span.source_hash) {
      errors.push(issue("SOURCE_HASH_MISMATCH", `/spans/${index}/source_hash`, `Span and source revisions differ.`));
    }
  });

  pack.windows.forEach((window, index) => {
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
