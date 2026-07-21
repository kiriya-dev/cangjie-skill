import { canonicalJson, sha256, stableId } from "./ids.js";
import {
  SCHEMA_VERSION,
  type ActionClass,
  type KnowledgeRelation,
  type KnowledgeUnit,
  type PackData,
  type PlayUnit,
  type UnitKind,
} from "./types.js";

const CONTRACT_KINDS = new Set<UnitKind>(["procedure", "heuristic", "boundary", "decision"]);
const PLAYABLE_KINDS = new Set<UnitKind>(["procedure", "heuristic", "boundary", "decision", "contradiction"]);

export function normalizeKnowledgeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export interface KnowledgeIdentityFields {
  kind: UnitKind;
  normalized_statement: string;
  preconditions: readonly string[];
  contraindications: readonly string[];
  moves: readonly string[];
  stop_conditions: readonly string[];
  known_failures: readonly string[];
  alternatives: readonly string[];
  action_class: ActionClass;
}

export function knowledgeUnitId(unit: KnowledgeIdentityFields): string {
  const contract = CONTRACT_KINDS.has(unit.kind)
    ? {
        statement: unit.normalized_statement,
        preconditions: unit.preconditions.map(normalizeKnowledgeText),
        contraindications: unit.contraindications.map(normalizeKnowledgeText),
        moves: unit.moves.map(normalizeKnowledgeText),
        stopConditions: unit.stop_conditions.map(normalizeKnowledgeText),
        knownFailures: unit.known_failures.map(normalizeKnowledgeText),
        alternatives: unit.alternatives.map(normalizeKnowledgeText),
        actionClass: unit.action_class,
      }
    : { statement: unit.normalized_statement };
  return stableId("unit", { kind: unit.kind, contract });
}

export function projectPlayUnit(
  unit: KnowledgeUnit,
  relations: readonly KnowledgeRelation[],
  compileReceiptId: string,
): PlayUnit | undefined {
  if (!PLAYABLE_KINDS.has(unit.kind)) return undefined;
  const stopConditions = unit.stop_conditions.length > 0
    ? unit.stop_conditions
    : unit.kind === "boundary"
      ? [unit.statement]
      : [];
  if (stopConditions.length === 0) return undefined;
  const supportingUnits = relations
    .filter((relation) => relation.to_unit_id === unit.unit_id && relation.kind === "supports")
    .map((relation) => relation.from_unit_id);
  const contradictingUnits = relations
    .filter((relation) => relation.kind === "contradicts" && [relation.from_unit_id, relation.to_unit_id].includes(unit.unit_id))
    .map((relation) => relation.from_unit_id === unit.unit_id ? relation.to_unit_id : relation.from_unit_id);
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
    moves: unit.moves.length > 0 ? unit.moves : [unit.statement],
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

export function packArtifactHash(pack: PackData): string {
  return sha256(canonicalJson({
    manifest: {
      schema_version: pack.manifest.schema_version,
      compiler_version: pack.manifest.compiler_version,
      pack_id: pack.manifest.pack_id,
      source_set_hash: pack.manifest.source_set_hash,
      profile: pack.manifest.profile,
      providers: pack.manifest.providers,
      degradation_flags: pack.manifest.degradation_flags,
    },
    sources: pack.sources,
    spans: pack.spans,
    windows: pack.windows,
    knowledge_units: pack.knowledge_units,
    relations: pack.relations,
    contradictions: pack.contradictions,
    rejected: pack.rejected,
    organization: pack.organization,
    play_units: pack.play_units,
  }));
}
