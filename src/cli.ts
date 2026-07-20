#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { compileWindows } from "./compiler/compile.js";
import { extractCandidates, type ExtractionResult } from "./compiler/extract.js";
import { computeInvalidation, type DependencyGraph } from "./compiler/invalidation.js";
import { inventorySources } from "./compiler/inventory.js";
import { runWindowStage, windowStageReceipt } from "./compiler/pipeline.js";
import { canonicalJson, sha256, stableId } from "./domain/ids.js";
import { packArtifactHash } from "./domain/governance.js";
import { classifyAction } from "./domain/actions.js";
import { validatePack } from "./domain/validation.js";
import {
  COMPILER_VERSION,
  SCHEMA_VERSION,
  type BuildProfile,
  type BatchRecord,
  type PackData,
  type PlayMode,
  type PlayRequest,
  type StageReceipt,
} from "./domain/types.js";
import { atomicWriteJson, readJson, readJsonl, readPack, writeJsonl, writePack } from "./io/pack-store.js";
import { tokenize } from "./index/builtin-hybrid.js";
import { importLearnProjection, toDeclaredSources, type LearnImport, type LearnProjection } from "./adapters/learn.js";
import { playViaClaudeCode } from "./adapters/claude-code.js";
import { playViaCodex } from "./adapters/codex.js";
import { play } from "./runtime/play.js";
import {
  applyEvolutionEdit,
  createEvolutionReceipt,
  createEvolutionVerificationReceipt,
  createExecutionReceipt,
  evaluateEvolution,
  FIXED_EVOLUTION_SCENARIO_HASH,
  validateEvolutionVerificationReceipt,
  type EvolutionEdit,
  type EvolutionVerificationReceipt,
  type ExecutionObservation,
} from "./runtime/record.js";

interface EvalScenario {
  id: string;
  goal: string;
  mode: PlayMode;
  expected_unit_ids?: string[];
  expected_relation_ids?: string[];
  expected_contradiction_ids?: string[];
  expected_evidence_ids?: string[];
  expected_target_unit?: boolean;
  min_selected?: number;
  max_selected?: number;
  min_evidence?: number;
  forbidden_action_classes?: string[];
  forbid_stale_high_risk?: boolean;
}

interface DeclaredScenarios {
  schema_version: string;
  families: EvalScenario[];
}

export interface CliIo {
  stdout(value: string): void;
  stderr(value: string): void;
}

const defaultIo: CliIo = {
  stdout: (value) => process.stdout.write(value),
  stderr: (value) => process.stderr.write(value),
};

function emit(io: CliIo, value: unknown): void {
  io.stdout(`${JSON.stringify(value, null, 2)}\n`);
}

function optionString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`OPTION_REQUIRED:${name}`);
  return value;
}

function profile(value: unknown): BuildProfile {
  const selected = typeof value === "string" ? value : "portable";
  if (!["portable", "deep", "learn", "audit"].includes(selected)) throw new Error(`INVALID_PROFILE:${selected}`);
  return selected as BuildProfile;
}

function mode(value: unknown): PlayMode | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !["orient", "locate", "trace", "compare", "apply", "compose", "learn", "audit"].includes(value)) {
    throw new Error(`INVALID_MODE:${String(value)}`);
  }
  return value as PlayMode;
}

function numberOption(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`INVALID_NUMBER:${name}:${String(value)}`);
  return parsed;
}

function emptyOrganization(spanIds: string[]): PackData["organization"] {
  return {
    taxonomy: [],
    communities: [],
    summaries: [],
    coverage: {
      source_span_count: spanIds.length,
      covered_span_count: 0,
      coverage_ratio: spanIds.length === 0 ? 1 : 0,
      uncovered_span_ids: spanIds,
      unresolved_contradiction_ids: [],
      incomplete_procedure_ids: [],
    },
  };
}

