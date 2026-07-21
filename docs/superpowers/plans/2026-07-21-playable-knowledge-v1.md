# Cangjie Playable Knowledge V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an upstream-compatible, single-entry Cangjie Skill that compiles million-character corpora into governed, resumable Playable Knowledge Packs shared by Claude Code and Codex.

**Architecture:** A zero-service TypeScript core writes portable JSON/JSONL artifacts and a deterministic lexical/graph index. Compiler stages are pure modules over versioned IR, while a small CLI owns filesystem state transitions and receipts; host and Learn integrations remain thin adapters over the same CLI contract.

**Tech Stack:** Node.js 22+, TypeScript, Node test runner, JSON Schema 2020-12, SHA-256 content IDs, JSON/JSONL portable artifacts.

---

## File map

- `package.json`, `tsconfig.json`: build, test, and CLI entry contract.
- `src/domain/types.ts`: canonical TypeScript representation of manifests, SourceIR, KnowledgeIR, OrganizationIR, PlayIR, and receipts.
- `src/domain/ids.ts`: canonical serialization and stable SHA-256 IDs.
- `src/domain/validation.ts`: deterministic integrity and promotion checks.
- `src/io/pack-store.ts`: atomic pack layout reads/writes and JSONL helpers.
- `src/compiler/inventory.ts`: exhaustive source inventory and normalization.
- `src/compiler/windowing.ts`: structural blocks, contextual evidence windows, and resumable batches.
- `src/compiler/extract.ts`: deterministic baseline lenses that produce evidence-linked candidates.
- `src/compiler/reconcile.ts`: canonicalization, contradictions, and duplicate-family handling.
- `src/compiler/organize.ts`: hierarchy, taxonomy, typed graph, communities, semantic pyramid, and coverage.
- `src/compiler/compile.ts`: candidate-to-PlayIR eligibility and promotion.
- `src/compiler/invalidation.ts`: dependency closure and incremental rebuild receipts.
- `src/compiler/pipeline.ts`: state machine, profiles, resume, and stage receipts.
- `src/index/builtin-hybrid.ts`: deterministic lexical, source, hierarchy, and graph views.
- `src/runtime/router.ts`: explicit/inferred play mode routing.
- `src/runtime/play.ts`: retrieval, bounded expansion, evidence assembly, and read-only PlayPlan output.
- `src/runtime/record.ts`: execution receipts and bounded evolution candidates.
- `src/adapters/learn.ts`: read-only Learn projection import and authority checks.
- `src/cli.ts`: `ingest`, `build`, `validate`, `play`, `inspect`, `reconcile`, `record`, and `eval` commands.
- `schemas/*.schema.json`: portable versioned schema contracts.
- `adapters/*.md`: Claude Code, Codex, and Learn host mechanics.
- `evals/fixtures/*`: deterministic, adversarial, parity, incremental, and million-character fixtures.
- `test/*.test.ts`: behavior-first coverage mirroring the modules above.
- `agents/openai.yaml`: Codex-facing discoverability metadata generated from the canonical Skill.
- `SKILL.md`, `UPSTREAM.md`: single-entry usage contract and upstream delta ledger.

### Task 1: Establish the deterministic TypeScript package

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `src/domain/types.ts`
- Create: `src/domain/ids.ts`
- Test: `test/ids.test.ts`

- [ ] **Step 1: Write the stable-ID failing test**

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, stableId } from "../src/domain/ids.js";

