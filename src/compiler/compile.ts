import { canonicalJson, sha256, stableId } from "../domain/ids.js";
import { validatePromotion } from "../domain/validation.js";
import {
  SCHEMA_VERSION,
  type ContradictionRecord,
  type EvidenceWindow,
  type KnowledgeRelation,
  type KnowledgeUnit,
  type OrganizationIR,
  type PlayUnit,
  type RejectedCandidate,
  type SourceSpan,
  type StageReceipt,
  type TruthClass,
} from "../domain/types.js";
import { extractCandidates } from "./extract.js";
import { organizeKnowledge } from "./organize.js";
import { reconcileKnowledge } from "./reconcile.js";

export interface CompileOptions {
  sourceFamilies?: Readonly<Record<string, string>>;
  previousUnits?: readonly KnowledgeUnit[];
  truthBySource?: Readonly<Record<string, TruthClass>>;
  externalIdsByWindow?: Readonly<Record<string, string[]>>;
}

export interface CompileResult {
  units: KnowledgeUnit[];
  relations: KnowledgeRelation[];
  contradictions: ContradictionRecord[];
  rejected: RejectedCandidate[];
  organization: OrganizationIR;
  playUnits: PlayUnit[];
  stageReceipts: StageReceipt[];
  receipt: StageReceipt;
}

const PLAYABLE_KINDS = new Set(["procedure", "heuristic", "boundary", "decision", "contradiction"]);

function compilePlayUnit(
  unit: KnowledgeUnit,
  relations: readonly KnowledgeRelation[],
  compileReceiptId: string,
): PlayUnit | undefined {
  if (!PLAYABLE_KINDS.has(unit.kind)) return undefined;
  const promotion = validatePromotion(unit);
  if (!promotion.ok) return undefined;
  const supportingUnits = relations
    .filter((relation) => relation.to_unit_id === unit.unit_id && relation.kind === "supports")
    .map((relation) => relation.from_unit_id);
  const contradictingUnits = relations
    .filter((relation) => relation.kind === "contradicts" && [relation.from_unit_id, relation.to_unit_id].includes(unit.unit_id))
    .map((relation) => relation.from_unit_id === unit.unit_id ? relation.to_unit_id : relation.from_unit_id);
  const stopConditions = unit.stop_conditions.length > 0
    ? unit.stop_conditions
    : unit.kind === "boundary"
      ? [unit.statement]
      : [];
  const moves = unit.moves.length > 0 ? unit.moves : [unit.statement];
  if (stopConditions.length === 0) return undefined;
  return {
    schema_version: SCHEMA_VERSION,
    unit_id: unit.unit_id,
    version: unit.version,
    kind: unit.kind,
    status: "active",
    intent: unit.statement,
    signals: unit.tags.filter((tag) => !tag.startsWith("contradicts=")),
    inputs: [],
    preconditions: unit.preconditions,
    contraindications: unit.contraindications,
    moves,
    stop_conditions: stopConditions,
    outputs: [`${unit.kind}_result`],
    boundaries: unit.kind === "boundary" ? [unit.statement] : [],
    known_failures: unit.known_failures,
    alternatives: unit.alternatives,
    evidence_refs: unit.evidence_refs,
    supporting_units: supportingUnits.sort(),
    contradicting_units: [...new Set(contradictingUnits)].sort(),
    dependencies: relations
      .filter((relation) => relation.from_unit_id === unit.unit_id && relation.kind === "depends_on")
      .map((relation) => relation.to_unit_id)
      .sort(),
    confidence: unit.confidence,
    truth_class: unit.truth_class,
    freshness: unit.freshness,
    coverage: unit.confidence.completeness,
    action_class: unit.action_class,
    risk_class: unit.risk_class,
    derived_from: [unit.unit_id],
    supersedes: unit.supersedes,
    compile_receipt_id: compileReceiptId,
  };
}