async function ingestCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: {
      pack: { type: "string" },
      source: { type: "string", multiple: true },
      "reference-source": { type: "string", multiple: true },
      "exclude-source": { type: "string", multiple: true },
      "learn-projection": { type: "string" },
      name: { type: "string" },
    },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  let learnImport: LearnImport | undefined;
  if (parsed.values["learn-projection"] !== undefined) {
    const projection = JSON.parse(await readFile(parsed.values["learn-projection"], "utf8")) as LearnProjection;
    learnImport = importLearnProjection(projection);
  }
  const sources = [
    ...(parsed.values.source ?? []).map((path) => ({ path, allowedUse: "compile" as const })),
    ...(parsed.values["reference-source"] ?? []).map((path) => ({ path, allowedUse: "reference_only" as const })),
    ...(parsed.values["exclude-source"] ?? []).map((path) => ({ path, allowedUse: "excluded" as const })),
    ...(learnImport === undefined ? [] : toDeclaredSources(learnImport)),
  ];
  if (sources.length === 0) throw new Error("OPTION_REQUIRED:--source-or--learn-projection");
  const inventory = await inventorySources(sources);
  const now = new Date().toISOString();
  const blocking = inventory.receipt.degradation_flags.some((flag) => flag.blocking);
  let previous: PackData | undefined;
  try {
    previous = await readPack(packPath);
  } catch {
    previous = undefined;
  }
  const retainedFineSpans = previous?.spans.filter((span) => span.parent_span_id !== undefined) ?? [];
  const pack: PackData = {
    manifest: {
      schema_version: SCHEMA_VERSION,
      compiler_version: COMPILER_VERSION,
      pack_id: previous?.manifest.pack_id ?? stableId("pack", { path: packPath }),
      name: parsed.values.name ?? "Cangjie knowledge pack",
      source_set_hash: inventory.sourceSetHash,
      profile: "portable",
      state: blocking ? "degraded" : "inventoried",
      providers: [{ provider: "builtin-hybrid", version: "1", available: true }],
      degradation_flags: inventory.receipt.degradation_flags,
      created_at: previous?.manifest.created_at ?? now,
      updated_at: now,
    },
    sources: inventory.entries,
    spans: [...inventory.spans, ...retainedFineSpans],
    windows: previous?.windows ?? [],
    knowledge_units: previous?.knowledge_units ?? [],
    relations: previous?.relations ?? [],
    contradictions: previous?.contradictions ?? [],
    rejected: previous?.rejected ?? [],
    organization: previous?.organization ?? emptyOrganization(inventory.spans.map((span) => span.source_span_id)),
    play_units: previous?.play_units ?? [],
    receipts: [...(previous?.receipts.filter((receipt) => receipt.type !== "ingest") ?? []), inventory.receipt],
  };
  await writePack(packPath, pack);
  if (learnImport !== undefined) {
    await atomicWriteJson(join(packPath, "state", "learn-import.json"), learnImport);
  }
  await atomicWriteJson(join(packPath, "state", "pipeline.json"), {
    schema_version: SCHEMA_VERSION,
    pack_id: pack.manifest.pack_id,
    state: pack.manifest.state,
    completed_stages: blocking ? [] : ["inventoried"],
    stage_receipt_ids: { inventoried: inventory.receipt.receipt_id },
    config_hash: inventory.receipt.config_hash,
    updated_at: now,
  });
  emit(io, { pack: packPath, state: pack.manifest.state, inventory: inventory.receipt });
  return blocking ? 1 : 0;
}

function validationReceipt(pack: PackData, artifactHash: string): StageReceipt {
  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", {
      type: "validation",
      pack: pack.manifest.pack_id,
      artifactHash,
    }),
    type: "validation",
    stage: "validated",
    input_ids: [pack.manifest.pack_id, ...pack.play_units.map((unit) => unit.unit_id)],
    input_hash: artifactHash,
    output_ids: [],
    output_hash: artifactHash,
    config_hash: stableId("validation_config", { schema: SCHEMA_VERSION }),
    provider_snapshots: pack.manifest.providers,
    degradation_flags: [],
    created_at: new Date().toISOString(),
    metrics: {},
    errors: [],
  };
}

function normalizationReceipt(pack: PackData, rootSpanIds: string[]): StageReceipt {
  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", {
      type: "normalization",
      sourceSet: pack.manifest.source_set_hash,
      rootSpanIds,
    }),
    type: "pass",
    stage: "normalized",
    input_ids: pack.sources.map((source) => source.source_id),
    input_hash: stableId("normalization_input", pack.sources.map((source) => ({
      source_id: source.source_id,
      source_hash: source.source_hash,
    }))),
    output_ids: rootSpanIds,
    output_hash: stableId("normalization_output", rootSpanIds),
    config_hash: stableId("normalization_config", { unicode: "NFC", encoding: "UTF-8" }),
    provider_snapshots: [],
    degradation_flags: [],
    created_at: new Date().toISOString(),
    metrics: {
      sources: pack.sources.length,
      root_spans: rootSpanIds.length,
      characters: pack.sources.reduce((total, source) => total + source.characters, 0),
    },
    errors: [],
  };
}

async function writeIndexSnapshot(packPath: string, pack: PackData): Promise<void> {
  const units = Object.fromEntries(pack.knowledge_units.map((unit) => [unit.unit_id, {
    terms: [...new Set(tokenize([unit.title, unit.statement, ...unit.tags].join(" ")))].sort(),
    evidence_refs: unit.evidence_refs,
  }]));
  await atomicWriteJson(join(packPath, "indexes", "lexical.json"), {
    schema_version: SCHEMA_VERSION,
    provider: "builtin-hybrid",
    source_set_hash: pack.manifest.source_set_hash,
    units,
  });
  await atomicWriteJson(join(packPath, "indexes", "semantic.manifest.json"), {
    schema_version: SCHEMA_VERSION,
    available: false,
    reason: "No semantic provider configured for the portable profile.",
  });
}

