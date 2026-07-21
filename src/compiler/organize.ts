import { stableId } from "../domain/ids.js";
import type {
  ContradictionRecord,
  KnowledgeRelation,
  KnowledgeUnit,
  OrganizationIR,
  SourceSpan,
  TaxonomyNode,
} from "../domain/types.js";

export function organizeKnowledge(
  spans: readonly SourceSpan[],
  units: readonly KnowledgeUnit[],
  _relations: readonly KnowledgeRelation[],
  contradictions: readonly ContradictionRecord[],
): OrganizationIR {
  const taxonomyByLabel = new Map<string, TaxonomyNode>();
  for (const unit of units) {
    const label = unit.tags.find((tag) => !tag.startsWith("contradicts=")) ?? unit.kind;
    const existing = taxonomyByLabel.get(label);
    if (existing) {
      existing.unit_ids = [...new Set([...existing.unit_ids, unit.unit_id])].sort();
    } else {
      taxonomyByLabel.set(label, {
        node_id: stableId("taxonomy", label),
        label,
        unit_ids: [unit.unit_id],
        status: "proposed",
      });
    }
  }
  const taxonomy = [...taxonomyByLabel.values()].sort((left, right) => left.label.localeCompare(right.label));
  const communities = taxonomy.map((node) => ({
    community_id: stableId("community", node.node_id),
    label: node.label,
    unit_ids: node.unit_ids,
    representative_evidence: [...new Set(
      units.filter((unit) => node.unit_ids.includes(unit.unit_id)).flatMap((unit) => unit.evidence_refs),
    )].slice(0, 5),
    level: 0,
  }));
  const summaries = [
    ...communities.map((community) => ({
      summary_id: stableId("summary", community.community_id),
      level: "community" as const,
      label: community.label,
      unit_ids: community.unit_ids,
      evidence_refs: community.representative_evidence,
      text: units
        .filter((unit) => community.unit_ids.includes(unit.unit_id))
        .map((unit) => unit.statement)
        .slice(0, 5)
        .join(" "),
    })),
    {
      summary_id: stableId("summary", { level: "corpus", units: units.map((unit) => unit.unit_id) }),
      level: "corpus" as const,
      label: "Corpus overview",
      unit_ids: units.map((unit) => unit.unit_id),
      evidence_refs: [...new Set(units.flatMap((unit) => unit.evidence_refs))].slice(0, 20),
      text: units.map((unit) => unit.title).slice(0, 20).join("; "),
    },
  ];
  const covered = new Set(units.flatMap((unit) => unit.evidence_refs));
  const uncoveredSpanIds = spans.map((span) => span.source_span_id).filter((id) => !covered.has(id)).sort();
  const incompleteProcedureIds = units
    .filter((unit) => unit.kind === "procedure" && (unit.moves.length === 0 || unit.stop_conditions.length === 0))
    .map((unit) => unit.unit_id)
    .sort();
  return {
    taxonomy,
    communities,
    summaries,
    coverage: {
      source_span_count: spans.length,
      covered_span_count: spans.length - uncoveredSpanIds.length,
      coverage_ratio: spans.length === 0 ? 1 : (spans.length - uncoveredSpanIds.length) / spans.length,
      uncovered_span_ids: uncoveredSpanIds,
      unresolved_contradiction_ids: contradictions
        .filter((contradiction) => contradiction.status === "unresolved")
        .map((contradiction) => contradiction.contradiction_id),
      incomplete_procedure_ids: incompleteProcedureIds,
    },
  };
}
