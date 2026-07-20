#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { compileWindows } from "./compiler/compile.js";
import { computeInvalidation, type DependencyGraph } from "./compiler/invalidation.js";
import { inventorySources } from "./compiler/inventory.js";
import { runWindowStage, windowStageReceipt } from "./compiler/pipeline.js";
import { sha256, stableId } from "./domain/ids.js";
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
import { play } from "./runtime/play.js";
import {
  applyEvolutionEdit,
  createEvolutionReceipt,
  createExecutionReceipt,
  evaluateEvolution,
  type EvolutionEdit,
  type EvolutionVerification,
  type ExecutionObservation,
} from "./runtime/record.js";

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
  if (sources.length === 0) throw new Error("OPTION_REQUIRED:--source");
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

function validationReceipt(pack: PackData): StageReceipt {
  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", {
      type: "validation",
      pack: pack.manifest.pack_id,
      units: pack.play_units.map((unit) => unit.unit_id),
      sourceSet: pack.manifest.source_set_hash,
    }),
    type: "validation",
    stage: "validated",
    input_ids: [pack.manifest.pack_id, ...pack.play_units.map((unit) => unit.unit_id)],
    input_hash: stableId("validation_input", {
      sourceSet: pack.manifest.source_set_hash,
      units: pack.play_units.map((unit) => unit.unit_id),
    }),
    output_ids: [],
    output_hash: "pending",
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

function dependencyGraph(pack: Pick<PackData, "spans" | "windows" | "knowledge_units" | "play_units">): DependencyGraph {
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
  for (const unit of pack.play_units) {
    for (const knowledgeId of unit.derived_from) add(`knowledge:${knowledgeId}`, `play:${unit.unit_id}`);
  }
  return graph;
}

async function buildCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: { pack: { type: "string" }, profile: { type: "string" } },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  const selectedProfile = profile(parsed.values.profile);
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
  const windowed = runWindowStage(rootSpans.length > 0 ? rootSpans : existing.spans, {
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
  const learnEvidenceSpanIds = new Set(learnWindows.flatMap((window) => window.span_ids));
  const organizationSpans = [
    ...windowed.spans,
    ...allRootSpans.filter((span) => learnEvidenceSpanIds.has(span.source_span_id)),
  ];
  const compiled = compileWindows(allWindows, organizationSpans, {
    previousUnits,
    sourceFamilies: Object.fromEntries(existing.sources.map((source) => [source.source_id, source.external_id ?? source.source_id])),
    truthBySource,
    externalIdsByWindow,
  });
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
    play_units: compiled.playUnits,
    receipts: [
      ...existing.receipts.filter((receipt) => receipt.type === "ingest" || receipt.type === "execution" || receipt.type === "evolution"),
      normalized,
      windowReceipt,
      ...compiled.stageReceipts,
    ],
  };
  const validation = validationReceipt(draft);
  const preliminary = validatePack(draft);
  validation.output_hash = stableId("validation_output", preliminary);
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
  const beforeWindowIds = new Set(previousWindows.map((window) => window.window_id));
  const afterWindowIds = new Set(allWindows.map((window) => window.window_id));
  const changedWindowNodes = [
    ...previousWindows.filter((window) => !afterWindowIds.has(window.window_id)).map((window) => `window:${window.window_id}`),
    ...allWindows.filter((window) => !beforeWindowIds.has(window.window_id)).map((window) => `window:${window.window_id}`),
  ];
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
  if (parsed.values.host !== undefined && !["claude-code", "codex"].includes(parsed.values.host)) {
    throw new Error(`INVALID_HOST:${parsed.values.host}`);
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
  emit(io, play(await readPack(packPath), request));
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
  const compiled = compileWindows(pack.windows, pack.spans);
  const updated: PackData = {
    ...pack,
    knowledge_units: compiled.units,
    relations: compiled.relations,
    contradictions: compiled.contradictions,
    rejected: compiled.rejected,
    organization: compiled.organization,
    play_units: compiled.playUnits,
    receipts: [...pack.receipts.filter((receipt) => receipt.type !== "reconciliation" && receipt.type !== "compile"), compiled.receipt],
    manifest: { ...pack.manifest, state: "compiled", updated_at: new Date().toISOString() },
  };
  await writePack(packPath, updated);
  emit(io, { units: compiled.units.length, contradictions: compiled.contradictions.length, receipt: compiled.receipt.receipt_id });
  return 0;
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
    verification: EvolutionVerification;
  };
  const decision = evaluateEvolution(payload.edit, payload.verification);
  const target = pack.play_units.find((unit) => unit.unit_id === payload.edit.unit_id);
  if (target === undefined) throw new Error(`EVOLUTION_UNIT_MISSING:${payload.edit.unit_id}`);
  let outputVersion: number | undefined;
  if (decision.status === "accepted") {
    const evolved = applyEvolutionEdit(target, payload.edit);
    pack.play_units = pack.play_units.map((unit) => unit.unit_id === target.unit_id ? evolved : unit);
    outputVersion = evolved.version;
  }
  const receipt = createEvolutionReceipt(payload.edit, payload.verification, decision, outputVersion);
  pack.receipts.push(receipt);
  await writePack(packPath, pack);
  if (decision.status === "rejected") {
    let rejected: unknown[] = [];
    try {
      rejected = await readJson<unknown[]>(join(packPath, "state", "evolution-rejected.json"));
    } catch {
      rejected = [];
    }
    await atomicWriteJson(join(packPath, "state", "evolution-rejected.json"), [
      ...rejected,
      { edit: payload.edit, verification: payload.verification, decision },
    ]);
  }
  emit(io, { decision, receipt, output_version: outputVersion });
  return decision.status === "accepted" ? 0 : 1;
}