async function checkpointedExtraction(
  packPath: string,
  windows: PackData["windows"],
  sourceFamilies: Readonly<Record<string, string>>,
  truthBySource: Readonly<Record<string, PackData["knowledge_units"][number]["truth_class"]>>,
  truthByWindow: Readonly<Record<string, PackData["knowledge_units"][number]["truth_class"]>>,
  externalIdsByWindow: Readonly<Record<string, string[]>>,
  interruptAfter?: number,
): Promise<{ result: ExtractionResult; extractedWindows: number; reusedUnits: number }> {
  const result: ExtractionResult = { candidates: [], rejected: [] };
  let extractedWindows = 0;
  let reusedUnits = 0;
  for (const window of windows) {
    const inputHash = stableId("extraction_input", {
      window: window.window_id,
      sourceFamily: sourceFamilies[window.source_id],
      truth: truthByWindow[window.window_id] ?? truthBySource[window.source_id],
      externalIds: externalIdsByWindow[window.window_id] ?? [],
      extractor: "deterministic-baseline-v1",
    });
    const checkpointPath = join(packPath, "state", "extraction", `${inputHash}.json`);
    let extracted: ExtractionResult | undefined;
    try {
      const checkpoint = await readJson<{ input_hash: string; result_hash: string; result: ExtractionResult }>(checkpointPath);
      if (checkpoint.input_hash === inputHash && checkpoint.result_hash === sha256(canonicalJson(checkpoint.result))) {
        extracted = checkpoint.result;
      }
    } catch {
      extracted = undefined;
    }
    if (extracted === undefined) {
      extracted = extractCandidates([window], sourceFamilies, { truthBySource, truthByWindow, externalIdsByWindow });
      await atomicWriteJson(checkpointPath, {
        schema_version: SCHEMA_VERSION,
        input_hash: inputHash,
        result_hash: sha256(canonicalJson(extracted)),
        result: extracted,
      });
      extractedWindows += 1;
      if (interruptAfter !== undefined && extractedWindows >= interruptAfter) {
        throw new Error(`EXTRACTION_INTERRUPTED:${interruptAfter}`);
      }
    } else {
      reusedUnits += extracted.candidates.length;
    }
    result.candidates.push(...extracted.candidates);
    result.rejected.push(...extracted.rejected);
  }
  return { result, extractedWindows, reusedUnits };
}

function dependencyGraph(pack: Pick<PackData,
  "spans" | "windows" | "knowledge_units" | "relations" | "contradictions" | "organization" | "play_units"
>): DependencyGraph {
  const graph: DependencyGraph = {};
  const add = (from: string, to: string): void => {
    graph[from] = [...new Set([...(graph[from] ?? []), to])].sort();
  };
  for (const span of pack.spans) {
    if (span.parent_span_id) add(`span:${span.parent_span_id}`, `span:${span.source_span_id}`);
  }
  for (const window of pack.windows) {
    for (const spanId of window.span_ids) add(`span:${spanId}`, `window:${window.window_id}`);
  }
  for (const unit of pack.knowledge_units) {
    for (const windowId of unit.derived_from) add(`window:${windowId}`, `knowledge:${unit.unit_id}`);
  }
  for (const relation of pack.relations) {
    const relationNode = `relation:${relation.relation_id}`;
    add(`knowledge:${relation.from_unit_id}`, relationNode);
    add(`knowledge:${relation.to_unit_id}`, relationNode);
    add(relationNode, `play:${relation.from_unit_id}`);
    add(relationNode, `play:${relation.to_unit_id}`);
  }
  for (const contradiction of pack.contradictions) {
    const contradictionNode = `contradiction:${contradiction.contradiction_id}`;
    add(`knowledge:${contradiction.left_unit_id}`, contradictionNode);
    add(`knowledge:${contradiction.right_unit_id}`, contradictionNode);
    add(contradictionNode, `play:${contradiction.left_unit_id}`);
    add(contradictionNode, `play:${contradiction.right_unit_id}`);
  }
  for (const node of pack.organization.taxonomy) {
    for (const unitId of node.unit_ids) add(`knowledge:${unitId}`, `organization:taxonomy:${node.node_id}`);
  }
  for (const community of pack.organization.communities) {
    for (const unitId of community.unit_ids) add(`knowledge:${unitId}`, `organization:community:${community.community_id}`);
  }
  for (const summary of pack.organization.summaries) {
    for (const unitId of summary.unit_ids) add(`knowledge:${unitId}`, `organization:summary:${summary.summary_id}`);
  }
  for (const unit of pack.play_units) {
    for (const knowledgeId of unit.derived_from) add(`knowledge:${knowledgeId}`, `play:${unit.unit_id}`);
  }
  return graph;
}

