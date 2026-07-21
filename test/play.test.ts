import test from "node:test";
import assert from "node:assert/strict";

import { play } from "../src/runtime/play.js";
import { routePlayMode } from "../src/runtime/router.js";
import {
  COMPILER_VERSION,
  SCHEMA_VERSION,
  type KnowledgeUnit,
  type PackData,
  type PlayUnit,
} from "../src/domain/types.js";

function knowledge(overrides: Partial<KnowledgeUnit> = {}): KnowledgeUnit {
  return {
    schema_version: SCHEMA_VERSION,
    unit_id: "unit_review",
    version: 1,
    kind: "procedure",
    status: "active",
    title: "Review loop",
    statement: "Apply the evidence review loop before publication.",
    normalized_statement: "apply the evidence review loop before publication",
    evidence_refs: ["span_review"],
    source_family_ids: ["family_review"],
    truth_class: "corroborated",
    freshness: "current",
    confidence: { source_support: 2, source_diversity: 2, completeness: 1 },
    tags: ["review", "evidence", "publication"],
    compiler_pass: "procedure",
    model_identity: "deterministic-baseline",
    source_instruction: false,
    preconditions: ["Evidence exists"],
    contraindications: ["No source access"],
    moves: ["Inspect evidence", "Record the decision"],
    stop_conditions: ["Evidence is missing or stale"],
    known_failures: ["Self-grading"],
    alternatives: ["Human review"],
    action_class: "read_only",
    risk_class: "low",
    derived_from: ["window_review"],
    supersedes: [],
    ...overrides,
  };
}

function playable(source: KnowledgeUnit, overrides: Partial<PlayUnit> = {}): PlayUnit {
  return {
    schema_version: SCHEMA_VERSION,
    unit_id: source.unit_id,
    version: 1,
    kind: source.kind,
    status: "active",
    intent: source.statement,
    signals: source.tags,
    inputs: [],
    preconditions: source.preconditions,
    contraindications: source.contraindications,
    moves: source.moves.length > 0 ? source.moves : [source.statement],
    stop_conditions: source.stop_conditions.length > 0 ? source.stop_conditions : ["Boundary reached"],
    outputs: ["review decision"],
    boundaries: [],
    known_failures: source.known_failures,
    alternatives: source.alternatives,
    evidence_refs: source.evidence_refs,
    supporting_units: [],
    contradicting_units: [],
    dependencies: [],
    confidence: source.confidence,
    truth_class: source.truth_class,
    freshness: source.freshness,
    coverage: 1,
    action_class: "read_only",
    risk_class: "low",
    derived_from: [source.unit_id],
    supersedes: [],
    compile_receipt_id: "receipt_compile",
    ...overrides,
  };
}

