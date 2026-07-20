import type { KnowledgeUnit, PackData, PlayMode } from "../domain/types.js";

export interface RetrievalCandidate {
  unit_id: string;
  score: number;
  reasons: string[];
  view: "lexical" | "graph";
  provider: "builtin-hybrid";
}

function cjkTokens(value: string): string[] {
  const characters = [...value.matchAll(/[\u3400-\u9fff]/gu)].map((match) => match[0]);
  return [...characters, ...characters.slice(0, -1).map((character, index) => `${character}${characters[index + 1] ?? ""}`)];
}

export function tokenize(value: string): string[] {
  const words = value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...words.filter((word) => !/[\u3400-\u9fff]/u.test(word)), ...cjkTokens(value)];
}

function documentText(unit: KnowledgeUnit, pack: PackData): string {
  const play = pack.play_units.find((candidate) => candidate.unit_id === unit.unit_id);
  const summaryText = pack.organization.summaries
    .filter((summary) => summary.unit_ids.includes(unit.unit_id))
    .map((summary) => summary.text)
    .join(" ");
  return [
    unit.title,
    unit.statement,
    unit.tags.join(" "),
    unit.preconditions.join(" "),
    unit.stop_conditions.join(" "),
    play?.intent ?? "",
    play?.signals.join(" ") ?? "",
    play?.moves.join(" ") ?? "",
    summaryText,
  ].join(" ");
}

function modeBoost(mode: PlayMode, unit: KnowledgeUnit): number {
  if (mode === "apply" && ["procedure", "heuristic", "decision"].includes(unit.kind)) return 1.5;
  if (mode === "audit" && ["boundary", "contradiction", "claim"].includes(unit.kind)) return 1.35;
  if (mode === "compare" && ["contradiction", "claim", "decision"].includes(unit.kind)) return 1.3;
  if (mode === "learn" && ["concept", "case", "question", "procedure"].includes(unit.kind)) return 1.25;
  if (mode === "trace" && ["event", "actor", "procedure", "claim"].includes(unit.kind)) return 1.2;
  return 1;
}

export function searchBuiltIn(
  pack: PackData,
  query: string,
  breadth: number,
  mode: PlayMode,
  allowedUnitIds?: ReadonlySet<string>,
): RetrievalCandidate[] {
  const queryTokens = tokenize(query);
  const documents = pack.knowledge_units
    .filter((unit) => unit.status === "active" || unit.status === "candidate")
    .filter((unit) => allowedUnitIds === undefined || allowedUnitIds.has(unit.unit_id))
    .map((unit) => ({ unit, tokens: tokenize(documentText(unit, pack)) }));
  const documentFrequency = new Map<string, number>();
  for (const document of documents) {
    for (const token of new Set(document.tokens)) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }
  const averageLength = documents.length === 0
    ? 1
    : documents.reduce((total, document) => total + document.tokens.length, 0) / documents.length;
  const scored = documents.map(({ unit, tokens }) => {
    const frequencies = new Map<string, number>();
    tokens.forEach((token) => frequencies.set(token, (frequencies.get(token) ?? 0) + 1));
    let score = 0;
    const reasons: string[] = [];
    for (const token of queryTokens) {
      const frequency = frequencies.get(token) ?? 0;
      if (frequency === 0) continue;
      const df = documentFrequency.get(token) ?? 0;
      const idf = Math.log(1 + (documents.length - df + 0.5) / (df + 0.5));
      const normalizedTf = (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * tokens.length / averageLength));
      score += idf * normalizedTf;
      reasons.push(`lexical:${token}`);
    }
    score *= modeBoost(mode, unit);
    if (score > 0 && mode === "audit" && (unit.freshness === "stale" || unit.truth_class === "contested")) {
      score += 1;
      reasons.push(`audit:${unit.freshness === "stale" ? "stale" : "contested"}`);
    }
    return { unit_id: unit.unit_id, score, reasons, view: "lexical" as const, provider: "builtin-hybrid" as const };
  });
  return scored
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.unit_id.localeCompare(right.unit_id))
    .slice(0, breadth);
}

export function expandGraph(
  pack: PackData,
  seeds: readonly RetrievalCandidate[],
  depth: number,
  allowedUnitIds?: ReadonlySet<string>,
  limit = Number.POSITIVE_INFINITY,
): RetrievalCandidate[] {
  const candidates = new Map(seeds.map((candidate) => [candidate.unit_id, candidate]));
  let frontier = seeds.map((candidate) => candidate.unit_id);
  for (let level = 1; level <= depth && frontier.length > 0; level += 1) {
    const next: string[] = [];
    for (const unitId of frontier.sort()) {
      const relationNeighbors = pack.relations
        .filter((relation) => relation.from_unit_id === unitId || relation.to_unit_id === unitId)
        .map((relation) => relation.from_unit_id === unitId ? relation.to_unit_id : relation.from_unit_id);
      const play = pack.play_units.find((unit) => unit.unit_id === unitId);
      const neighbors = [...new Set([
        ...relationNeighbors,
        ...(play?.dependencies ?? []),
        ...(play?.supporting_units ?? []),
        ...(play?.contradicting_units ?? []),
      ])].sort();
      for (const neighbor of neighbors) {
        if (allowedUnitIds !== undefined && !allowedUnitIds.has(neighbor)) continue;
        if (candidates.has(neighbor)) continue;
        candidates.set(neighbor, {
          unit_id: neighbor,
          score: Math.max(0.01, 1 / (level + 1)),
          reasons: [`graph:expanded-from:${unitId}:depth:${level}`],
          view: "graph",
          provider: "builtin-hybrid",
        });
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return [...candidates.values()]
    .sort((left, right) => right.score - left.score || left.unit_id.localeCompare(right.unit_id))
    .slice(0, limit);
}