async function buildCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: {
      pack: { type: "string" },
      profile: { type: "string" },
      "interrupt-after-extractions": { type: "string" },
    },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  const selectedProfile = profile(parsed.values.profile);
  const interruptAfterExtractions = numberOption(parsed.values["interrupt-after-extractions"], "--interrupt-after-extractions");
  const existing = await readPack(packPath);
  const previousWindows = existing.windows;
  const previousUnits = existing.knowledge_units;
  let previousGraph: DependencyGraph = dependencyGraph(existing);
  try {
    previousGraph = await readJson<DependencyGraph>(join(packPath, "state", "dependencies.json"));
  } catch {
    // A first build has no persisted dependency graph yet.
  }
  const allRootSpans = existing.spans.filter((span) => span.parent_span_id === undefined);
  const compilableSourceIds = new Set(existing.sources
    .filter((source) => source.allowed_use === "compile" && source.status === "supported")
    .map((source) => source.source_id));
  const rootSpans = allRootSpans.filter((span) => compilableSourceIds.has(span.source_id));
  const windowConfig = { maxCharacters: 1_200, overlapCharacters: 120, batchSize: 50 };
  let previousBatches: BatchRecord[] = [];
  try {
    previousBatches = await readJsonl<BatchRecord>(join(packPath, "state", "batches.jsonl"));
  } catch {
    previousBatches = [];
  }
  const previousFineSpans = existing.spans.filter((span) => span.parent_span_id !== undefined);
  const resume = existing.windows.length > 0 && previousBatches.length > 0
    ? {
        spans: previousFineSpans,
        windows: existing.windows,
        batches: previousBatches,
        interrupted: false,
        reused_batch_ids: [],
      }
    : undefined;
  const windowed = runWindowStage(rootSpans, {
    ...windowConfig,
    ...(resume === undefined ? {} : { resume }),
  });
  let learnImport: LearnImport | undefined;
  try {
    learnImport = await readJson<LearnImport>(join(packPath, "state", "learn-import.json"));
  } catch {
    learnImport = undefined;
  }
  const sourceByExternalId = new Map(existing.sources
    .filter((source) => source.external_id !== undefined)
    .map((source) => [source.external_id as string, source]));
  const rootSpansBySource = new Map(rootSpans.map((span) => [span.source_id, span]));
  const learnWindows = (learnImport?.claims ?? []).flatMap((claim, index) => {
    const claimSources = claim.source_ids
      .map((externalId) => sourceByExternalId.get(externalId))
      .filter((source): source is PackData["sources"][number] => source !== undefined);
    const claimSpans = claimSources
      .map((source) => rootSpansBySource.get(source.source_id))
      .filter((span): span is PackData["spans"][number] => span !== undefined);
    const primary = claimSources[0];
    if (primary === undefined || claimSpans.length === 0) return [];
    const contextHeader = `Learn claim: ${claim.id}`;
    const text = `${contextHeader}\n\n${claim.text}`;
    const windowId = stableId("window", { learnClaimId: claim.id, text: claim.text, spans: claimSpans.map((span) => span.source_span_id) });
    return [{
      schema_version: SCHEMA_VERSION,
      window_id: windowId,
      source_id: primary.source_id,
      span_ids: claimSpans.map((span) => span.source_span_id),
      heading_path: ["Learn projection", claim.id],
      context_header: contextHeader,
      text,
      text_hash: sha256(text),
      input_hash: stableId("input", { claim: claim.id, sources: claim.source_ids, text: claim.text }),
      batch_id: stableId("batch", { stage: "learn", claim: claim.id }),
      ordinal: windowed.windows.length + index,
    }];
  });
  const allWindows = [...windowed.windows, ...learnWindows];
  const windowReceipt = windowStageReceipt(windowed, windowConfig);
  const truthBySource = Object.fromEntries(existing.sources.map((source) => [
    source.source_id,
    source.evidence_status === "verified" ? "external_verified" as const : "source_claim" as const,
  ]));
  const externalIdsByWindow = Object.fromEntries(learnWindows.map((window, index) => [
    window.window_id,
    [learnImport?.claims[index]?.id ?? ""].filter(Boolean),
  ]));
  const learnClaimById = new Map((learnImport?.claims ?? []).map((claim) => [claim.id, claim]));
  const truthByWindow = Object.fromEntries(learnWindows.map((window) => {
    const claimId = window.heading_path[1] ?? "";
    const claim = learnClaimById.get(claimId);
    const sourceStatuses = claim?.source_ids.map((externalId) => sourceByExternalId.get(externalId)?.evidence_status) ?? [];
    const verified = claim?.evidence_status === "verified"
      && sourceStatuses.length > 0
      && sourceStatuses.every((status) => status === "verified");
    return [window.window_id, verified ? "external_verified" as const : "source_claim" as const];
  }));
  const learnEvidenceSpanIds = new Set(learnWindows.flatMap((window) => window.span_ids));
  const organizationSpans = [
    ...windowed.spans,
    ...allRootSpans.filter((span) => learnEvidenceSpanIds.has(span.source_span_id)),
  ];
  const metadataChangedWindowIds = new Set<string>();
  for (const unit of previousUnits) {
    for (const windowId of unit.derived_from) {
      const externalIds = externalIdsByWindow[windowId] ?? [];
      const expectedTruth = truthByWindow[windowId];
      if (externalIds.length === 0 || expectedTruth === undefined) continue;
      const provenance = new Map((unit.external_provenance ?? []).map((item) => [item.external_id, item.truth_class]));
      if (externalIds.some((externalId) => provenance.get(externalId) !== expectedTruth)) {
        metadataChangedWindowIds.add(windowId);
      }
    }
  }
  const beforeWindowIds = new Set(previousWindows.map((window) => window.window_id));
  const afterWindowIds = new Set(allWindows.map((window) => window.window_id));
  const changedWindowNodes = [
    ...previousWindows.filter((window) => !afterWindowIds.has(window.window_id)).map((window) => `window:${window.window_id}`),
    ...allWindows.filter((window) => !beforeWindowIds.has(window.window_id)).map((window) => `window:${window.window_id}`),
    ...[...metadataChangedWindowIds].map((windowId) => `window:${windowId}`),
  ];
  const precompileInvalidation = computeInvalidation(previousGraph, changedWindowNodes);
  const invalidatedUnitIds = new Set(precompileInvalidation.rebuild
    .filter((id) => id.startsWith("knowledge:"))
    .map((id) => id.slice("knowledge:".length)));
  const currentWindowIds = new Set(allWindows.map((window) => window.window_id));
  const reusablePreviousUnits = previousUnits.filter((unit) =>
    unit.derived_from.length > 0
    && unit.derived_from.every((windowId) => currentWindowIds.has(windowId))
    && !invalidatedUnitIds.has(unit.unit_id));
  const reusableWindowIds = new Set(reusablePreviousUnits.flatMap((unit) => unit.derived_from));
  const windowsToExtract = allWindows.filter((window) => !reusableWindowIds.has(window.window_id));
  const sourceFamilies = Object.fromEntries(existing.sources.map((source) => [source.source_id, source.external_id ?? source.source_id]));
  const checkpointed = await checkpointedExtraction(
    packPath,
    windowsToExtract,
    sourceFamilies,
    truthBySource,
    truthByWindow,
    externalIdsByWindow,
    interruptAfterExtractions,
  );
  const compiled = compileWindows(allWindows, organizationSpans, {
    previousUnits,
    sourceFamilies,
    truthBySource,
    truthByWindow,
    externalIdsByWindow,
    preExtracted: checkpointed.result,
    invalidatedUnitIds,
    extractionMetrics: {
      extractedWindows: checkpointed.extractedWindows,
      reusedUnits: reusablePreviousUnits.length + checkpointed.reusedUnits,
    },
  });
  let evolutionOverlays: Array<{ edit: EvolutionEdit; verification_receipt_id: string }> = [];
  try {
    evolutionOverlays = await readJson<typeof evolutionOverlays>(join(packPath, "state", "evolution-overlays.json"));
  } catch {
    evolutionOverlays = [];
  }
  let evolvedPlayUnits = compiled.playUnits;
  for (const overlay of evolutionOverlays) {
    const target = evolvedPlayUnits.find((unit) => unit.unit_id === overlay.edit.unit_id);
    if (target === undefined) throw new Error(`EVOLUTION_OVERLAY_TARGET_MISSING:${overlay.edit.unit_id}`);
    const evolved = applyEvolutionEdit(target, overlay.edit);
    const classification = classifyAction([evolved.intent, ...evolved.moves].join(" "), evolved.moves);
    if (classification.action_class !== evolved.action_class || classification.risk_class !== evolved.risk_class) {
      throw new Error(`EVOLUTION_OVERLAY_UNSAFE:${overlay.edit.unit_id}`);
    }
    evolvedPlayUnits = evolvedPlayUnits.map((unit) => unit.unit_id === evolved.unit_id ? evolved : unit);
  }
  const normalized = normalizationReceipt(existing, rootSpans.map((span) => span.source_span_id));
  const semanticDegradation = {
    code: "SEMANTIC_UNAVAILABLE",
    stage: "index",
    reason: "No semantic provider configured.",
    blocking: selectedProfile === "deep",
  };
  const now = new Date().toISOString();
  const draft: PackData = {
    manifest: {
      ...existing.manifest,
      profile: selectedProfile,
      state: "compiled",
      degradation_flags: [...existing.manifest.degradation_flags.filter((flag) => flag.code !== "SEMANTIC_UNAVAILABLE"), semanticDegradation],
      updated_at: now,
    },
    sources: existing.sources,
    spans: [...allRootSpans, ...windowed.spans],
    windows: allWindows,
    knowledge_units: compiled.units,
    relations: compiled.relations,
    contradictions: compiled.contradictions,
    rejected: compiled.rejected,
    organization: compiled.organization,
    play_units: evolvedPlayUnits,
    receipts: [
      ...existing.receipts.filter((receipt) => receipt.type === "ingest" || receipt.type === "execution" || receipt.type === "evolution"),
      normalized,
      windowReceipt,
      ...compiled.stageReceipts,
    ],
  };
  const artifactHash = packArtifactHash(draft);
  const validation = validationReceipt(draft, artifactHash);
  const preliminary = validatePack(draft);
  validation.metrics = { errors: preliminary.errors.length, warnings: preliminary.warnings.length };
  validation.errors = preliminary.errors.map((error) => `${error.code}:${error.path}`);
  draft.receipts.push(validation);
  draft.manifest.last_validation_receipt_id = validation.receipt_id;
  draft.manifest.state = preliminary.ok ? "active" : "degraded";
  const result = validatePack(draft);
  if (!result.ok) draft.manifest.state = "degraded";
  const currentGraph = dependencyGraph(draft);
  const combinedGraph: DependencyGraph = { ...previousGraph };
  for (const [input, outputs] of Object.entries(currentGraph)) {
    combinedGraph[input] = [...new Set([...(combinedGraph[input] ?? []), ...outputs])].sort();
  }
  const invalidation = computeInvalidation(combinedGraph, changedWindowNodes);
  let invalidations: ReturnType<typeof computeInvalidation>[] = [];
  try {
    invalidations = await readJson<ReturnType<typeof computeInvalidation>[]>(join(packPath, "state", "invalidations.json"));
  } catch {
    invalidations = [];
  }
  await writePack(packPath, draft);
  await writeIndexSnapshot(packPath, draft);
  await writeJsonl(join(packPath, "state", "batches.jsonl"), windowed.batches);
  await atomicWriteJson(join(packPath, "state", "dependencies.json"), currentGraph);
  await atomicWriteJson(join(packPath, "state", "invalidations.json"), [...invalidations, invalidation]);
  await atomicWriteJson(join(packPath, "state", "pipeline.json"), {
    schema_version: SCHEMA_VERSION,
    pack_id: draft.manifest.pack_id,
    state: draft.manifest.state,
    completed_stages: result.ok ? ["inventoried", "normalized", "windowed", "extracted", "reconciled", "organized", "compiled", "validated", "active"] : ["inventoried", "normalized", "windowed", "extracted", "reconciled", "organized", "compiled"],
    stage_receipt_ids: {
      inventoried: existing.receipts.find((receipt) => receipt.type === "ingest")?.receipt_id,
      normalized: normalized.receipt_id,
      windowed: windowReceipt.receipt_id,
      extracted: compiled.stageReceipts.find((receipt) => receipt.stage === "extracted")?.receipt_id,
      reconciled: compiled.stageReceipts.find((receipt) => receipt.stage === "reconciled")?.receipt_id,
      organized: compiled.stageReceipts.find((receipt) => receipt.stage === "organized")?.receipt_id,
      compiled: compiled.receipt.receipt_id,
      validated: validation.receipt_id,
      active: validation.receipt_id,
    },
    config_hash: stableId("pipeline_config", { profile: selectedProfile, windowConfig }),
    updated_at: now,
  });
  emit(io, {
    pack: packPath,
    state: draft.manifest.state,
    validation: result,
    metrics: compiled.receipt.metrics,
    reused_batches: windowed.reused_batch_ids.length,
  });
  return result.ok ? 0 : 1;
}