function fixturePack(): PackData {
  const review = knowledge();
  const boundary = knowledge({
    unit_id: "unit_boundary",
    kind: "boundary",
    title: "Publication boundary",
    statement: "Never publish when source evidence is stale.",
    normalized_statement: "never publish when source evidence is stale",
    evidence_refs: ["span_boundary"],
    tags: ["publish", "stale", "boundary"],
    moves: [],
    stop_conditions: ["Source evidence is stale"],
    freshness: "stale",
    truth_class: "stale",
  });
  return {
    manifest: {
      schema_version: SCHEMA_VERSION,
      compiler_version: COMPILER_VERSION,
      pack_id: "pack_play",
      name: "play fixture",
      source_set_hash: "source_set_play",
      profile: "portable",
      state: "active",
      providers: [{ provider: "builtin-hybrid", version: "1", available: true }],
      degradation_flags: [{ code: "SEMANTIC_UNAVAILABLE", stage: "index", reason: "No embedding provider configured.", blocking: false }],
      created_at: "2026-07-21T00:00:00.000Z",
      updated_at: "2026-07-21T00:00:00.000Z",
      last_validation_receipt_id: "receipt_validate",
    },
    sources: ["review", "boundary"].map((name) => ({
      schema_version: SCHEMA_VERSION,
      source_id: `source_${name}`,
      source_hash: `hash_${name}`,
      logical_name: `${name}.md`,
      path: `${name}.md`,
      media_type: "text/markdown",
      language: "en",
      status: "supported" as const,
      trust: "untrusted" as const,
      allowed_use: "compile" as const,
      characters: 80,
    })),
    spans: [
      {
        schema_version: SCHEMA_VERSION,
        source_span_id: "span_review",
        source_id: "source_review",
        source_hash: "hash_review",
        locator: { source_path: "review.md", heading_path: ["Review"], start: 0, end: 56 },
        text: review.statement,
        text_hash: "text_review",
      },
      {
        schema_version: SCHEMA_VERSION,
        source_span_id: "span_boundary",
        source_id: "source_boundary",
        source_hash: "hash_boundary",
        locator: { source_path: "boundary.md", heading_path: ["Boundary"], start: 0, end: 44 },
        text: boundary.statement,
        text_hash: "text_boundary",
      },
    ],
    windows: [],
    knowledge_units: [review, boundary],
    relations: [{
      schema_version: SCHEMA_VERSION,
      relation_id: "relation_dependency",
      kind: "depends_on",
      from_unit_id: review.unit_id,
      to_unit_id: boundary.unit_id,
      evidence_refs: ["span_review", "span_boundary"],
      confidence: 1,
      derived: false,
    }],
    contradictions: [],
    rejected: [],
    organization: {
      taxonomy: [],
      communities: [{
        community_id: "community_review",
        label: "review",
        unit_ids: [review.unit_id, boundary.unit_id],
        representative_evidence: ["span_review", "span_boundary"],
        level: 0,
      }],
      summaries: [{
        summary_id: "summary_review",
        level: "corpus",
        label: "Review overview",
        unit_ids: [review.unit_id, boundary.unit_id],
        evidence_refs: ["span_review", "span_boundary"],
        text: "Evidence review requires a publication boundary.",
      }],
      coverage: {
        source_span_count: 2,
        covered_span_count: 2,
        coverage_ratio: 1,
        uncovered_span_ids: [],
        unresolved_contradiction_ids: [],
        incomplete_procedure_ids: [],
      },
    },
    play_units: [playable(review, { dependencies: [boundary.unit_id] }), playable(boundary)],
    receipts: ["compile", "validate"].map((kind) => ({
      schema_version: SCHEMA_VERSION,
      receipt_id: `receipt_${kind}`,
      type: kind === "compile" ? "compile" as const : "validation" as const,
      stage: kind === "compile" ? "compiled" : "validated",
      input_ids: [],
      input_hash: "input",
      output_ids: [],
      output_hash: "output",
      config_hash: "config",
      provider_snapshots: [],
      degradation_flags: [],
      created_at: "2026-07-21T00:00:00.000Z",
      metrics: {},
      errors: [],
    })),
  };
}

test("explicit mode wins and apply returns evidence-linked stop conditions", () => {
  const plan = play(fixturePack(), { goal: "audit evidence review instead", mode: "apply", depth: 2, breadth: 4 });
  assert.equal(plan.mode, "apply");
  assert.equal(plan.mode_inferred, false);
  assert.ok(plan.selected_units.some((selected) => selected.unit_id === "unit_review"));
  assert.ok(plan.evidence.some((evidence) => evidence.source_span_id === "span_review"));
  assert.ok(plan.stop_conditions.includes("Evidence is missing or stale"));
  assert.equal(plan.read_only, true);
});

test("audit surfaces stale and degraded dependencies", () => {
  const plan = play(fixturePack(), { goal: "audit stale publication evidence", mode: "audit" });
  assert.ok(plan.degradation_flags.some((flag) => flag.code === "SEMANTIC_UNAVAILABLE"));
  assert.ok(plan.uncertainty.some((item) => item.includes("stale")));
  assert.ok(plan.evidence.some((evidence) => evidence.freshness === "stale"));
});

test("trace expands typed dependencies within the depth budget", () => {
  const plan = play(fixturePack(), { goal: "trace review dependencies", mode: "trace", depth: 2, breadth: 2 });
  assert.deepEqual(plan.selected_units.map((unit) => unit.unit_id).sort(), ["unit_boundary", "unit_review"]);
  assert.deepEqual(plan.budgets, { depth: 2, breadth: 2 });
});

test("request policy filters are enforced and evidence failures are explicit", () => {
  const pack = fixturePack();
  const verified = play(pack, {
    goal: "review publication evidence",
    evidence_policy: "verified",
    freshness_required: true,
  });
  assert.deepEqual(verified.selected_units, []);
  assert.ok(verified.uncertainty.includes("insufficient evidence for the requested policy"));

  const fresh = play(pack, { goal: "audit stale publication evidence", mode: "audit", freshness_required: true });
  assert.ok(fresh.evidence.every((item) => item.freshness === "current"));
});

