import { stableId } from "../domain/ids.js";
import {
  SCHEMA_VERSION,
  type EvidenceItem,
  type KnowledgeUnit,
  type PackData,
  type PlayPlan,
  type PlayRequest,
} from "../domain/types.js";
import { expandGraph, searchBuiltIn, type RetrievalCandidate } from "../index/builtin-hybrid.js";
import { routePlayMode } from "./router.js";

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))];
}

function clampInteger(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  const candidate = value ?? fallback;
  if (!Number.isFinite(candidate)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(candidate)));
}

function selectedKnowledge(pack: PackData, candidates: readonly RetrievalCandidate[]): KnowledgeUnit[] {
  const byId = new Map(pack.knowledge_units.map((unit) => [unit.unit_id, unit]));
  return candidates.map((candidate) => byId.get(candidate.unit_id)).filter((unit): unit is KnowledgeUnit => unit !== undefined);
}

function evidenceFor(pack: PackData, units: readonly KnowledgeUnit[]): EvidenceItem[] {
  const spanMap = new Map(pack.spans.map((span) => [span.source_span_id, span]));
  const result = new Map<string, EvidenceItem>();
  for (const unit of units) {
    for (const spanId of unit.evidence_refs) {
      const span = spanMap.get(spanId);
      if (!span || result.has(spanId)) continue;
      result.set(spanId, {
        source_span_id: spanId,
        source_id: span.source_id,
        locator: span.locator,
        excerpt: span.text.slice(0, 500),
        truth_class: unit.truth_class,
        freshness: unit.freshness,
      });
    }
  }
  return [...result.values()].sort((left, right) => left.source_span_id.localeCompare(right.source_span_id));
}

export function play(pack: PackData, request: PlayRequest): PlayPlan {
  const route = routePlayMode(request);
  const depth = clampInteger(request.depth, 2, 0, 5);
  const breadth = clampInteger(request.breadth, 8, 1, 50);
  const lexical = searchBuiltIn(pack, request.goal, breadth, route.mode);
  const candidates = ["trace", "compose", "compare"].includes(route.mode)
    ? expandGraph(pack, lexical, depth)
    : lexical;
  const units = selectedKnowledge(pack, candidates);
  const selectedPlay = pack.play_units.filter((unit) => candidates.some((candidate) => candidate.unit_id === unit.unit_id));
  const evidence = evidenceFor(pack, units);
  const relevantUnitIds = new Set(units.map((unit) => unit.unit_id));
  const relevantContradictions = pack.contradictions.filter((contradiction) =>
    route.mode === "audit"
    || route.mode === "compare"
    || relevantUnitIds.has(contradiction.left_unit_id)
    || relevantUnitIds.has(contradiction.right_unit_id));
  const uncertainty = unique([
    ...units.filter((unit) => unit.freshness === "stale").map((unit) => `stale evidence: ${unit.unit_id}`),
    ...units.filter((unit) => unit.truth_class === "contested").map((unit) => `contested claim: ${unit.unit_id}`),
    ...pack.manifest.degradation_flags.map((flag) => `${flag.code}: ${flag.reason}`),
  ]);
  const selectedUnits = candidates.map((candidate) => ({
    unit_id: candidate.unit_id,
    score: Number(candidate.score.toFixed(6)),
    reasons: candidate.reasons,
  }));
  const receiptId = stableId("receipt", {
    type: "play",
    pack: pack.manifest.pack_id,
    request,
    mode: route.mode,
    selected: selectedUnits.map((unit) => unit.unit_id),
    evidence: evidence.map((item) => item.source_span_id),
  });

  return {
    schema_version: SCHEMA_VERSION,
    receipt_id: receiptId,
    normalized_goal: request.goal.normalize("NFKC").trim().replace(/\s+/gu, " "),
    mode: route.mode,
    mode_inferred: route.inferred,
    routing_reasons: route.reasons,
    selected_units: selectedUnits,
    evidence,
    moves: unique(selectedPlay.flatMap((unit) => unit.moves)),
    preconditions: unique(selectedPlay.flatMap((unit) => unit.preconditions)),
    contraindications: unique(selectedPlay.flatMap((unit) => unit.contraindications)),
    constraints: request.constraints ?? [],
    stop_conditions: unique(selectedPlay.flatMap((unit) => unit.stop_conditions)),
    expected_outputs: unique(selectedPlay.flatMap((unit) => unit.outputs)),
    uncertainty,
    unresolved_contradictions: relevantContradictions
      .filter((contradiction) => contradiction.status === "unresolved")
      .map((contradiction) => contradiction.contradiction_id),
    follow_up_questions: ["trace", "compare"].includes(route.mode) && depth > 0
      ? ["Which unresolved edge should be expanded next within the remaining budget?"]
      : [],
    degradation_flags: pack.manifest.degradation_flags,
    budgets: { depth, breadth },
    read_only: true,
  };
}