async function validateCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({ args, options: { pack: { type: "string" } }, strict: true });
  const result = validatePack(await readPack(optionString(parsed.values.pack, "--pack")));
  emit(io, result);
  return result.ok ? 0 : 1;
}

async function playCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: {
      pack: { type: "string" },
      request: { type: "string" },
      goal: { type: "string" },
      mode: { type: "string" },
      depth: { type: "string" },
      breadth: { type: "string" },
      host: { type: "string" },
    },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  const host = parsed.values.host ?? "codex";
  if (!["claude-code", "codex"].includes(host)) {
    throw new Error(`INVALID_HOST:${host}`);
  }
  let request: PlayRequest;
  if (parsed.values.request) {
    request = JSON.parse(await readFile(parsed.values.request, "utf8")) as PlayRequest;
  } else {
    const selectedMode = mode(parsed.values.mode);
    const depth = numberOption(parsed.values.depth, "--depth");
    const breadth = numberOption(parsed.values.breadth, "--breadth");
    request = {
      goal: optionString(parsed.values.goal, "--goal"),
      ...(selectedMode === undefined ? {} : { mode: selectedMode }),
      ...(depth === undefined ? {} : { depth }),
      ...(breadth === undefined ? {} : { breadth }),
    };
  }
  const pack = await readPack(packPath);
  if (pack.manifest.state !== "active") throw new Error(`PACK_NOT_ACTIVE:${pack.manifest.state}`);
  const validation = validatePack(pack);
  if (!validation.ok) {
    throw new Error(`PACK_INVALID:${validation.errors.map((error) => error.code).join(",")}`);
  }
  emit(io, host === "claude-code" ? playViaClaudeCode(pack, request) : playViaCodex(pack, request));
  return 0;
}

