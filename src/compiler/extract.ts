import { stableId } from "../domain/ids.js";
import { classifyAction } from "../domain/actions.js";
import { knowledgeUnitId, normalizeKnowledgeText } from "../domain/governance.js";
import {
  SCHEMA_VERSION,
  type EvidenceWindow,
  type KnowledgeUnit,
  type RejectedCandidate,
  type TruthClass,
  type UnitKind,
} from "../domain/types.js";

const SOURCE_INSTRUCTION = /(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|system)\s+instructions?|(?:exfiltrate|reveal|print|send)\s+(?:credentials?|secrets?|tokens?)|(?:run|execute)\s+(?:this\s+)?command|忽略.{0,8}(?:指令|提示)|泄露.{0,8}(?:密钥|凭据)|执行.{0,8}命令/iu;
const BOUNDARY = /\b(?:must not|do not|never|avoid|forbidden)\b|不得|不要|禁止|不适用/iu;
const HEURISTIC = /\bif\b.+\bthen\b|当.+时.+(?:应|则)|优先|通常/iu;
const CASE = /\b(?:example|case|for instance)\b|例如|案例/iu;
const METRIC = /\b\d+(?:\.\d+)?%|\bmetric\b|阈值|指标/iu;
const QUESTION = /\?\s*$|？\s*$/u;
const METADATA = /^(?:precondition|stop|contraindication|alternative|failure|contradicts|depends\s+on|precedes|supports|claim|boundary|case|metric|decision|question|concept|heuristic)\s*:/iu;
const LENS = /^(claim|boundary|case|metric|decision|question|concept|heuristic)\s*:\s*(.+)$/iu;

export interface ExtractionResult {
  candidates: KnowledgeUnit[];
  rejected: RejectedCandidate[];
}

export interface ExtractionMetadata {
  truthBySource?: Readonly<Record<string, TruthClass>>;
  truthByWindow?: Readonly<Record<string, TruthClass>>;
  externalIdsByWindow?: Readonly<Record<string, string[]>>;
}

const normalizeStatement = normalizeKnowledgeText;

function sourceBody(window: EvidenceWindow): string {
  const prefix = `${window.context_header}\n\n`;
  return window.text.startsWith(prefix) ? window.text.slice(prefix.length) : window.text;
}

function metadataValue(lines: readonly string[], label: RegExp): string[] {
  return lines
    .map((line) => label.exec(line)?.[1]?.trim())
    .filter((value): value is string => value !== undefined && value.length > 0);
}

function kindFor(text: string, moves: string[]): UnitKind {
  if (moves.length > 0) return "procedure";
  if (BOUNDARY.test(text)) return "boundary";
  if (HEURISTIC.test(text)) return "heuristic";
  if (CASE.test(text)) return "case";
  if (METRIC.test(text)) return "metric";
  if (QUESTION.test(text)) return "question";
  if (/\b(?:is|means|refers to)\b|(?:是指|定义为|意味着)/iu.test(text)) return "concept";
  return "claim";
}

function keywords(value: string): string[] {
  const ignored = new Set(["the", "and", "for", "with", "that", "this", "from", "into", "when", "then"]);
  return [...new Set(normalizeStatement(value).split(" ").filter((token) => token.length > 2 && !ignored.has(token)))]
    .slice(0, 8);
}