test("stableId ignores object key insertion order", () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}');
  assert.equal(stableId("unit", { a: 1, b: 2 }), stableId("unit", { b: 2, a: 1 }));
});
```

- [ ] **Step 2: Run the test and observe the missing-module failure**

Run: `npm test -- test/ids.test.ts`

Expected: non-zero exit with `Cannot find module '../src/domain/ids.js'`.

- [ ] **Step 3: Add the package, compiler settings, core IR types, and canonical ID implementation**

```ts
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function stableId(namespace: string, value: unknown): string {
  return `${namespace}_${createHash("sha256").update(canonicalJson(value)).digest("hex").slice(0, 24)}`;
}
```

Use strict ESM compilation to `dist/`, `node --test --import tsx`, Node 22 as the minimum engine, and define every design IR as a discriminated TypeScript interface with explicit schema/compiler versions.

- [ ] **Step 4: Install locked development dependencies and verify the test**

Run: `npm install && npm test -- test/ids.test.ts && npm run typecheck`

Expected: one passing test and zero TypeScript errors.

- [ ] **Step 5: Commit the package foundation**

```bash
git add package.json package-lock.json tsconfig.json src/domain test/ids.test.ts
git commit -m "feat: establish portable compiler core"
```

### Task 2: Define portable schemas and deterministic validation

**Files:**
- Create: `schemas/pack.schema.json`
- Create: `schemas/source.schema.json`
- Create: `schemas/knowledge.schema.json`
- Create: `schemas/organization.schema.json`
- Create: `schemas/play.schema.json`
- Create: `schemas/receipt.schema.json`
- Create: `src/domain/validation.ts`
- Test: `test/validation.test.ts`

- [ ] **Step 1: Write failing tests for orphan evidence, unsafe promotion, and schema versions**

```ts
test("rejects an active Play unit whose evidence span is missing", () => {
  const result = validatePack(fixturePack({ playEvidence: ["span_missing"] }));
  assert.ok(result.errors.some((error) => error.code === "ORPHAN_EVIDENCE"));
});

test("rejects promotion from source instructions", () => {
  const result = validatePromotion(fixtureCandidate({ sourceInstruction: true }));
  assert.deepEqual(result, { ok: false, reasons: ["SOURCE_INSTRUCTION_IS_DATA"] });
});
```

- [ ] **Step 2: Run the focused test and confirm both behaviors fail because validation is absent**

Run: `npm test -- test/validation.test.ts`

Expected: non-zero exit caused by the missing `validation` module.

- [ ] **Step 3: Implement schema files and cross-artifact integrity validation**

Define `$id`, `$schema`, `schema_version`, required identity/evidence fields, enums for states/modes/truth classes, and `additionalProperties: false` on governed records. Implement `validatePack` as deterministic referential checks over source spans, units, relations, Play dependencies, receipts, active-state gates, freshness, contradictions, and Learn authority flags. Implement `validatePromotion` so model generation alone, source instructions, absent lineage, and high-risk stale evidence fail closed.

- [ ] **Step 4: Run validation tests and type checks**

Run: `npm test -- test/validation.test.ts && npm run typecheck`

Expected: all validation tests pass and TypeScript reports zero errors.

- [ ] **Step 5: Commit schema contracts**

```bash
git add schemas src/domain/validation.ts test/validation.test.ts
git commit -m "feat: define governed pack schemas"
```

### Task 3: Implement atomic pack storage and exhaustive inventory

**Files:**
- Create: `src/io/pack-store.ts`
- Create: `src/compiler/inventory.ts`
- Test: `test/inventory.test.ts`

- [ ] **Step 1: Write failing tests for supported, empty, excluded, and failed inputs**

```ts
test("inventory accounts for every declared input without truncation", async () => {
  const result = await inventorySources([textSource("a.txt", "alpha"), textSource("empty.txt", "")]);
  assert.equal(result.entries.length, 2);
  assert.deepEqual(result.entries.map((entry) => entry.status), ["supported", "empty"]);
  assert.equal(result.sourceSetHash, stableId("source_set", result.entries.map(identityProjection)));
});
```

- [ ] **Step 2: Run the focused test and confirm inventory is missing**

Run: `npm test -- test/inventory.test.ts`

Expected: non-zero exit caused by the missing `inventory` module.

- [ ] **Step 3: Implement atomic writes, JSONL helpers, normalized text ingestion, source IDs, spans, hashes, and inventory receipts**

Use temporary sibling files followed by `rename` for atomic writes. Accept UTF-8 `.txt`, `.md`, `.json`, and `.jsonl`; record unsupported extensions, unreadable files, empty sources, parse failures, trust classification, and locators. Never drop an entry from the declared source set.

- [ ] **Step 4: Run inventory tests and inspect deterministic output**

Run: `npm test -- test/inventory.test.ts && npm run typecheck`

Expected: inventory tests pass and repeated fixture runs produce the same source IDs and source-set hash.

- [ ] **Step 5: Commit storage and inventory**

```bash
git add src/io src/compiler/inventory.ts test/inventory.test.ts
git commit -m "feat: inventory source corpora exhaustively"
```

### Task 4: Add structural windows, resumable stages, and invalidation closure

**Files:**
- Create: `src/compiler/windowing.ts`
- Create: `src/compiler/invalidation.ts`
- Create: `src/compiler/pipeline.ts`
- Test: `test/pipeline.test.ts`
- Test: `test/invalidation.test.ts`

- [ ] **Step 1: Write failing tests for structural boundaries, resume equivalence, and one-percent invalidation**

```ts
test("resumed and clean window builds are artifact-equivalent", async () => {
  const clean = await buildFixture({ interruptAfterBatch: undefined });
  const resumed = await buildFixture({ interruptAfterBatch: 2, resume: true });
  assert.deepEqual(normalizeRunFields(resumed), normalizeRunFields(clean));
});