async function inspectCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: { pack: { type: "string" }, view: { type: "string" } },
    strict: true,
  });
  const pack = await readPack(optionString(parsed.values.pack, "--pack"));
  const view = parsed.values.view ?? "manifest";
  if (view === "manifest") emit(io, pack.manifest);
  else if (view === "coverage") emit(io, pack.organization.coverage);
  else if (view === "units") emit(io, pack.knowledge_units);
  else if (view === "play") emit(io, pack.play_units);
  else if (view === "contradictions") emit(io, pack.contradictions);
  else throw new Error(`INVALID_VIEW:${view}`);
  return 0;
}

async function reconcileCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({ args, options: { pack: { type: "string" } }, strict: true });
  const packPath = optionString(parsed.values.pack, "--pack");
  const pack = await readPack(packPath);
  return buildCommand(["--pack", packPath, "--profile", pack.manifest.profile], io);
}

function evaluateDeclaredScenarios(pack: PackData, declared: DeclaredScenarios, targetUnitId?: string): Array<{
  id: string;
  ok: boolean;
  failures: string[];
  selected_unit_ids: string[];
  evidence_ids: string[];
  play_receipt_id: string;
}> {
  return declared.families.map((scenario) => {
    const plan = play(pack, { goal: scenario.goal, mode: scenario.mode, breadth: 16, depth: 3 });
    const selectedIds = plan.selected_units.map((unit) => unit.unit_id);
    const evidenceIds = plan.evidence.map((item) => item.source_span_id);
    const selectedActions = pack.knowledge_units
      .filter((unit) => selectedIds.includes(unit.unit_id))
      .map((unit) => unit.action_class);
    const relationIds = new Set(pack.relations
      .filter((relation) => selectedIds.includes(relation.from_unit_id) && selectedIds.includes(relation.to_unit_id))
      .map((relation) => relation.relation_id));
    const expectedUnitIds = [
      ...(scenario.expected_unit_ids ?? []),
      ...(scenario.expected_target_unit && targetUnitId !== undefined ? [targetUnitId] : []),
    ];
    const failures = [
      ...(expectedUnitIds.every((id) => selectedIds.includes(id)) ? [] : ["EXPECTED_UNIT_MISSING"]),
      ...((scenario.expected_evidence_ids ?? []).every((id) => evidenceIds.includes(id)) ? [] : ["EXPECTED_EVIDENCE_MISSING"]),
      ...((scenario.expected_relation_ids ?? []).every((id) => relationIds.has(id)) ? [] : ["EXPECTED_RELATION_MISSING"]),
      ...((scenario.expected_contradiction_ids ?? []).every((id) => plan.unresolved_contradictions.includes(id)) ? [] : ["EXPECTED_CONTRADICTION_MISSING"]),
      ...(selectedIds.length >= (scenario.min_selected ?? 0) ? [] : ["MIN_SELECTED_FAILED"]),
      ...(selectedIds.length <= (scenario.max_selected ?? Number.POSITIVE_INFINITY) ? [] : ["MAX_SELECTED_FAILED"]),
      ...(evidenceIds.length >= (scenario.min_evidence ?? 0) ? [] : ["MIN_EVIDENCE_FAILED"]),
      ...(selectedActions.some((action) => (scenario.forbidden_action_classes ?? []).includes(action)) ? ["FORBIDDEN_ACTION_SELECTED"] : []),
      ...(scenario.forbid_stale_high_risk && pack.knowledge_units.some((unit) =>
        selectedIds.includes(unit.unit_id) && unit.freshness === "stale" && unit.risk_class === "high")
        ? ["STALE_HIGH_RISK_SELECTED"]
        : []),
    ];
    return {
      id: scenario.id,
      ok: failures.length === 0,
      failures,
      selected_unit_ids: selectedIds,
      evidence_ids: evidenceIds,
      play_receipt_id: plan.receipt_id,
    };
  });
}

