import type { DeclaredSource } from "../compiler/inventory.js";

export interface LearnProjectionSource {
  id: string;
  path: string;
  evidence_status: "annotated" | "verified";
}

export interface LearnProjectionClaim {
  id: string;
  source_ids: string[];
  text: string;
  evidence_status?: "annotated" | "verified";
}

export interface LearnProjection {
  state: string;
  sources: LearnProjectionSource[];
  claims?: LearnProjectionClaim[];
  [key: string]: unknown;
}

export interface LearnImport {
  sources: Array<{
    path: string;
    external_id: string;
    evidence_status: "annotated" | "verified";
    trust: "learn_projection";
    allowed_use: "compile";
  }>;
  claims: LearnProjectionClaim[];
}

const FORBIDDEN_KEYS = new Set([
  "mastery",
  "learner_mastery",
  "learner_profile",
  "learner_plan",
  "learner_evidence",
  "learner_state",
  "mastery_ledger",
  "plan_ledger",
  "evidence_ledger",
]);

function rejectLearnerState(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(rejectLearnerState);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.normalize("NFKC").toLocaleLowerCase("en").replaceAll("-", "_");
    if (FORBIDDEN_KEYS.has(normalized)) throw new Error(`LEARN_STATE_FORBIDDEN:${normalized}`);
    rejectLearnerState(child);
  }
}

export function importLearnProjection(projection: LearnProjection): LearnImport {
  rejectLearnerState(projection);
  if (!["annotated", "verified"].includes(projection.state)) {
    throw new Error(`LEARN_STATE_TOO_EARLY:${projection.state}`);
  }
  const sourceIds = new Set(projection.sources.map((source) => source.id));
  for (const claim of projection.claims ?? []) {
    for (const sourceId of claim.source_ids) {
      if (!sourceIds.has(sourceId)) throw new Error(`LEARN_CLAIM_SOURCE_MISSING:${claim.id}:${sourceId}`);
    }
  }
  return {
    sources: projection.sources.map((source) => ({
      path: source.path,
      external_id: source.id,
      evidence_status: source.evidence_status,
      trust: "learn_projection",
      allowed_use: "compile",
    })),
    claims: [...(projection.claims ?? [])],
  };
}

export function toDeclaredSources(value: LearnImport): DeclaredSource[] {
  return value.sources.map((source) => ({
    path: source.path,
    externalId: source.external_id,
    evidenceStatus: source.evidence_status,
    trust: source.trust,
    allowedUse: source.allowed_use,
  }));
}
