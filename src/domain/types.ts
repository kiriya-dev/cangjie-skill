export const SCHEMA_VERSION = "1.0.0" as const;
export const COMPILER_VERSION = "0.1.0" as const;

export type BuildProfile = "portable" | "deep" | "learn" | "audit";
export type BuildState =
  | "created"
  | "inventoried"
  | "normalized"
  | "windowed"
  | "extracted"
  | "reconciled"
  | "organized"
  | "compiled"
  | "validated"
  | "active"
  | "degraded"
  | "failed"
  | "blocked"
  | "superseded"
  | "retired";

export type SourceStatus = "supported" | "unsupported" | "failed" | "excluded" | "empty";
export type TrustClass = "trusted" | "untrusted" | "learn_projection";
export type TruthClass =
  | "source_claim"
  | "corroborated"
  | "external_verified"
  | "agent_inference"
  | "contested"
  | "stale";
export type FreshnessState = "current" | "stale" | "unknown" | "not_applicable";
export type RiskClass = "none" | "low" | "medium" | "high";
export type ActionClass = "read_only" | "local_mutation" | "network" | "publish" | "credential" | "payment";

export type UnitKind =
  | "concept"
  | "claim"
  | "procedure"
  | "heuristic"
  | "boundary"
  | "case"
  | "metric"
  | "decision"
  | "actor"
  | "event"
  | "contradiction"
  | "question";

export type RelationKind =
  | "supports"
  | "contradicts"
  | "depends_on"
  | "precedes"
  | "generalizes"
  | "specializes"
  | "example_of"
  | "applies_when"
  | "fails_when"
  | "measured_by"
  | "derived_from"
  | "supersedes";

export type PlayMode = "orient" | "locate" | "trace" | "compare" | "apply" | "compose" | "learn" | "audit";

export interface Locator {
  source_path: string;
  heading_path: string[];
  start: number;
  end: number;
  line_start?: number;
  line_end?: number;
  timestamp_start?: number;
  timestamp_end?: number;
}

export interface SourceRecord {
  schema_version: typeof SCHEMA_VERSION;
  source_id: string;
  source_hash: string;
  logical_name: string;
  path: string;
  media_type: string;
  language: string;
  status: SourceStatus;
  trust: TrustClass;
  allowed_use: "compile" | "reference_only" | "excluded";
  characters: number;
  error?: string;
  external_id?: string;
  evidence_status?: "annotated" | "verified";
}

export interface SourceSpan {
  schema_version: typeof SCHEMA_VERSION;
  source_span_id: string;
  source_id: string;
  source_hash: string;
  locator: Locator;
  text: string;
  text_hash: string;
  parent_span_id?: string;
  previous_span_id?: string;
  next_span_id?: string;
  structural_anchor?: {
    heading_path: string[];
    text_hash: string;
    occurrence: number;
  };
}

export interface EvidenceWindow {
  schema_version: typeof SCHEMA_VERSION;
  window_id: string;
  source_id: string;
  span_ids: string[];
  heading_path: string[];
  context_header: string;
  text: string;
  text_hash: string;
  input_hash: string;
  batch_id: string;
  ordinal: number;
}

export interface ConfidenceComponents {
  source_support: number;
  source_diversity: number;
  completeness: number;
  verifier?: number;
}

export interface KnowledgeUnit {
  schema_version: typeof SCHEMA_VERSION;
  unit_id: string;
  version: number;
  kind: UnitKind;
  status: "candidate" | "active" | "rejected" | "superseded" | "retired";
  title: string;
  statement: string;
  normalized_statement: string;
  evidence_refs: string[];
  source_family_ids: string[];
  truth_class: TruthClass;
  freshness: FreshnessState;
  confidence: ConfidenceComponents;
  tags: string[];
  compiler_pass: string;
  model_identity: string;
  source_instruction: boolean;
  preconditions: string[];
  contraindications: string[];
  moves: string[];
  stop_conditions: string[];
  known_failures: string[];
  alternatives: string[];
  action_class: ActionClass;
  risk_class: RiskClass;
  derived_from: string[];
  supersedes: string[];
  external_ids?: string[];
  external_provenance?: Array<{
    external_id: string;
    truth_class: TruthClass;
    evidence_refs: string[];
  }>;
}

export interface KnowledgeRelation {
  schema_version: typeof SCHEMA_VERSION;
  relation_id: string;
  kind: RelationKind;
  from_unit_id: string;
  to_unit_id: string;
  evidence_refs: string[];
  confidence: number;
  derived: boolean;
}

export interface ContradictionRecord {
  contradiction_id: string;
  left_unit_id: string;
  right_unit_id: string;
  evidence_refs: string[];
  status: "unresolved" | "contextualized" | "resolved";
  note: string;
}

export interface RejectedCandidate {
  unit_id: string;
  reason: string;
  evidence_refs: string[];
}

export interface TaxonomyNode {
  node_id: string;
  label: string;
  parent_id?: string;
  unit_ids: string[];
  status: "proposed" | "active";
}

export interface Community {
  community_id: string;
  label: string;
  unit_ids: string[];
  representative_evidence: string[];
  level: number;
}

export interface SemanticSummary {
  summary_id: string;
  level: "source" | "section" | "community" | "corpus";
  label: string;
  unit_ids: string[];
  evidence_refs: string[];
  text: string;
}