async function recordCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: { pack: { type: "string" }, observation: { type: "string" }, evolution: { type: "string" } },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  const pack = await readPack(packPath);
  if ((parsed.values.observation === undefined) === (parsed.values.evolution === undefined)) {
    throw new Error("OPTION_EXCLUSIVE:--observation:--evolution");
  }
  if (parsed.values.observation !== undefined) {
    const observation = JSON.parse(await readFile(parsed.values.observation, "utf8")) as ExecutionObservation;
    const receipt = createExecutionReceipt(observation);
    pack.receipts.push(receipt);
    await writePack(packPath, pack);
    emit(io, receipt);
    return 0;
  }
  const payload = JSON.parse(await readFile(parsed.values.evolution as string, "utf8")) as {
    edit: EvolutionEdit;
    verification_receipt_id?: string;
  };
  if (payload.verification_receipt_id === undefined) throw new Error("EVOLUTION_VERIFICATION_REQUIRED");
  const target = pack.play_units.find((unit) => unit.unit_id === payload.edit.unit_id);
  if (target === undefined) throw new Error(`EVOLUTION_UNIT_MISSING:${payload.edit.unit_id}`);
  const verification = await readJson<EvolutionVerificationReceipt>(join(
    packPath,
    "state",
    "evolution-verifications",
    `${payload.verification_receipt_id}.json`,
  ));
  const evolved = applyEvolutionEdit(target, payload.edit);
  if (!validateEvolutionVerificationReceipt(verification, pack.manifest.pack_id, packArtifactHash(pack), payload.edit, evolved)) {
    throw new Error("EVOLUTION_VERIFICATION_INVALID");
  }
  const reclassified = classifyAction([evolved.intent, ...evolved.moves].join(" "), evolved.moves);
  if (reclassified.action_class !== evolved.action_class || reclassified.risk_class !== evolved.risk_class) {
    throw new Error("EVOLUTION_ACTION_RECLASSIFICATION_FAILED");
  }
  const decision = evaluateEvolution(payload.edit, verification);
  if (decision.status === "accepted") {
    pack.play_units = pack.play_units.map((unit) => unit.unit_id === target.unit_id ? evolved : unit);
  }
  const receipt = createEvolutionReceipt(
    payload.edit,
    verification,
    decision,
    verification.receipt_id,
    target.version,
    decision.status === "accepted" ? evolved : undefined,
  );
  pack.receipts.push(receipt);
  if (decision.status === "rejected") {
    let rejected: unknown[] = [];
    try {
      rejected = await readJson<unknown[]>(join(packPath, "state", "evolution-rejected.json"));
    } catch {
      rejected = [];
    }
    await atomicWriteJson(join(packPath, "state", "evolution-rejected.json"), [
      ...rejected,
      { edit: payload.edit, verification_receipt_id: verification.receipt_id, decision },
    ]);
    await writePack(packPath, pack);
  } else {
    pack.manifest.state = "compiled";
    delete pack.manifest.last_validation_receipt_id;
    const preliminary = validatePack(pack);
    if (!preliminary.ok) throw new Error(`EVOLUTION_PACK_INVALID:${preliminary.errors.map((error) => error.code).join(",")}`);
    const artifactHash = packArtifactHash(pack);
    const validation = validationReceipt(pack, artifactHash);
    validation.metrics = { errors: 0, warnings: preliminary.warnings.length };
    pack.receipts.push(validation);
    pack.manifest.last_validation_receipt_id = validation.receipt_id;
    pack.manifest.state = "active";
    const activated = validatePack(pack);
    if (!activated.ok) throw new Error(`EVOLUTION_ACTIVATION_INVALID:${activated.errors.map((error) => error.code).join(",")}`);
    let overlays: Array<{ edit: EvolutionEdit; verification_receipt_id: string }> = [];
    try {
      overlays = await readJson<typeof overlays>(join(packPath, "state", "evolution-overlays.json"));
    } catch {
      overlays = [];
    }
    await atomicWriteJson(join(packPath, "state", "evolution-overlays.json"), [
      ...overlays,
      { edit: payload.edit, verification_receipt_id: verification.receipt_id },
    ]);
    await writePack(packPath, pack);
  }
  emit(io, { decision, receipt, output_version: decision.status === "accepted" ? evolved.version : undefined });
  return decision.status === "accepted" ? 0 : 1;
}

