import { stableId } from "../domain/ids.js";
import {
  SCHEMA_VERSION,
  type BuildState,
  type PipelineState,
  type SourceSpan,
  type StageReceipt,
} from "../domain/types.js";
import { createStructuralWindows, type WindowArtifacts, type WindowConfig } from "./windowing.js";

const NEXT_STATES: Partial<Record<BuildState, BuildState[]>> = {
  created: ["inventoried"],
  inventoried: ["normalized"],
  normalized: ["windowed"],
  windowed: ["extracted"],
  extracted: ["reconciled"],
  reconciled: ["organized"],
  organized: ["compiled"],
  compiled: ["validated"],
  validated: ["active"],
  active: ["superseded", "retired"],
  degraded: ["inventoried", "normalized", "windowed", "extracted", "reconciled", "organized", "compiled", "validated"],
  blocked: ["inventoried", "normalized", "windowed", "extracted", "reconciled", "organized", "compiled", "validated"],
  failed: ["inventoried"],
};

const EXCEPTIONAL_STATES = new Set<BuildState>(["degraded", "failed", "blocked"]);

export interface WindowStageOptions extends WindowConfig {
  interruptAfterBatch?: number;
  resume?: WindowStageResult;
}

export interface WindowStageResult extends WindowArtifacts {
  interrupted: boolean;
  reused_batch_ids: string[];
}

export function createPipelineState(packId: string, configHash: string): PipelineState {
  return {
    schema_version: SCHEMA_VERSION,
    pack_id: packId,
    state: "created",
    completed_stages: [],
    stage_receipt_ids: {},
    config_hash: configHash,
    updated_at: new Date().toISOString(),
  };
}

export function advanceState(state: PipelineState, target: BuildState, receipt: StageReceipt): PipelineState {
  const allowed = NEXT_STATES[state.state] ?? [];
  if (!allowed.includes(target) && !EXCEPTIONAL_STATES.has(target)) {
    throw new Error(`INVALID_STATE_TRANSITION:${state.state}:${target}`);
  }
  if (receipt.stage !== target) throw new Error(`RECEIPT_STAGE_MISMATCH:${receipt.stage}:${target}`);
  return {
    ...state,
    state: target,
    completed_stages: EXCEPTIONAL_STATES.has(target)
      ? state.completed_stages
      : [...new Set([...state.completed_stages, target])],
    stage_receipt_ids: { ...state.stage_receipt_ids, [target]: receipt.receipt_id },
    updated_at: receipt.created_at,
  };
}

export function runWindowStage(sourceSpans: readonly SourceSpan[], options: WindowStageOptions): WindowStageResult {
  const config: WindowConfig = {
    maxCharacters: options.maxCharacters,
    overlapCharacters: options.overlapCharacters,
    batchSize: options.batchSize,
  };
  const complete = createStructuralWindows(sourceSpans, config);
  const resumeBatchIds = new Set(options.resume?.batches.map((batch) => batch.batch_id) ?? []);
  const reusedBatchIds = complete.batches
    .filter((batch) => resumeBatchIds.has(batch.batch_id))
    .map((batch) => batch.batch_id)
    .sort();

  if (options.interruptAfterBatch !== undefined && options.interruptAfterBatch < complete.batches.length) {
    const batches = complete.batches.slice(0, options.interruptAfterBatch);
    const outputIds = new Set(batches.flatMap((batch) => batch.output_ids));
    const windows = complete.windows.filter((window) => outputIds.has(window.window_id));
    const spanIds = new Set(windows.flatMap((window) => window.span_ids));
    return {
      spans: complete.spans.filter((span) => spanIds.has(span.source_span_id)),
      windows,
      batches,
      interrupted: true,
      reused_batch_ids: reusedBatchIds,
    };
  }

  return { ...complete, interrupted: false, reused_batch_ids: reusedBatchIds };
}

export function windowStageReceipt(result: WindowStageResult, config: WindowConfig): StageReceipt {
  const outputIds = result.windows.map((window) => window.window_id);
  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", { stage: "windowed", outputIds, config }),
    type: "pass",
    stage: "windowed",
    input_ids: result.spans.map((span) => span.parent_span_id ?? span.source_span_id),
    input_hash: stableId("input", result.batches.map((batch) => batch.input_hash)),
    output_ids: outputIds,
    output_hash: stableId("output", result.batches.map((batch) => batch.output_hash)),
    config_hash: stableId("config", config),
    provider_snapshots: [],
    degradation_flags: result.interrupted
      ? [{ code: "WINDOW_STAGE_INTERRUPTED", stage: "windowed", reason: "Not all batches completed.", blocking: true }]
      : [],
    created_at: new Date().toISOString(),
    metrics: {
      windows: result.windows.length,
      batches: result.batches.length,
      reused_batches: result.reused_batch_ids.length,
    },
    errors: [],
  };
}