export function compileWindows(
  windows: readonly EvidenceWindow[],
  spans: readonly SourceSpan[],
  options: CompileOptions = {},
): CompileResult {
  const currentWindowIds = new Set(windows.map((window) => window.window_id));
  const reusableUnits = (options.previousUnits ?? []).filter((unit) =>
    unit.derived_from.length > 0 && unit.derived_from.every((windowId) => currentWindowIds.has(windowId))
  );
  const reusedWindowIds = new Set(reusableUnits.flatMap((unit) => unit.derived_from));
  const windowsToExtract = windows.filter((window) => !reusedWindowIds.has(window.window_id));
  const extracted = extractCandidates(windowsToExtract, options.sourceFamilies, {
    ...(options.truthBySource === undefined ? {} : { truthBySource: options.truthBySource }),
    ...(options.externalIdsByWindow === undefined ? {} : { externalIdsByWindow: options.externalIdsByWindow }),
  });
  const reconciled = reconcileKnowledge([
    ...reusableUnits.map((unit) => ({ ...unit, status: "candidate" as const })),
    ...extracted.candidates,
  ]);
  const now = new Date().toISOString();
  const stageReceipt = (
    stage: string,
    type: StageReceipt["type"],
    inputIds: string[],
    outputIds: string[],
    payload: unknown,
    metrics: Record<string, number>,
  ): StageReceipt => ({
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", { type, stage, inputIds, outputIds, payload }),
    type,
    stage,
    input_ids: inputIds,
    input_hash: stableId("input", inputIds),
    output_ids: outputIds,
    output_hash: sha256(canonicalJson(payload)),
    config_hash: stableId("config", { extractor: "deterministic-baseline-v1", stage }),
    provider_snapshots: [{ provider: "deterministic-baseline", version: "1", available: true }],
    degradation_flags: [],
    created_at: now,
    metrics,
    errors: [],
  });
  const extractionReceipt = stageReceipt(
    "extracted",
    "pass",
    windowsToExtract.map((window) => window.window_id),
    [...extracted.candidates.map((unit) => unit.unit_id), ...extracted.rejected.map((item) => item.unit_id)],
    extracted,
    {
      candidates: extracted.candidates.length,
      rejected: extracted.rejected.length,
      extracted_windows: windowsToExtract.length,
      reused_units: reusableUnits.length,
    },
  );
  const reconciliationReceipt = stageReceipt(
    "reconciled",
    "reconciliation",
    extracted.candidates.map((unit) => unit.unit_id),
    [
      ...reconciled.units.map((unit) => unit.unit_id),
      ...reconciled.relations.map((relation) => relation.relation_id),
      ...reconciled.contradictions.map((item) => item.contradiction_id),
    ],
    reconciled,
    {
      units: reconciled.units.length,
      relations: reconciled.relations.length,
      contradictions: reconciled.contradictions.length,
    },
  );
  const compileReceiptId = stableId("receipt", {
    type: "compile",
    windows: windows.map((window) => window.window_id),
    units: reconciled.units.map((unit) => unit.unit_id),
  });
  const units = reconciled.units.map((unit) => ({
    ...unit,
    status: validatePromotion(unit).ok ? "active" as const : "candidate" as const,
  }));
  const playUnits = units
    .map((unit) => compilePlayUnit(unit, reconciled.relations, compileReceiptId))
    .filter((unit): unit is PlayUnit => unit !== undefined)
    .sort((left, right) => left.unit_id.localeCompare(right.unit_id));
  const organization = organizeKnowledge(spans, units, reconciled.relations, reconciled.contradictions);
  const organizationReceipt = stageReceipt(
    "organized",
    "pass",
    units.map((unit) => unit.unit_id),
    [
      ...organization.taxonomy.map((node) => node.node_id),
      ...organization.communities.map((community) => community.community_id),
      ...organization.summaries.map((summary) => summary.summary_id),
    ],
    organization,
    {
      taxonomy_nodes: organization.taxonomy.length,
      communities: organization.communities.length,
      summaries: organization.summaries.length,
      coverage_ratio: organization.coverage.coverage_ratio,
    },
  );
  const receipt: StageReceipt = {
    schema_version: SCHEMA_VERSION,
    receipt_id: compileReceiptId,
    type: "compile",
    stage: "compiled",
    input_ids: windows.map((window) => window.window_id),
    input_hash: stableId("input", windows.map((window) => window.input_hash)),
    output_ids: [...units.map((unit) => unit.unit_id), ...playUnits.map((unit) => unit.unit_id)],
    output_hash: sha256(canonicalJson({ units, relations: reconciled.relations, playUnits, organization })),
    config_hash: stableId("config", { extractor: "deterministic-baseline-v1" }),
    provider_snapshots: [{ provider: "deterministic-baseline", version: "1", available: true }],
    degradation_flags: [],
    created_at: now,
    metrics: {
      windows: windows.length,
      extracted_windows: windowsToExtract.length,
      reused_units: reusableUnits.length,
      candidates: extracted.candidates.length,
      units: units.length,
      play_units: playUnits.length,
      contradictions: reconciled.contradictions.length,
      rejected: extracted.rejected.length,
      coverage_ratio: organization.coverage.coverage_ratio,
    },
    errors: [],
  };
  return {
    units,
    relations: reconciled.relations,
    contradictions: reconciled.contradictions,
    rejected: extracted.rejected,
    organization,
    playUnits,
    stageReceipts: [extractionReceipt, reconciliationReceipt, organizationReceipt, receipt],
    receipt,
  };
}