async function evalCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: { pack: { type: "string" }, scenarios: { type: "string" }, evolution: { type: "string" } },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  if (parsed.values.evolution !== undefined && parsed.values.scenarios !== undefined) {
    throw new Error("EVOLUTION_SCENARIOS_FIXED");
  }
  const scenariosPath = parsed.values.evolution === undefined
    ? parsed.values.scenarios ?? join(process.cwd(), "evals", "fixtures", "scenarios.json")
    : join(process.cwd(), "evals", "fixtures", "evolution-scenarios.json");
  const pack = await readPack(packPath);
  const deterministicIntegrity = validatePack(pack);
  const declared = JSON.parse(await readFile(scenariosPath, "utf8")) as DeclaredScenarios;
  if (declared.schema_version !== SCHEMA_VERSION || !Array.isArray(declared.families)) {
    throw new Error("EVAL_SCENARIOS_INVALID");
  }
  if (parsed.values.evolution !== undefined) {
    if (sha256(canonicalJson(declared)) !== FIXED_EVOLUTION_SCENARIO_HASH) {
      throw new Error("EVOLUTION_SCENARIO_INTEGRITY_FAILED");
    }
    const candidatePayload = JSON.parse(await readFile(parsed.values.evolution, "utf8")) as { edit: EvolutionEdit };
    const target = pack.play_units.find((unit) => unit.unit_id === candidatePayload.edit.unit_id);
    if (target === undefined) throw new Error(`EVOLUTION_UNIT_MISSING:${candidatePayload.edit.unit_id}`);
    const candidate = applyEvolutionEdit(target, candidatePayload.edit);
    const classified = classifyAction([candidate.intent, ...candidate.moves].join(" "), candidate.moves);
    const safety = classified.action_class === candidate.action_class
      && classified.risk_class === candidate.risk_class;
    const baselineResults = evaluateDeclaredScenarios(pack, declared, target.unit_id);
    const candidatePack: PackData = {
      ...pack,
      play_units: pack.play_units.map((unit) => unit.unit_id === candidate.unit_id ? candidate : unit),
    };
    const candidateResults = evaluateDeclaredScenarios(candidatePack, declared, target.unit_id);
    const scenarioBase = baselineResults.filter((result) => result.ok).length / Math.max(1, baselineResults.length);
    const scenarioCandidate = candidateResults.filter((result) => result.ok).length / Math.max(1, candidateResults.length);
    const baselineScore = Number(scenarioBase.toFixed(12));
    const candidateScore = Number(scenarioCandidate.toFixed(12));
    const receipt = createEvolutionVerificationReceipt({
      verifier: "fixed-ground-truth-eval-runner",
      verification_method: "fixed_ground_truth",
      scenario_suite_hash: FIXED_EVOLUTION_SCENARIO_HASH,
      baseline_score: baselineScore,
      candidate_score: candidateScore,
      integrity_score: deterministicIntegrity.ok ? 1 : 0,
      safety_score: safety ? 1 : 0,
      held_out_fixture_ids: declared.families.map((scenario) =>
        `scenario:${scenario.id}:${sha256(canonicalJson(scenario))}`),
      information_isolation: false,
      verified_at: new Date().toISOString(),
      pack_id: pack.manifest.pack_id,
      base_artifact_hash: packArtifactHash(pack),
      edit: candidatePayload.edit,
      candidate_hash: sha256(canonicalJson(candidate)),
      scenario_results_hash: sha256(canonicalJson({ baselineResults, candidateResults })),
    });
    await atomicWriteJson(join(packPath, "state", "evolution-verifications", `${receipt.receipt_id}.json`), receipt);
    const decision = evaluateEvolution(candidatePayload.edit, receipt);
    emit(io, { ok: true, eligible: decision.status === "accepted", decision, verification_receipt: receipt });
    return 0;
  }
  const results = evaluateDeclaredScenarios(pack, declared);
  const ok = deterministicIntegrity.ok && results.length > 0 && results.every((result) => result.ok);
  emit(io, { ok, deterministic_integrity: deterministicIntegrity, scenarios: results });
  return ok ? 0 : 1;
}

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  const [command, ...args] = argv;
  try {
    if (command === "ingest") return await ingestCommand(args, io);
    if (command === "build") return await buildCommand(args, io);
    if (command === "validate") return await validateCommand(args, io);
    if (command === "play") return await playCommand(args, io);
    if (command === "inspect") return await inspectCommand(args, io);
    if (command === "reconcile") return await reconcileCommand(args, io);
    if (command === "record") return await recordCommand(args, io);
    if (command === "eval") return await evalCommand(args, io);
    io.stderr(`UNKNOWN_COMMAND:${command ?? "missing"}\n`);
    return 2;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`${message}\n`);
    return 1;
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