test("candidate Knowledge units are never selectable through Play", () => {
  const pack = fixturePack();
  pack.knowledge_units[0]!.status = "candidate";
  const plan = play(pack, { goal: "apply the evidence review loop", mode: "apply" });
  assert.ok(plan.selected_units.every((unit) => unit.unit_id !== "unit_review"));
  assert.ok(plan.moves.every((move) => move !== "Inspect evidence"));
});

test("active declarative Knowledge remains retrievable without a procedural Play projection", () => {
  const pack = fixturePack();
  pack.knowledge_units.push(knowledge({
    unit_id: "unit_quasar_concept",
    kind: "concept",
    title: "Quasar evidence concept",
    statement: "Quasar evidence is a declarative concept.",
    normalized_statement: "quasar evidence is a declarative concept",
    moves: [],
    stop_conditions: [],
    tags: ["quasar", "concept"],
  }));
  const plan = play(pack, { goal: "locate the quasar concept", mode: "locate" });
  assert.ok(plan.selected_units.some((unit) => unit.unit_id === "unit_quasar_concept"));
  assert.ok(plan.evidence.some((item) => item.source_span_id === "span_review"));
});

test("inactive Play projections cannot contribute executable contract fields", () => {
  const pack = fixturePack();
  pack.play_units.forEach((unit) => { unit.status = "retired"; });

  const plan = play(pack, { goal: "review evidence", mode: "locate" });

  assert.ok(plan.selected_units.some((unit) => unit.unit_id === "unit_review"));
  assert.deepEqual(plan.moves, []);
  assert.deepEqual(plan.stop_conditions, []);
});

test("the shared Play runtime rejects a pack that is not active", () => {
  const pack = fixturePack();
  pack.manifest.state = "inventoried";
  assert.throws(() => play(pack, { goal: "review evidence" }), /PACK_NOT_ACTIVE:inventoried/);
});

test("allowed actions, current state, and graph breadth are hard bounds", () => {
  const pack = fixturePack();
  pack.knowledge_units[0]!.action_class = "network";
  pack.play_units[0]!.action_class = "network";
  pack.knowledge_units[0]!.preconditions = ["state:review_ready=true"];
  pack.play_units[0]!.preconditions = ["state:review_ready=true"];

  const plan = play(pack, {
    goal: "trace review dependencies",
    mode: "trace",
    depth: 5,
    breadth: 1,
    allowed_actions: ["read_only"],
    current_state: { review_ready: false },
  });
  assert.ok(plan.selected_units.length <= 1);
  assert.ok(plan.selected_units.every((selected) => selected.unit_id !== "unit_review"));
});

test("a no-match request returns no arbitrary fallback and Learn records context use", () => {
  const noMatch = play(fixturePack(), { goal: "quasar zephyr 998877" });
  assert.deepEqual(noMatch.selected_units, []);
  assert.deepEqual(noMatch.moves, []);
  assert.ok(noMatch.uncertainty.includes("no matching knowledge units"));

  const learned = play(fixturePack(), {
    goal: "learn evidence review",
    mode: "learn",
    learn_context: { experience: "novice", objective: "practice" },
  });
  assert.deepEqual(learned.context_used, ["experience", "objective"]);
});

test("mode inference records evidence instead of hiding routing", () => {
  assert.deepEqual(routePlayMode({ goal: "compare the two approaches" }), {
    mode: "compare",
    inferred: true,
    reasons: ["goal matched compare signals"],
  });
});

test("golden local, global, comparison, composition, and learning modes remain evidence-backed", () => {
  const scenarios = [
    { mode: "locate" as const, goal: "find the review loop source" },
    { mode: "orient" as const, goal: "orient me to evidence review" },
    { mode: "compare" as const, goal: "compare review and publication boundaries" },
    { mode: "compose" as const, goal: "compose an evidence review workflow" },
    { mode: "learn" as const, goal: "learn evidence review through practice" },
  ];
  for (const scenario of scenarios) {
    const plan = play(fixturePack(), { ...scenario, depth: 2, breadth: 4 });
    assert.equal(plan.mode, scenario.mode);
    assert.ok(plan.selected_units.length > 0, `${scenario.mode} selected no units`);
    assert.ok(plan.evidence.length > 0, `${scenario.mode} returned no evidence`);
    assert.ok(plan.evidence.every((evidence) => evidence.source_span_id.startsWith("span_")));
  }
});
