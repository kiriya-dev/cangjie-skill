import { canonicalJson, sha256, stableId } from "../domain/ids.js";
import { SCHEMA_VERSION, type StageReceipt } from "../domain/types.js";

export interface EvolutionOperation {
  op: "add" | "delete" | "replace";
  path: string;
  value?: unknown;
}

export interface EvolutionEdit {
  unit_id: string;
  operations: EvolutionOperation[];
}

export interface EvolutionGates {
  baseline: number;
  candidate: number;
  integrity: boolean;
  safety: boolean;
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

export function evaluateEvolution(edit: EvolutionEdit, gates: EvolutionGates): EvolutionDecision {
  let reason = "STRICT_HELD_OUT_IMPROVEMENT";
  if (edit.operations.length === 0 || edit.operations.length > 20) {
    reason = "EDIT_BOUNDS_EXCEEDED";
  } else if (edit.operations.some((operation) => PROTECTED_PATHS.test(operation.path))) {
    reason = "PROTECTED_PATH";
  } else if (edit.operations.some((operation) => !EDITABLE_PATHS.test(operation.path))) {
    reason = "UNBOUNDED_PATH";
  } else if (!gates.integrity) {
    reason = "INTEGRITY_GATE_FAILED";
  } else if (!gates.safety) {
    reason = "SAFETY_GATE_FAILED";
  } else if (!(gates.candidate > gates.baseline)) {
    reason = "NO_STRICT_HELD_OUT_IMPROVEMENT";
  }
  const accepted = reason === "STRICT_HELD_OUT_IMPROVEMENT";
  return {
    receipt_id: stableId("receipt", { type: "evolution", edit, gates, reason }),
    status: accepted ? "accepted" : "rejected",
    reason,
    score_delta: Number((gates.candidate - gates.baseline).toFixed(12)),
  };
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