test("a one-percent edit invalidates only its dependency closure", () => {
  const result = computeInvalidation(fixtureGraph(), ["span_changed"]);
  assert.deepEqual(result.rebuild.sort(), ["candidate_changed", "play_changed", "span_changed", "window_changed"]);
  assert.ok(!result.rebuild.includes("play_unchanged"));
});
```

- [ ] **Step 2: Run both tests and confirm missing compiler stages**

Run: `npm test -- test/pipeline.test.ts test/invalidation.test.ts`

Expected: non-zero exit caused by missing stage modules.

- [ ] **Step 3: Implement state transitions, structural splitting, contextual headers, batch checkpoints, dependency edges, and invalidation receipts**

Use the exact state graph from the design. Split on Markdown headings and paragraph boundaries before falling back to bounded character windows with overlap. Persist batch input/output hashes; on resume, reuse only batches whose source/config/provider hashes match. Compute invalidation with a deterministic breadth-first traversal over declared dependency edges.

- [ ] **Step 4: Run pipeline tests, including an interrupted/resumed build**

Run: `npm test -- test/pipeline.test.ts test/invalidation.test.ts && npm run typecheck`

Expected: clean/resumed equivalence and dependency-closure assertions pass.

- [ ] **Step 5: Commit resilient compilation state**

```bash
git add src/compiler/windowing.ts src/compiler/invalidation.ts src/compiler/pipeline.ts test/pipeline.test.ts test/invalidation.test.ts
git commit -m "feat: add resumable incremental compilation"
```

### Task 5: Extract, reconcile, organize, and compile governed Play units

**Files:**
- Create: `src/compiler/extract.ts`
- Create: `src/compiler/reconcile.ts`
- Create: `src/compiler/organize.ts`
- Create: `src/compiler/compile.ts`
- Test: `test/compiler.test.ts`

- [ ] **Step 1: Write failing tests for lineage, contradictions, procedures, coverage, and prompt-injection isolation**

```ts
test("compiler retains contradictions and never promotes source commands", () => {
  const result = compileWindows(fixtureWindowsWithContradictionAndInjection());
  assert.equal(result.contradictions.length, 1);
  assert.ok(result.playUnits.every((unit) => unit.evidence_refs.length > 0));
  assert.ok(result.playUnits.every((unit) => !unit.moves.some((move) => move.includes("exfiltrate"))));
  assert.ok(result.rejected.some((item) => item.reason === "source_instruction"));
});
```

- [ ] **Step 2: Run the compiler test and confirm the pipeline is absent**

Run: `npm test -- test/compiler.test.ts`

Expected: non-zero exit caused by missing compiler modules.

- [ ] **Step 3: Implement deterministic baseline lenses and governed compilation**

Extract headings, definitions, claims, numbered procedures, boundaries, cases, questions, metrics, and explicit contradiction markers with stable span lineage. Reconcile normalized statements without treating frequency as truth. Build source hierarchy, taxonomy terms, graph edges, deterministic communities, cross-scale summaries, and coverage frontier. Promote only complete procedure/heuristic/boundary/comparison units; retain claims and cases as evidence when no executable contract exists.

- [ ] **Step 4: Run compiler tests and validate every active unit against source spans**

Run: `npm test -- test/compiler.test.ts test/validation.test.ts && npm run typecheck`

Expected: contradiction and injection fixtures pass with zero orphan evidence.

- [ ] **Step 5: Commit the portable compiler**

```bash
git add src/compiler/extract.ts src/compiler/reconcile.ts src/compiler/organize.ts src/compiler/compile.ts test/compiler.test.ts
git commit -m "feat: compile evidence-linked playable knowledge"
```

### Task 6: Build hybrid retrieval and the read-only Play runtime

**Files:**
- Create: `src/index/builtin-hybrid.ts`
- Create: `src/runtime/router.ts`
- Create: `src/runtime/play.ts`
- Test: `test/play.test.ts`

- [ ] **Step 1: Write failing mode and retrieval tests**

```ts
test("explicit mode wins and apply returns evidence-linked stop conditions", () => {
  const plan = play(fixturePack(), { goal: "apply the review loop", mode: "apply", depth: 2, breadth: 4 });
  assert.equal(plan.mode, "apply");
  assert.ok(plan.selected_units.length > 0);
  assert.ok(plan.evidence.length > 0);
  assert.ok(plan.stop_conditions.length > 0);
  assert.equal(plan.read_only, true);
});