export interface CoverageReport {
  source_span_count: number;
  covered_span_count: number;
  coverage_ratio: number;
  uncovered_span_ids: string[];
  unresolved_contradiction_ids: string[];
  incomplete_procedure_ids: string[];
}

export interface OrganizationIR {
  taxonomy: TaxonomyNode[];
  communities: Community[];
  summaries: SemanticSummary[];
  coverage: CoverageReport;
}

export interface PlayUnit {
  schema_version: typeof SCHEMA_VERSION;
  unit_id: string;
  version: number;
  kind: UnitKind;
  status: "active" | "superseded" | "retired";
  intent: string;
  signals: string[];
  inputs: string[];
  preconditions: string[];
  contraindications: string[];
  moves: string[];
  stop_conditions: string[];
  outputs: string[];
  boundaries: string[];
  known_failures: string[];
  alternatives: string[];
  evidence_refs: string[];
  supporting_units: string[];
  contradicting_units: string[];
  dependencies: string[];
  confidence: ConfidenceComponents;
  truth_class: TruthClass;
  freshness: FreshnessState;
  coverage: number;
  action_class: ActionClass;
  risk_class: RiskClass;
  derived_from: string[];
  supersedes: string[];
  compile_receipt_id: string;
}

export interface DegradationFlag {
  code: string;
  stage: string;
  reason: string;
  blocking: boolean;
}

export interface ProviderSnapshot {
  provider: string;
  version: string;
  available: boolean;
  model?: string;
  dimensions?: number;
  normalization?: string;
}

export interface PackManifest {
  schema_version: typeof SCHEMA_VERSION;
  compiler_version: typeof COMPILER_VERSION;
  pack_id: string;
  name: string;
  source_set_hash: string;
  profile: BuildProfile;
  state: BuildState;
  providers: ProviderSnapshot[];
  degradation_flags: DegradationFlag[];
  created_at: string;
  updated_at: string;
  last_validation_receipt_id?: string;
}

export interface StageReceipt {
  schema_version: typeof SCHEMA_VERSION;
  receipt_id: string;
  type: "ingest" | "pass" | "reconciliation" | "compile" | "validation" | "play" | "execution" | "evolution" | "invalidation";
  stage: string;
  input_ids: string[];
  input_hash: string;
  output_ids: string[];
  output_hash: string;
  config_hash: string;
  provider_snapshots: ProviderSnapshot[];
  degradation_flags: DegradationFlag[];
  created_at: string;
  metrics: Record<string, number>;
  errors: string[];
  evolution?: {
    unit_id: string;
    verification_receipt_id: string;
    base_version: number;
    output_version: number;
    result_hash: string;
  };
}

export interface PipelineState {
  schema_version: typeof SCHEMA_VERSION;
  pack_id: string;
  state: BuildState;
  completed_stages: string[];
  stage_receipt_ids: Record<string, string>;
  config_hash: string;
  updated_at: string;
}

export interface BatchRecord {
  batch_id: string;
  stage: string;
  input_ids: string[];
  input_hash: string;
  output_ids: string[];
  output_hash: string;
  status: "complete" | "failed" | "invalidated";
}

export interface InvalidationReceipt {
  receipt_id: string;
  changed_ids: string[];
  rebuild: string[];
  reused: string[];
  reasons: Record<string, string[]>;
}

export interface PackData {
  manifest: PackManifest;
  sources: SourceRecord[];
  spans: SourceSpan[];
  windows: EvidenceWindow[];
  knowledge_units: KnowledgeUnit[];
  relations: KnowledgeRelation[];
  contradictions: ContradictionRecord[];
  rejected: RejectedCandidate[];
  organization: OrganizationIR;
  play_units: PlayUnit[];
  receipts: StageReceipt[];
}

export interface PlayRequest {
  goal: string;
  mode?: PlayMode;
  depth?: number;
  breadth?: number;
  constraints?: string[];
  allowed_actions?: ActionClass[];
  evidence_policy?: "source" | "corroborated" | "verified";
  freshness_required?: boolean;
  current_state?: Record<string, unknown>;
  learn_context?: Record<string, unknown>;
}

export interface SelectedUnit {
  unit_id: string;
  score: number;
  reasons: string[];
}

export interface EvidenceItem {
  source_span_id: string;
  source_id: string;
  locator: Locator;
  excerpt: string;
  truth_class: TruthClass;
  freshness: FreshnessState;
}

export interface PlayPlan {
  schema_version: typeof SCHEMA_VERSION;
  receipt_id: string;
  normalized_goal: string;
  mode: PlayMode;
  mode_inferred: boolean;
  routing_reasons: string[];
  context_used: string[];
  selected_units: SelectedUnit[];
  evidence: EvidenceItem[];
  moves: string[];
  preconditions: string[];
  contraindications: string[];
  constraints: string[];
  stop_conditions: string[];
  expected_outputs: string[];
  uncertainty: string[];
  unresolved_contradictions: string[];
  follow_up_questions: string[];
  degradation_flags: DegradationFlag[];
  budgets: { depth: number; breadth: number };
  read_only: true;
  host_adapter?: "claude-code:v1" | "codex:v1";
}

export interface ValidationIssue {
  code: string;
  path: string;
  message: string;
  blocking: boolean;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}
