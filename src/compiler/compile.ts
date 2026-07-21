import { canonicalJson, sha256, stableId } from "../domain/ids.js";
import { projectPlayUnit } from "../domain/governance.js";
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
import { extractCandidates, type ExtractionResult } from "./extract.js";
import { organizeKnowledge } from "./organize.js";
import { reconcileKnowledge } from "./reconcile.js";

export interface CompileOptions {
  sourceFamilies?: Readonly<Record<string, string>>;
  previousUnits?: readonly KnowledgeUnit[];
  truthBySource?: Readonly<Record<string, TruthClass>>;
  truthByWindow?: Readonly<Record<string, TruthClass>>;
  externalIdsByWindow?: Readonly<Record<string, string[]>>;
  preExtracted?: ExtractionResult;
  invalidatedUnitIds?: ReadonlySet<string>;
  extractionMetrics?: { extractedWindows: number; reusedUnits: number };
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

export function compileWindows(
  windows: readonly EvidenceWindow[],
  spans: readonly SourceSpan[],
  options: CompileOptions = {},
): CompileResult {
  const currentWindowIds = new Set(windows.map((window) => window.window_id));
  const reusableUnits = (options.previousUnits ?? []).filter((unit) =>
    unit.derived_from.length > 0 && unit.derived_from.every((windowId) => currentWindowIds.has(windowId))
    && !options.invalidatedUnitIds?.has(unit.unit_id)
  );
  const reusedWindowIds = new Set(reusableUnits.flatMap((unit) => unit.derived_from));
  const windowsToExtract = windows.filter((window) => !reusedWindowIds.has(window.window_id));
  const extracted = options.preExtracted ?? extractCandidates(windowsToExtract, options.sourceFamilies, {
    ...(options.truthBySource === undefined ? {} : { truthBySource: options.truthBySource }),
    ...(options.truthByWindow === undefined ? {} : { truthByWindow: options.truthByWindow }),
    ...(options.externalIdsByWindow === undefined ? {} : { externalIdsByWindow: options.externalIdsByWindow }),
  });
  const extractedWindowCount = options.extractionMetrics?.extractedWindows ?? windowsToExtract.length;
  const reusedUnitCount = options.extractionMetrics?.reusedUnits ?? reusableUnits.length;
  const reconciliationInputs: KnowledgeUnit[] = [
    ...reusableUnits.map((unit) => ({ ...unit, status: "candidate" as const })),
    ...extracted.candidates,
  ];
  const reconciled = reconcileKnowledge(reconciliationInputs);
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
      extracted_windows: extractedWindowCount,
      reused_units: reusedUnitCount,
    },
  );
  const reconciliationReceipt = {
    ...stageReceipt(
      "reconciled",
      "reconciliation",
      reconciliationInputs.map((unit) => unit.unit_id),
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
    ),
    input_hash: sha256(canonicalJson(reconciliationInputs)),
  };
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
    .map((unit) => validatePromotion(unit).ok ? projectPlayUnit(unit, reconciled.relations, compileReceiptId) : undefined)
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
      extracted_windows: extractedWindowCount,
      reused_units: reusedUnitCount,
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