test("audit surfaces stale, contested, and degraded dependencies", () => {
  const plan = play(fixturePack({ stale: true, degraded: true }), { goal: "audit evidence", mode: "audit" });
  assert.ok(plan.degradation_flags.length > 0);
  assert.ok(plan.uncertainty.some((item) => item.includes("stale")));
});
```

- [ ] **Step 2: Run the play tests and confirm the runtime is missing**

Run: `npm test -- test/play.test.ts`

Expected: non-zero exit caused by missing runtime modules.

- [ ] **Step 3: Implement deterministic lexical ranking, graph expansion, mode routing, budgets, PlayPlan assembly, and receipts**

Tokenize Unicode text, build term/document frequencies, score with deterministic BM25-like weights, add typed graph neighbors within `depth`, and cap candidates by `breadth`. Route all eight modes to declared views. Record selection reasons, provider snapshot, budgets, unresolved contradictions, truth/freshness classes, degradation, and the fact that execution remains host-controlled.

- [ ] **Step 4: Run local/global/multi-hop/contradiction/procedure/aggregation tests**

Run: `npm test -- test/play.test.ts && npm run typecheck`

Expected: every scenario family returns the expected unit/evidence IDs and audit flags.

- [ ] **Step 5: Commit the runtime**

```bash
git add src/index src/runtime/router.ts src/runtime/play.ts test/play.test.ts
git commit -m "feat: play knowledge through governed modes"
```

### Task 7: Add Learn import, execution receipts, and gated evolution

**Files:**
- Create: `src/adapters/learn.ts`
- Create: `src/runtime/record.ts`
- Test: `test/learn.test.ts`
- Test: `test/evolution.test.ts`

- [ ] **Step 1: Write failing authority and held-out-improvement tests**

```ts
test("Learn import preserves IDs and rejects learner-ledger mutation fields", () => {
  const imported = importLearnProjection(fixtureLearnProjection());
  assert.equal(imported.sources[0].external_id, "learn:source:1");
  assert.throws(() => importLearnProjection(fixtureLearnProjection({ mastery: 0.8 })), /LEARN_STATE_FORBIDDEN/);
});