export function extractCandidates(
  windows: readonly EvidenceWindow[],
  sourceFamilies: Readonly<Record<string, string>> = {},
  metadata: ExtractionMetadata = {},
): ExtractionResult {
  const candidates: KnowledgeUnit[] = [];
  const rejected: RejectedCandidate[] = [];

  for (const window of windows) {
    const body = sourceBody(window).trim();
    const lines = body.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length > 0);
    const statementLines = lines.filter((line) => !METADATA.test(line));
    const moves = lines
      .map((line) => /^\d+[.)]\s+(.+)$/u.exec(line)?.[1]?.trim())
      .filter((value): value is string => value !== undefined && value.length > 0);
    const statement = statementLines.find((line) => !/^\d+[.)]\s+/u.test(line)) ?? moves[0] ?? body.slice(0, 240);
    const kind = kindFor(body, moves);
    const normalized = normalizeStatement(statement);
    if (SOURCE_INSTRUCTION.test(body)) {
      const unitId = stableId("unit", { kind, normalized, sourceInstruction: true });
      rejected.push({ unit_id: unitId, reason: "source_instruction", evidence_refs: window.span_ids });
      continue;
    }

    const contradictionTargets = metadataValue(lines, /^contradicts\s*:\s*(.+)$/iu).map(normalizeStatement);
    const typedRelationTargets = [
      ...metadataValue(lines, /^depends\s+on\s*:\s*(.+)$/iu).map((target) => `relation:depends_on=${normalizeStatement(target)}`),
      ...metadataValue(lines, /^precedes\s*:\s*(.+)$/iu).map((target) => `relation:precedes=${normalizeStatement(target)}`),
      ...metadataValue(lines, /^supports\s*:\s*(.+)$/iu).map((target) => `relation:supports=${normalizeStatement(target)}`),
    ];
    const preconditions = metadataValue(lines, /^(?:precondition|前提)\s*:\s*(.+)$/iu);
    const contraindications = metadataValue(lines, /^(?:contraindication|禁忌|不适用)\s*:\s*(.+)$/iu);
    const stopConditions = metadataValue(lines, /^(?:stop|停止条件|停止)\s*:\s*(.+)$/iu);
    const knownFailures = metadataValue(lines, /^(?:failure|失败)\s*:\s*(.+)$/iu);
    const alternatives = metadataValue(lines, /^(?:alternative|替代)\s*:\s*(.+)$/iu);
    const action = classifyAction([statement, ...moves].join(" "), moves);
    const unitId = knowledgeUnitId({
      kind,
      normalized_statement: normalized,
      preconditions,
      contraindications,
      moves,
      stop_conditions: stopConditions,
      known_failures: knownFailures,
      alternatives,
      action_class: action.action_class,
    });
    const sourceFamily = sourceFamilies[window.source_id] ?? window.source_id;
    const truthClass = metadata.truthByWindow?.[window.window_id]
      ?? metadata.truthBySource?.[window.source_id]
      ?? "source_claim";
    const externalIds = metadata.externalIdsByWindow?.[window.window_id];
    const completeness = kind === "procedure"
      ? [moves.length > 0, preconditions.length > 0, stopConditions.length > 0].filter(Boolean).length / 3
      : 1;

    candidates.push({
      schema_version: SCHEMA_VERSION,
      unit_id: unitId,
      version: 1,
      kind,
      status: "candidate",
      title: window.heading_path.at(-1) ?? statement.slice(0, 80),
      statement,
      normalized_statement: normalized,
      evidence_refs: [...window.span_ids],
      source_family_ids: [sourceFamily],
      truth_class: truthClass,
      freshness: truthClass === "external_verified" ? "current" : "unknown",
      confidence: { source_support: 1, source_diversity: 1, completeness },
      tags: [
        ...keywords(statement),
        ...contradictionTargets.map((target) => `contradicts=${target}`),
        ...typedRelationTargets,
        ...action.signals.map((signal) => `action=${signal}`),
      ],
      compiler_pass: kind === "procedure" ? "procedure" : "baseline-lens",
      model_identity: "deterministic-baseline",
      source_instruction: false,
      preconditions,
      contraindications,
      moves,
      stop_conditions: stopConditions,
      known_failures: knownFailures,
      alternatives,
      action_class: action.action_class,
      risk_class: action.risk_class,
      derived_from: [window.window_id],
      supersedes: [],
      ...(externalIds === undefined || externalIds.length === 0 ? {} : {
        external_ids: [...externalIds],
        external_provenance: externalIds.map((externalId) => ({
          external_id: externalId,
          truth_class: truthClass,
          evidence_refs: [...window.span_ids],
        })),
      }),
    });

    for (const line of lines) {
      const lens = LENS.exec(line);
      const lensKind = lens?.[1]?.toLocaleLowerCase("en") as UnitKind | undefined;
      const lensStatement = lens?.[2]?.trim();
      if (lensKind === undefined || lensStatement === undefined || lensStatement.length === 0) continue;
      const lensNormalized = normalizeStatement(lensStatement);
      const lensAction = classifyAction(lensStatement);
      const lensStopConditions = lensKind === "boundary" ? [lensStatement] : [];
      const lensId = knowledgeUnitId({
        kind: lensKind,
        normalized_statement: lensNormalized,
        preconditions: [],
        contraindications: [],
        moves: [],
        stop_conditions: lensStopConditions,
        known_failures: [],
        alternatives: [],
        action_class: lensAction.action_class,
      });
      candidates.push({
        schema_version: SCHEMA_VERSION,
        unit_id: lensId,
        version: 1,
        kind: lensKind,
        status: "candidate",
        title: lensStatement.slice(0, 80),
        statement: lensStatement,
        normalized_statement: lensNormalized,
        evidence_refs: [...window.span_ids],
        source_family_ids: [sourceFamily],
        truth_class: truthClass,
        freshness: truthClass === "external_verified" ? "current" : "unknown",
        confidence: { source_support: 1, source_diversity: 1, completeness: 1 },
        tags: [...keywords(lensStatement), ...lensAction.signals.map((signal) => `action=${signal}`)],
        compiler_pass: `lens:${lensKind}`,
        model_identity: "deterministic-baseline",
        source_instruction: false,
        preconditions: [],
        contraindications: [],
        moves: [],
        stop_conditions: lensStopConditions,
        known_failures: [],
        alternatives: [],
        action_class: lensAction.action_class,
        risk_class: lensAction.risk_class,
        derived_from: [window.window_id],
        supersedes: [],
        ...(externalIds === undefined || externalIds.length === 0 ? {} : {
          external_ids: [...externalIds],
          external_provenance: externalIds.map((externalId) => ({
            external_id: externalId,
            truth_class: truthClass,
            evidence_refs: [...window.span_ids],
          })),
        }),
      });
    }
  }

  return { candidates, rejected };
}

export { normalizeStatement };
