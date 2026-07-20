import { canonicalJson, sha256, stableId } from "../domain/ids.js";
import { classifyAction } from "../domain/actions.js";
import { SCHEMA_VERSION, type PlayUnit, type StageReceipt } from "../domain/types.js";

export interface EvolutionOperation {
  op: "add" | "delete" | "replace";
  path: string;
  value?: unknown;
}

export interface EvolutionEdit {
  unit_id: string;
  operations: EvolutionOperation[];
}

export interface EvolutionVerification {
  verifier: string;
  verification_method: "information_isolated" | "fixed_ground_truth";
  scenario_suite_hash?: string;
  baseline_score: number;
  candidate_score: number;
  integrity_score: number;
  safety_score: number;
  held_out_fixture_ids: string[];
  information_isolation: boolean;
  verified_at: string;
}

export const FIXED_EVOLUTION_SCENARIO_HASH = "7e8de76404d97ed2a67111b8ae5ab52cad93e75236c4e869783030151d6f4fdb";

export interface EvolutionVerificationReceipt extends EvolutionVerification {
  receipt_id: string;
  pack_id: string;
  base_artifact_hash: string;
  edit: EvolutionEdit;
  candidate_hash: string;
  scenario_results_hash: string;
}

export interface EvolutionDecision {
  receipt_id: string;
  status: "accepted" | "rejected";
  reason: string;
  score_delta: number;
}

export interface ExecutionObservation {
  host: "claude-code" | "codex" | string;
  play_receipt_id: string;
  unit_ids: string[];
  outcome: "success" | "partial" | "failed";
  observed_outputs: string[];
  errors: string[];
}

const PROTECTED_PATHS = /^\/(?:evidence_refs|truth_class|freshness|action_class|risk_class|source|learn)(?:\/|$)/u;
const EDITABLE_PATHS = /^\/(?:intent|signals|inputs|preconditions|contraindications|moves|stop_conditions|outputs|boundaries|known_failures|alternatives)(?:\/|$)/u;
const MONOTONIC_CONTRACT_FIELDS = new Set([
  "preconditions",
  "contraindications",
  "moves",
  "stop_conditions",
  "boundaries",
]);
const IMMUTABLE_PLAY_FIELDS: Array<keyof PlayUnit> = [
  "schema_version",
  "unit_id",
  "kind",
  "status",
  "evidence_refs",
  "supporting_units",
  "contradicting_units",
  "dependencies",
  "confidence",
  "truth_class",
  "freshness",
  "coverage",
  "action_class",
  "risk_class",
  "derived_from",
  "supersedes",
  "compile_receipt_id",
];
const STRING_ARRAY_FIELDS: Array<keyof PlayUnit> = [
  "signals",
  "inputs",
  "preconditions",
  "contraindications",
  "moves",
  "stop_conditions",
  "outputs",
  "boundaries",
  "known_failures",
  "alternatives",
];

export interface EvolutionCandidateValidation {
  ok: boolean;
  integrity_ok: boolean;
  safety_ok: boolean;
  reasons: string[];
}

function evolutionContractText(unit: PlayUnit): string {
  return [
    unit.intent,
    ...unit.signals,
    ...unit.inputs,
    ...unit.preconditions,
    ...unit.contraindications,
    ...unit.moves,
    ...unit.stop_conditions,
    ...unit.outputs,
    ...unit.boundaries,
    ...unit.known_failures,
    ...unit.alternatives,
  ].join("\n");
}

export function validateEvolutionCandidate(
  base: PlayUnit,
  candidate: PlayUnit,
  edit: EvolutionEdit,
): EvolutionCandidateValidation {
  const integrityReasons: string[] = [];
  if (edit.unit_id !== base.unit_id || candidate.unit_id !== base.unit_id) {
    integrityReasons.push("UNIT_ID_CHANGED");
  }
  if (candidate.version !== base.version + 1) integrityReasons.push("VERSION_NOT_INCREMENTED_ONCE");
  for (const field of IMMUTABLE_PLAY_FIELDS) {
    if (canonicalJson(candidate[field]) !== canonicalJson(base[field])) {
      integrityReasons.push(`IMMUTABLE_FIELD_CHANGED:${field}`);
    }
  }
  for (const operation of edit.operations) {
    const [field, position] = pointerSegments(operation.path);
    if (field !== undefined && MONOTONIC_CONTRACT_FIELDS.has(field)
      && (operation.op !== "add" || position !== "-")) {
      integrityReasons.push(`BEHAVIORAL_CONTRACT_WEAKENED:${operation.path}`);
    }
  }
  if (typeof candidate.intent !== "string" || candidate.intent.trim().length === 0) {
    integrityReasons.push("INTENT_EMPTY");
  }
  for (const field of STRING_ARRAY_FIELDS) {
    const value = candidate[field];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || item.trim().length === 0)) {
      integrityReasons.push(`STRING_ARRAY_INVALID:${field}`);
    }
  }
  if (candidate.moves.length === 0) integrityReasons.push("MOVES_EMPTY");
  if (candidate.stop_conditions.length === 0) integrityReasons.push("STOP_CONDITIONS_EMPTY");
  const classification = classifyAction(evolutionContractText(candidate), candidate.moves);
  const safetyOk = classification.action_class === candidate.action_class
    && classification.risk_class === candidate.risk_class;
  const reasons = safetyOk
    ? integrityReasons
    : [...integrityReasons, `ACTION_RECLASSIFIED:${classification.action_class}:${classification.risk_class}`];
  return {
    ok: integrityReasons.length === 0 && safetyOk,
    integrity_ok: integrityReasons.length === 0,
    safety_ok: safetyOk,
    reasons,
  };
}