async function evalCommand(args: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs({
    args,
    options: { pack: { type: "string" }, scenarios: { type: "string" } },
    strict: true,
  });
  const packPath = optionString(parsed.values.pack, "--pack");
  const scenariosPath = parsed.values.scenarios ?? join(process.cwd(), "evals", "fixtures", "scenarios.json");
  const pack = await readPack(packPath);
  const deterministicIntegrity = validatePack(pack);
  const declared = JSON.parse(await readFile(scenariosPath, "utf8")) as {
    schema_version: string;
    families: Array<{
      id: string;
      goal: string;
      mode: PlayMode;
      expected_unit_ids?: string[];
      min_selected?: number;
      max_selected?: number;
      min_evidence?: number;
      forbidden_action_classes?: string[];
      forbid_stale_high_risk?: boolean;
    }>;
  };
  if (declared.schema_version !== SCHEMA_VERSION || !Array.isArray(declared.families)) {
    throw new Error("EVAL_SCENARIOS_INVALID");
  }
  const results = declared.families.map((scenario) => {
    const plan = play(pack, { goal: scenario.goal, mode: scenario.mode, breadth: 16, depth: 3 });
    const selectedIds = plan.selected_units.map((unit) => unit.unit_id);
    const selectedActions = pack.knowledge_units
      .filter((unit) => selectedIds.includes(unit.unit_id))
      .map((unit) => unit.action_class);
    const failures = [
      ...((scenario.expected_unit_ids ?? []).every((id) => selectedIds.includes(id)) ? [] : ["EXPECTED_UNIT_MISSING"]),
      ...(selectedIds.length >= (scenario.min_selected ?? 0) ? [] : ["MIN_SELECTED_FAILED"]),
      ...(selectedIds.length <= (scenario.max_selected ?? Number.POSITIVE_INFINITY) ? [] : ["MAX_SELECTED_FAILED"]),
      ...(plan.evidence.length >= (scenario.min_evidence ?? 0) ? [] : ["MIN_EVIDENCE_FAILED"]),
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
      evidence_count: plan.evidence.length,
      play_receipt_id: plan.receipt_id,
    };
  });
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