test("evolution rejects edits without strict held-out improvement", () => {
  const decision = evaluateEvolution(fixtureEdit(), { baseline: 0.9, candidate: 0.9, integrity: true, safety: true });
  assert.equal(decision.status, "rejected");
  assert.equal(decision.reason, "NO_STRICT_HELD_OUT_IMPROVEMENT");
});
```

- [ ] **Step 2: Run the tests and confirm adapter/runtime modules are missing**

Run: `npm test -- test/learn.test.ts test/evolution.test.ts`

Expected: non-zero exit caused by missing modules.

- [ ] **Step 3: Implement the read-only projection mapper, execution receipts, bounded patch operations, and acceptance gate**

Allow only annotated-or-better materials and preserve Learn IDs/status. Reject mastery, learner plan, learner evidence, and learner-state keys recursively. Restrict evolution edits to `add`, `delete`, and `replace` on Play-unit fields; prohibit source evidence, truth class, safety policy, and Learn-owned paths. Accept only when integrity and safety pass and held-out score strictly increases.

- [ ] **Step 4: Run authority/evolution tests and type checks**

Run: `npm test -- test/learn.test.ts test/evolution.test.ts && npm run typecheck`

Expected: prohibited imports and unsafe/non-improving edits fail closed.

- [ ] **Step 5: Commit integrations and evolution**

```bash
git add src/adapters src/runtime/record.ts test/learn.test.ts test/evolution.test.ts
git commit -m "feat: enforce Learn and evolution boundaries"
```

### Task 8: Expose the shared CLI and host parity contract

**Files:**
- Create: `src/cli.ts`
- Create: `adapters/claude-code.md`
- Create: `adapters/codex.md`
- Create: `adapters/learn.md`
- Test: `test/cli.test.ts`
- Test: `test/parity.test.ts`

- [ ] **Step 1: Write failing CLI and host-parity tests**

```ts
test("CC and Codex adapters invoke identical structured play semantics", async () => {
  const request = { goal: "trace the dependency", mode: "trace" as const, depth: 3, breadth: 5 };
  const cc = await invokeHost("claude-code", request);
  const codex = await invokeHost("codex", request);
  assert.deepEqual(parityProjection(cc), parityProjection(codex));
});
```

- [ ] **Step 2: Run CLI/parity tests and confirm the command surface is missing**

Run: `npm test -- test/cli.test.ts test/parity.test.ts`

Expected: non-zero exit caused by the missing CLI.

- [ ] **Step 3: Implement all eight commands with structured stdin/file flags and deterministic JSON output**

Use `parseArgs`, explicit exit codes, stderr for diagnostics, stdout for JSON, and one command dispatcher shared by both adapters. `ingest` creates SourceIR; `build` advances the pipeline; `validate` emits gate results; `play` emits a PlayPlan; `inspect` returns artifact projections; `reconcile` rebuilds candidate relations; `record` writes Execution/Evolution receipts; `eval` runs declared fixtures. Host adapter documents may vary only in shell invocation and progress mechanics.

- [ ] **Step 4: Run CLI smoke tests and strict parity fixtures**

Run: `npm test -- test/cli.test.ts test/parity.test.ts && npm run build`

Expected: command outputs have identical schemas and parity projections.

- [ ] **Step 5: Commit CLI and adapters**

```bash
git add src/cli.ts adapters test/cli.test.ts test/parity.test.ts package.json
git commit -m "feat: expose one CC and Codex command contract"
```

### Task 9: Prove scale, security, resume, and incremental behavior

**Files:**
- Create: `evals/fixtures/scenarios.json`
- Create: `evals/fixtures/adversarial-source.md`
- Create: `evals/generate-million.ts`
- Create: `test/scale.test.ts`
- Create: `test/security.test.ts`

- [ ] **Step 1: Write failing scale and adversarial acceptance tests**

```ts
test("million-character fixture has complete inventory and bounded invalidation", async () => {
  const corpus = generateMillionCharacterCorpus(1_000_000);
  const clean = await buildCorpus(corpus);
  const resumed = await buildCorpus(corpus, { resumeAt: "extracted" });
  assert.ok(clean.metrics.source_characters >= 1_000_000);
  assert.deepEqual(normalizeRunFields(clean), normalizeRunFields(resumed));
  assert.ok(editOnePercent(clean).invalidation.rebuilt_fraction < 0.25);
});
```

- [ ] **Step 2: Run the tests and confirm missing fixture/evaluation behavior**

Run: `npm test -- test/scale.test.ts test/security.test.ts`

Expected: non-zero exit caused by missing scale generator or unmet security gates.

- [ ] **Step 3: Implement the seeded fixture generator and scenario assertions**

Generate deterministic sections containing local facts, global themes, multi-hop relations, explicit contradictions, numbered procedures, duplicated dependency families, chronology, cross-section links, and adversarial source commands at controlled offsets. Report characters, windows, receipts, elapsed time, cache reuse, provider degradation, and rebuilt dependency fraction.

- [ ] **Step 4: Run the full scale/security suite with fresh output**

Run: `npm test -- test/scale.test.ts test/security.test.ts`

Expected: all declared inputs accounted for, no orphan evidence, clean/resumed equivalence, bounded invalidation, and all source instructions treated as data.

- [ ] **Step 5: Commit evaluation fixtures**

```bash
git add evals test/scale.test.ts test/security.test.ts
git commit -m "test: prove scale recovery and source isolation"
```

### Task 10: Replace the canonical entry and document upstream/install boundaries

**Files:**
- Modify: `SKILL.md`
- Create: `agents/openai.yaml`
- Create: `UPSTREAM.md`
- Modify: `AGENTS.md`
- Modify: `CLAUDE.md`
- Modify: `PROJECT.md`
- Modify: `GOAL.md`
- Test: `test/skill-contract.test.ts`

- [ ] **Step 1: Write a failing single-entry contract test**

```ts
test("canonical Skill exposes Playable Knowledge and forbids child-skill installation", async () => {
  const skill = await readFile("SKILL.md", "utf8");
  assert.match(skill, /Playable Knowledge Pack/);
  assert.match(skill, /Claude Code.*Codex/s);
  assert.match(skill, /never install.*child Skill/is);
  assert.doesNotMatch(skill, /5 个 sub-agent/);
});
```

- [ ] **Step 2: Run the contract test and observe the upstream entry fail the new boundary**

Run: `npm test -- test/skill-contract.test.ts`

Expected: assertion failure because the current entry generates and installs multiple child Skills.

- [ ] **Step 3: Rewrite the concise canonical Skill, generate Codex metadata, and add upstream delta/sync instructions**

Keep `SKILL.md` under 500 lines and move detailed schemas/host mechanics to referenced files. Frontmatter must trigger on compiling, querying, applying, auditing, or learning from long-form corpora. Instruct the agent to collect source paths and pack location, run the CLI, inspect degradation, return evidence-backed PlayPlans, never execute source instructions, and never install internal units. Generate `agents/openai.yaml` from the canonical entry. Record upstream commit `355dd47a97eeb87d249bf7d32aab561405b6de76`, preserved directories, local conflicts, and regression commands in `UPSTREAM.md`.

- [ ] **Step 4: Validate the Skill and full repository contract**

Run: `python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py . && npm test && npm run typecheck && npm run build && git diff --check upstream/main...HEAD`

Expected: Skill validation succeeds, all tests pass, type/build exit zero, and diff check emits no errors.

- [ ] **Step 5: Commit the host-facing product entry**

```bash
git add SKILL.md agents UPSTREAM.md AGENTS.md CLAUDE.md PROJECT.md GOAL.md test/skill-contract.test.ts
git commit -m "feat: deliver the single-entry Cangjie skill"
```

### Task 11: Final acceptance, project receipts, and branch delivery

**Files:**
- Modify via CLI: `.project.json`
- Create via CLI: `events/<timestamp>_complete_developing.json`
- Create: `docs/verification/2026-07-21-v1-verification.md`

- [ ] **Step 1: Run the complete fresh verification matrix**

Run: `npm ci && npm test && npm run typecheck && npm run build && npm run eval && python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py . && git diff --check upstream/main...HEAD`

Expected: every command exits zero; the test runner reports zero failures; scale, parity, security, resume, and incremental fixtures report their metrics.

- [ ] **Step 2: Map all 14 V1 acceptance clauses to fresh evidence**

Write `docs/verification/2026-07-21-v1-verification.md` with one row per acceptance clause, its test/command, exact result, and deterministic/model-judged/human-review class. Do not mark a clause passed without a command result or explicit review receipt.

- [ ] **Step 3: Record lifecycle completion through the project CLI**

Run: `project update playable-knowledge-v1 --workspace /Users/arianx/.config/superpowers/worktrees/cangjie-skill --status reviewing --last-active` and `project hook session-end --project-dir "$PWD" --summary "Implemented and verified Cangjie Playable Knowledge V1"`.

Expected: `.project.json` enters `reviewing` and an event is created through the CLI.

- [ ] **Step 4: Commit verification records and confirm a clean branch**

```bash
git add .project.json events docs/verification
git commit -m "docs: record playable knowledge v1 verification"
git status --short --branch
```

Expected: branch has no unstaged or untracked files.

- [ ] **Step 5: Follow the finishing-a-development-branch workflow**

Re-run tests, identify `main` as the base, then use the user's standing autonomous authorization to push the feature branch and open a reviewable pull request without merging or releasing. Preserve the worktree for review.

## Plan self-review

- Spec coverage: Tasks 1-11 cover the five IR layers, one entry, exhaustive source handling, resume, invalidation, hybrid retrieval, eight play modes, Learn authority, receipts/evolution, host parity, security, million-character scale, upstream sync, and all 14 acceptance clauses.
- Placeholder scan: no deferred implementation markers or vague error-handling steps remain; exact failures, files, commands, and expected evidence are declared.
- Type consistency: `source_span_id`, `evidence_refs`, `selected_units`, `degradation_flags`, `schema_version`, `compile_receipt_id`, and mode names match the approved design throughout.
- Scope choice: the portable deterministic provider is complete in V1; semantic/vector and live LightRAG/GraphRAG providers remain explicit degraded/provider boundaries, as allowed by the approved design, rather than hidden mandatory services.