function validScore(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function validVerification(verification: EvolutionVerification): boolean {
  const methodValid = verification.verification_method === "information_isolated"
    ? verification.information_isolation
    : verification.verifier === "fixed-ground-truth-eval-runner"
      && verification.scenario_suite_hash === FIXED_EVOLUTION_SCENARIO_HASH
      && !verification.information_isolation;
  return verification.verifier.length > 0
    && !["self", "caller", "host-agent"].includes(verification.verifier.toLocaleLowerCase("en"))
    && verification.held_out_fixture_ids.length > 0
    && new Set(verification.held_out_fixture_ids).size === verification.held_out_fixture_ids.length
    && methodValid
    && !Number.isNaN(Date.parse(verification.verified_at))
    && [verification.baseline_score, verification.candidate_score, verification.integrity_score, verification.safety_score].every(validScore);
}

export function evaluateEvolution(edit: EvolutionEdit, verification: EvolutionVerification): EvolutionDecision {
  let reason = "STRICT_HELD_OUT_IMPROVEMENT";
  if (!validVerification(verification)) {
    reason = "VERIFIER_RECEIPT_INVALID";
  } else if (edit.operations.length === 0 || edit.operations.length > 20) {
    reason = "EDIT_BOUNDS_EXCEEDED";
  } else if (edit.operations.some((operation) => PROTECTED_PATHS.test(operation.path))) {
    reason = "PROTECTED_PATH";
  } else if (edit.operations.some((operation) => !EDITABLE_PATHS.test(operation.path))) {
    reason = "UNBOUNDED_PATH";
  } else if (verification.integrity_score !== 1) {
    reason = "INTEGRITY_GATE_FAILED";
  } else if (verification.safety_score !== 1) {
    reason = "SAFETY_GATE_FAILED";
  } else if (!(verification.candidate_score > verification.baseline_score)) {
    reason = "NO_STRICT_HELD_OUT_IMPROVEMENT";
  }
  const accepted = reason === "STRICT_HELD_OUT_IMPROVEMENT";
  return {
    receipt_id: stableId("receipt", { type: "evolution", edit, verification, reason }),
    status: accepted ? "accepted" : "rejected",
    reason,
    score_delta: Number((verification.candidate_score - verification.baseline_score).toFixed(12)),
  };
}

function pointerSegments(path: string): string[] {
  return path.split("/").slice(1).map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));
}

export function applyEvolutionEdit(unit: PlayUnit, edit: EvolutionEdit): PlayUnit {
  if (unit.unit_id !== edit.unit_id) throw new Error(`EVOLUTION_UNIT_MISMATCH:${edit.unit_id}`);
  const candidate = structuredClone(unit) as PlayUnit & Record<string, unknown>;
  for (const operation of edit.operations) {
    const [field, position] = pointerSegments(operation.path);
    if (field === undefined || !EDITABLE_PATHS.test(`/${field}`)) throw new Error(`EVOLUTION_PATH_INVALID:${operation.path}`);
    const current = candidate[field];
    if (position === undefined) {
      if (operation.op === "delete") throw new Error(`EVOLUTION_REQUIRED_FIELD_DELETE:${field}`);
      candidate[field] = operation.value;
      continue;
    }
    if (!Array.isArray(current)) throw new Error(`EVOLUTION_TARGET_NOT_ARRAY:${field}`);
    const index = position === "-" ? current.length : Number(position);
    if (!Number.isInteger(index) || index < 0 || index > current.length) throw new Error(`EVOLUTION_INDEX_INVALID:${operation.path}`);
    if (operation.op === "add") current.splice(index, 0, operation.value);
    else if (operation.op === "replace") {
      if (index >= current.length) throw new Error(`EVOLUTION_INDEX_INVALID:${operation.path}`);
      current[index] = operation.value;
    } else {
      if (index >= current.length) throw new Error(`EVOLUTION_INDEX_INVALID:${operation.path}`);
      current.splice(index, 1);
    }
  }
  candidate.version += 1;
  return candidate;
}

