import { stableId } from "../domain/ids.js";
import type { ContradictionRecord, KnowledgeRelation, KnowledgeUnit } from "../domain/types.js";

export interface ReconciliationResult {
  units: KnowledgeUnit[];
  relations: KnowledgeRelation[];
  contradictions: ContradictionRecord[];
}

export function reconcileKnowledge(candidates: readonly KnowledgeUnit[]): ReconciliationResult {
  const byCanonical = new Map<string, KnowledgeUnit>();
  for (const candidate of candidates) {
    const key = candidate.unit_id;
    const existing = byCanonical.get(key);
    if (!existing) {
      byCanonical.set(key, { ...candidate });
      continue;
    }
    const evidenceRefs = [...new Set([...existing.evidence_refs, ...candidate.evidence_refs])].sort();
    const sourceFamilyIds = [...new Set([...existing.source_family_ids, ...candidate.source_family_ids])].sort();
    byCanonical.set(key, {
      ...existing,
      evidence_refs: evidenceRefs,
      source_family_ids: sourceFamilyIds,
      derived_from: [...new Set([...existing.derived_from, ...candidate.derived_from])].sort(),
      ...((existing.external_ids ?? candidate.external_ids) === undefined ? {} : {
        external_ids: [...new Set([...(existing.external_ids ?? []), ...(candidate.external_ids ?? [])])].sort(),
      }),
      truth_class: sourceFamilyIds.length > 1 ? "corroborated" : "source_claim",
      confidence: {
        ...existing.confidence,
        source_support: evidenceRefs.length,
        source_diversity: sourceFamilyIds.length,
      },
    });
  }

  const units = [...byCanonical.values()].sort((left, right) => left.unit_id.localeCompare(right.unit_id));
  const relations: KnowledgeRelation[] = [];
  const contradictions: ContradictionRecord[] = [];
  const byStatement = new Map(units.map((unit) => [unit.normalized_statement, unit]));
  const byAlias = new Map<string, KnowledgeUnit[]>();
  for (const unit of units) {
    for (const alias of new Set([unit.normalized_statement, unit.title.normalize("NFKC").toLocaleLowerCase("en").replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/gu, " ").trim()])) {
      byAlias.set(alias, [...(byAlias.get(alias) ?? []), unit]);
    }
  }

  for (const unit of units) {
    const typedTargets = unit.tags
      .map((tag) => /^relation:(depends_on|precedes|supports)=(.+)$/u.exec(tag))
      .filter((match): match is RegExpExecArray => match !== null);
    for (const match of typedTargets) {
      const kind = match[1] as "depends_on" | "precedes" | "supports";
      const target = match[2] ?? "";
      for (const other of byAlias.get(target) ?? []) {
        if (other.unit_id === unit.unit_id) continue;
        const relationId = stableId("relation", { kind, from: unit.unit_id, to: other.unit_id });
        if (relations.some((relation) => relation.relation_id === relationId)) continue;
        relations.push({
          schema_version: unit.schema_version,
          relation_id: relationId,
          kind,
          from_unit_id: unit.unit_id,
          to_unit_id: other.unit_id,
          evidence_refs: [...new Set([...unit.evidence_refs, ...other.evidence_refs])].sort(),
          confidence: 1,
          derived: false,
        });
      }
    }
    const targets = unit.tags
      .filter((tag) => tag.startsWith("contradicts="))
      .map((tag) => tag.slice("contradicts=".length));
    for (const target of targets) {
      const other = byStatement.get(target);
      if (!other || other.unit_id === unit.unit_id) continue;
      const evidenceRefs = [...new Set([...unit.evidence_refs, ...other.evidence_refs])].sort();
      const pair = [unit.unit_id, other.unit_id].sort();
      const contradictionId = stableId("contradiction", pair);
      if (contradictions.some((item) => item.contradiction_id === contradictionId)) continue;
      contradictions.push({
        contradiction_id: contradictionId,
        left_unit_id: pair[0] ?? unit.unit_id,
        right_unit_id: pair[1] ?? other.unit_id,
        evidence_refs: evidenceRefs,
        status: "unresolved",
        note: "Explicit contradiction retained for contextual resolution.",
      });
      relations.push({
        schema_version: unit.schema_version,
        relation_id: stableId("relation", { kind: "contradicts", from: unit.unit_id, to: other.unit_id }),
        kind: "contradicts",
        from_unit_id: unit.unit_id,
        to_unit_id: other.unit_id,
        evidence_refs: evidenceRefs,
        confidence: 1,
        derived: false,
      });
      unit.truth_class = "contested";
      other.truth_class = "contested";
    }
  }

  return {
    units,
    relations: relations.sort((left, right) => left.relation_id.localeCompare(right.relation_id)),
    contradictions: contradictions.sort((left, right) => left.contradiction_id.localeCompare(right.contradiction_id)),
  };
}