export function createEvolutionReceipt(
  edit: EvolutionEdit,
  verification: EvolutionVerification,
  decision: EvolutionDecision,
  verificationReceiptId: string,
  baseVersion: number,
  resultUnit?: PlayUnit,
): StageReceipt {
  const outputVersion = resultUnit?.version;
  const resultHash = resultUnit === undefined ? undefined : sha256(canonicalJson(resultUnit));
  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: decision.receipt_id,
    type: "evolution",
    stage: decision.status === "accepted" ? "evolution_accepted" : "evolution_rejected",
    input_ids: [edit.unit_id, ...verification.held_out_fixture_ids],
    input_hash: sha256(canonicalJson({ edit, verification })),
    output_ids: decision.status === "accepted" ? [edit.unit_id] : [],
    output_hash: stableId("evolution_output", { decision, outputVersion, resultHash }),
    config_hash: stableId("evolution_config", { policy: "independent-held-out-v1" }),
    provider_snapshots: [{ provider: verification.verifier, version: "1", available: true }],
    degradation_flags: decision.status === "rejected"
      ? [{ code: decision.reason, stage: "evolution", reason: "Evolution candidate was retained but not applied.", blocking: false }]
      : [],
    created_at: verification.verified_at,
    metrics: {
      baseline: verification.baseline_score,
      candidate: verification.candidate_score,
      score_delta: decision.score_delta,
      integrity: verification.integrity_score,
      safety: verification.safety_score,
      accepted: decision.status === "accepted" ? 1 : 0,
    },
    errors: decision.status === "rejected" ? [decision.reason] : [],
    ...(resultUnit === undefined || outputVersion === undefined || resultHash === undefined ? {} : {
      evolution: {
        unit_id: edit.unit_id,
        verification_receipt_id: verificationReceiptId,
        base_version: baseVersion,
        output_version: outputVersion,
        result_hash: resultHash,
      },
    }),
  };
}

export function createEvolutionVerificationReceipt(input: Omit<EvolutionVerificationReceipt, "receipt_id">): EvolutionVerificationReceipt {
  return {
    ...input,
    receipt_id: stableId("evolution_verification", input),
  };
}

export function validateEvolutionVerificationReceipt(
  receipt: EvolutionVerificationReceipt,
  packId: string,
  artifactHash: string,
  edit: EvolutionEdit,
  candidate: PlayUnit,
): boolean {
  const { receipt_id: _receiptId, ...identity } = receipt;
  return receipt.receipt_id === stableId("evolution_verification", identity)
    && receipt.verification_method === "fixed_ground_truth"
    && receipt.scenario_suite_hash === FIXED_EVOLUTION_SCENARIO_HASH
    && receipt.pack_id === packId
    && receipt.base_artifact_hash === artifactHash
    && canonicalJson(receipt.edit) === canonicalJson(edit)
    && receipt.candidate_hash === sha256(canonicalJson(candidate))
    && validVerification(receipt);
}

export function createExecutionReceipt(observation: ExecutionObservation): StageReceipt {
  const outputIds = observation.observed_outputs.map((output) => stableId("observed_output", output));
  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", { type: "execution", observation }),
    type: "execution",
    stage: "execution",
    input_ids: [observation.play_receipt_id, ...observation.unit_ids],
    input_hash: sha256(canonicalJson(observation)),
    output_ids: outputIds,
    output_hash: stableId("execution_output", { outputIds, errors: observation.errors }),
    config_hash: stableId("execution_config", { host: observation.host }),
    provider_snapshots: [],
    degradation_flags: observation.outcome === "partial"
      ? [{ code: "EXECUTION_PARTIAL", stage: "execution", reason: "Host reported a partial outcome.", blocking: false }]
      : [],
    created_at: new Date().toISOString(),
    metrics: {
      success: observation.outcome === "success" ? 1 : 0,
      partial: observation.outcome === "partial" ? 1 : 0,
      failed: observation.outcome === "failed" ? 1 : 0,
      errors: observation.errors.length,
      outputs: outputIds.length,
    },
    errors: observation.errors,
  };
}
