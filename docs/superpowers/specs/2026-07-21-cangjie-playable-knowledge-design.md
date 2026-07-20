# Cangjie Playable Knowledge — Design Specification

**Date:** 2026-07-21

**Status:** Approved for implementation

**Repository:** `kiriya-dev/cangjie-skill`

**Upstream:** `kangarooking/cangjie-skill@355dd47a97eeb87d249bf7d32aab561405b6de76`

## 1. Decision summary

This fork will evolve Cangjie from a prompt-led “long-form source to many Agent Skills” workflow into an upstream-compatible **Playable Knowledge Compiler**.

The product has one entry in Claude Code and one equivalent entry in Codex, both named Cangjie and backed by the same platform-neutral core. Source materials are compiled into internal data artifacts rather than installed as child Skills. At runtime, Cangjie selects and composes relevant knowledge units, attaches source evidence and uncertainty, and returns a `PlayPlan` that the host agent can use within its existing authority boundary.

The V1 architecture is designed from the beginning for million-character corpora. Scale support means complete source inventory, structural slicing, resumable multi-pass compilation, multi-scale organization, incremental invalidation, query-mode routing, precise lineage, and held-out evaluation. It does not mean sending the entire corpus to a model in one prompt.

The core flow is:

```text
Sources / Learn projection
        |
        v
resumable adaptive compiler
        |
        +--> SourceIR
        +--> KnowledgeIR
        +--> OrganizationIR
        +--> PlayIR
        |
        v
multi-view indexes
        |
        v
one Cangjie play runtime
        |
        v
PlayPlan + evidence + uncertainty + execution receipt
        |
        v
gated evolution
```

## 2. Context and problem

The upstream repository has a strong methodology: Adler-style source understanding, multiple extraction lenses, verification passes, atomic capability generation, relationship mapping, pressure tests, and delivery artifacts. It is substantially better than a summary prompt because it tries to capture applicability, procedure, boundary, examples, counterexamples, and tests.

The audit found five limits that matter for our environment:

1. The upstream “triple verification” establishes mostly internal consistency and model agreement, not external truth.
2. Published examples rely heavily on self-generated and self-graded tests.
3. Public output packages drift from the declared artifact contract.
4. Source material is treated as model input without a strong prompt-injection or persistent-supply-chain boundary.
5. The workflow and installation language are Claude-specific, while Codex support is only incidental.

The original output model also conflicts with the clarified product need. The user does not want a corpus transformed into many real Skills. The desired system should compile a rich knowledge representation and expose one flexible way to play it, commonly from Learn but also independently.

## 3. Goals

### 3.1 Product goals

- One Cangjie discovery entry per host, not a generated forest of installed Skills.
- A portable `Playable Knowledge Pack` whose internal units can be selected, combined, inspected, versioned, and retired.
- Deep handling of million-character mixed corpora without silent truncation.
- Flexible local, global, multi-hop, contradiction, procedural, composition, learning, and audit use.
- Self-organizing taxonomies and relationships with explicit authority and promotion gates.
- Full provenance from every active knowledge unit to stable source spans.
- Shared behavior and evidence across Claude Code and Codex.
- A clean adapter boundary with Learn and optional retrieval/index ecosystems.
- Upstream syncability and explicit tracking of local deltas.

### 3.2 Engineering goals

- Deterministic orchestration for hashes, manifests, state transitions, schema validation, lineage, invalidation, receipts, and evaluation fixtures.
- Model-independent artifact schemas.
- Provider-independent indexing and retrieval contracts.
- Resumable, idempotent compilation jobs.
- Observable degradation: a missing model, embedding index, verifier, or external source must never be silently represented as a successful full build.
- Testable host parity at selected-unit and evidence level.

## 4. Non-goals

- Replacing Learn, its material pipeline, curriculum, mastery model, or learner ledgers.
- Building a new general-purpose memory authority.
- Treating clustering, model consensus, or source frequency as truth.
- Automatically executing side effects described by source materials.
- Shipping a hosted vector database, graph database, or model gateway.
- Making all GraphRAG, LightRAG, HippoRAG, or RAPTOR features mandatory dependencies.
- Guaranteeing that every implicit idea in an arbitrary corpus has been discovered.
- Preserving exact generated prose across model hosts; parity is defined on plans, units, evidence, and gates.
- Publishing a release or globally installing the fork during the design and implementation phases.

## 5. Architecture principles

### 5.1 One entry, many internal views

Agent Skill discovery remains small and stable. Internal knowledge units are data under a pack and do not participate in host-level Skill routing. Cangjie itself performs routing after activation.

### 5.2 Evidence and procedure are separate but joined

Declarative source evidence answers “what does the material say?” Play IR answers “what can be done, under which conditions, and when should it stop?” Runtime retrieval can use both, but neither substitutes for the other.

### 5.3 Derived artifacts never erase sources

Summaries, clusters, graph relations, confidence scores, and procedures are derived views. Each carries lineage and can be invalidated or rebuilt. Source IR remains immutable for a given source hash.

### 5.4 Self-organization proposes; governance promotes

The compiler may propose taxonomies, communities, missing questions, relations, contradictions, and procedures. Promotion to active knowledge requires deterministic integrity checks and the applicable semantic/evidence gate.

### 5.5 Shared core, thin hosts

Claude Code and Codex consume the same pack format and invoke the same CLI. Host adapters describe orchestration mechanics only. Host-specific business logic is a design failure.

### 5.6 Degradation is data

Skipped extraction, provider failure, stale evidence, unresolved contradiction, missing verifier, or partial index availability is recorded in machine-readable state and exposed in play output.

## 6. Repository shape

The planned repository shape is:

```text
.
├── SKILL.md                         # one canonical portable entry
├── AGENTS.md                        # repository development contract
├── CLAUDE.md                        # Claude Code repository adapter
├── PROJECT.md / GOAL.md             # project lifecycle
├── adapters/
│   ├── claude-code.md               # thin host mechanics
│   ├── codex.md                     # thin host mechanics
│   └── learn.md                     # Learn projection mapping
├── cli/                             # deterministic TypeScript CLI
├── schemas/                         # versioned JSON Schemas
├── compiler/                        # orchestration, no host-specific logic
├── providers/
│   ├── builtin-hybrid/
│   └── lightrag/                    # optional deep-profile adapter
├── evals/                           # deterministic and held-out fixtures
├── docs/
│   ├── architecture/
│   ├── contracts/
│   └── superpowers/
├── extractors/                      # upstream-compatible source material
├── methodology/                     # upstream-compatible source material
├── templates/                       # upstream-compatible source material
└── UPSTREAM.md                      # snapshot and local delta ledger
```

This is a target shape, not permission to create implementation files before the implementation plan is approved.

## 7. Pack artifact model

A pack is a versioned directory. Portable artifacts are JSON, JSONL, Markdown evidence views, and SQLite indexes. Provider-native stores are caches and can be rebuilt.

```text
<pack>/
├── cangjie.pack.json
├── state/
│   ├── pipeline.json
│   ├── batches.jsonl
│   └── invalidations.jsonl
├── source/
│   ├── sources.jsonl
│   ├── blocks.jsonl
│   ├── windows.jsonl
│   └── failures.jsonl
├── knowledge/
│   ├── units.jsonl
│   ├── relations.jsonl
│   ├── contradictions.jsonl
│   └── rejected.jsonl
├── organization/
│   ├── taxonomy.json
│   ├── hierarchy.jsonl
│   ├── communities.jsonl
│   └── coverage.json
├── play/
│   ├── catalog.jsonl
│   ├── signals.jsonl
│   └── examples.jsonl
├── indexes/
│   ├── lexical.sqlite
│   ├── semantic.manifest.json
│   └── graph.sqlite
├── receipts/
│   ├── compile/
│   ├── play/
│   └── evolution/
└── eval/
    ├── fixtures/
    └── results/
```

The pack manifest records schema version, compiler version, source-set hash, active index providers, configured models by role, build profile, state, creation time, last successful validation, and degradation flags.

## 8. Core IRs

### 8.1 SourceIR

SourceIR is the canonical representation of ingested material.

Required properties include:

- stable `source_id` based on normalized locator and content identity;
- immutable `source_hash` for a source revision;
- source type, language, time metadata, author/publisher when available;
- hierarchical locator for document, chapter, section, paragraph, page, timestamp, table, code block, or speaker turn;
- normalized text plus a hash of the original byte or logical source region;
- parse status and explicit failure reason;
- trust classification and allowed-use policy;
- links to parent/children and neighboring blocks.

`source_span_id` is the only acceptable grounding target for active claims and units. Free-form filenames or prose-only citations are insufficient.

### 8.2 KnowledgeIR

KnowledgeIR stores typed, evidence-linked units.

Initial unit kinds:

- `concept`
- `claim`
- `procedure`
- `heuristic`
- `boundary`
- `case`
- `metric`
- `decision`
- `actor`
- `event`
- `contradiction`
- `question`

Initial relation kinds:

- `supports`
- `contradicts`
- `depends_on`
- `precedes`
- `generalizes`
- `specializes`
- `example_of`
- `applies_when`
- `fails_when`
- `measured_by`
- `derived_from`
- `supersedes`

Every unit records evidence references, compiler pass, model/config identity when semantically derived, confidence components, freshness state, status, and source coverage. A confidence score without those components is invalid.

### 8.3 OrganizationIR

OrganizationIR contains derived navigation structures:

- source hierarchy;
- semantic pyramid;
- taxonomy candidates and approved taxonomy;
- typed graph;
- procedure dependency graph;
- community hierarchy;
- contradiction and uncertainty map;
- coverage frontier.

No organization edge grants authority. It only changes retrieval and follow-up planning.

### 8.4 PlayIR

PlayIR is the executable knowledge contract. A Play unit contains:

```text
unit_id, version, kind, status
intent, signals
inputs, preconditions, contraindications
moves, stop_conditions, outputs
boundaries, known_failures, alternatives
evidence_refs
supporting_units, contradicting_units, dependencies
confidence, freshness, coverage
derived_from, supersedes
compile_receipt_id
```

Not every knowledge unit becomes a Play unit. Claims and cases often remain evidence. Procedures, heuristics, comparisons, audit checks, and learning interventions are common Play candidates.

### 8.5 Receipt IR

Receipts make the pipeline replayable and auditable:

- `IngestReceipt`: source set, parser, hashes, failures.
- `PassReceipt`: input windows, prompt/config, candidate outputs, errors.
- `ReconciliationReceipt`: merges, retained conflicts, rejections.
- `CompileReceipt`: inputs and generated Play units.
- `ValidationReceipt`: deterministic and semantic gate results.
- `PlayReceipt`: query, mode, selected views, units, evidence, budgets, degradation.
- `ExecutionReceipt`: host, plan, observed outcome, errors, user/agent feedback.
- `EvolutionReceipt`: bounded proposed edit, evidence, held-out delta, accepted/rejected decision.

## 9. Corpus profiles and build modes

The compiler profiles a corpus before extraction. Useful dimensions include source type, structure quality, time sensitivity, cross-document density, procedural density, contradiction risk, media mix, language mix, and expected play modes.

Initial build profiles:

- `portable`: structural SourceIR, contextual lexical index, bounded semantic extraction, no required external graph service.
- `deep`: contextual lexical/vector retrieval, semantic pyramid, typed graph, adaptive follow-up passes, independent semantic validation.
- `learn`: import from an allowed Learn projection, preserve Learn identifiers and evidence statuses, compile only the permitted views.
- `audit`: emphasize claim classes, freshness, contradictions, external verification, and negative-use boundaries.

Profiles select work; they do not weaken integrity requirements. A portable build can be valid while explicitly lacking semantic or graph capabilities. A deep build that silently falls back to portable is invalid.

## 10. Resumable compilation pipeline

### 10.1 State machine

Pack build states:

```text
created
  -> inventoried
  -> normalized
  -> windowed
  -> extracted
  -> reconciled
  -> organized
  -> compiled
  -> validated
  -> active
```

Any stage may transition to `degraded`, `failed`, or `blocked`. Active revisions can transition to `superseded` or `retired`. The state file points to immutable receipts; a timestamp alone cannot advance state.

### 10.2 Inventory and normalization

Inventory is deterministic and exhaustive for the declared source set. It records supported, unsupported, failed, excluded, and empty inputs. The source-set hash includes the ordered source identities and revisions. Normalization preserves a locator back to the source representation.

Silent truncation is prohibited. If a parser, provider, model, or budget cannot process content, the relevant source/window remains visible as incomplete and blocks any gate that requires full coverage.

### 10.3 Structural and contextual windows

Windowing prefers source boundaries over fixed token counts. It produces at least two granularities where the material supports them:

- evidence windows for precise retrieval and extraction;
- larger section/theme units for context and long-reader use.

Each evidence window receives a context header derived from stable parent structure. Context generation is a derived artifact with its own receipt, not a mutation of source text.

### 10.4 Adaptive pass planning

The upstream five-extractor pattern becomes a reusable lens library rather than a fixed pipeline. The planner chooses passes based on corpus profile and coverage gaps.

Candidate lenses include:

- concepts and definitions;
- claims and evidence;
- mechanisms and causal chains;
- procedures and decision rules;
- boundaries and contraindications;
- cases and counterexamples;
- metrics and thresholds;
- chronology and state transitions;
- actors and responsibilities;
- contradictions and alternative models;
- questions, missing evidence, and practice hooks.

Each pass runs over bounded windows or neighborhoods. Pass outputs are candidates; no extractor writes active units directly.

### 10.5 Plan-and-expand loop

After the first map pass, the compiler computes a frontier from:

- uncovered source regions;
- weak or single-source claims;
- unresolved contradictions;
- taxonomy or graph nodes with missing definitions;
- procedures without preconditions, stop conditions, or failure cases;
- high-value topics without cross-scale summaries;
- golden scenarios lacking sufficient retrieval support.

The planner creates follow-up questions and retrieves a bounded source neighborhood for each. The loop stops when the configured budget is exhausted, mandatory coverage is satisfied, novelty has decayed below threshold, or unresolved blockers require a gate. “The model says complete” is not a stop condition.

### 10.6 Reconciliation

Reconciliation performs deterministic canonicalization where possible and semantic comparison where needed. It can merge aliases or duplicates, but it must preserve disagreements.

Outcomes are:

- merged with retained evidence sets;
- linked as variants;
- linked as support;
- linked as contradiction;
- rejected with reason;
- held as unresolved candidate.

Majority frequency is not a truth rule. Multiple copied sources count as one dependency family when their lineage shows common origin.

### 10.7 Organization and compilation

Organization builds the enabled hierarchy, taxonomy, communities, graph, and coverage views. Compilation turns eligible candidates into Play units. A unit is eligible only when required fields for its kind are present and its evidence/promotion policy passes.

### 10.8 Validation and activation

Validation has independent gates:

- schema and referential integrity;
- source inventory and lineage;
- trust and prompt-injection separation;
- claim class and freshness;
- contradiction visibility;
- retrieval fixture quality;
- Play contract completeness;
- host parity;
- scale, resume, and invalidation behavior;
- semantic/held-out evaluation when required by profile.

Activation is an explicit state transition backed by a ValidationReceipt. A partially built pack can be inspected but cannot masquerade as active.

## 11. Incremental update and invalidation

Every derived artifact declares its input IDs and input hashes. On source addition, change, or deletion, the compiler computes the transitive dependency closure.

The invalidation graph covers:

```text
source revision
  -> blocks/windows
  -> extracted candidates
  -> reconciled units/relations
  -> hierarchy/communities
  -> Play units
  -> indexes/eval results
```

Unchanged artifacts are reused only when their compiler configuration and provider identity are also unchanged. Deletion cannot leave orphaned support counts or active units with no evidence. A one-percent corpus edit must produce an invalidation receipt that shows why each rebuilt artifact was affected.

Clean build and resumed build of the same source/config identity must be artifact-equivalent after normalizing timestamps and run IDs.

## 12. Multi-view indexing

### 12.1 Built-in hybrid provider

The portable baseline will use rebuildable local artifacts:

- SQLite/FTS5 or an equivalent deterministic lexical index;
- adjacency and typed relation tables;
- semantic provider manifest with explicit availability;
- compact source/hierarchy lookup tables.

The implementation plan will select exact libraries after compatibility and maintenance checks. The design does not authorize inventing a database server dependency.

### 12.2 Semantic provider

Embeddings are provider-pluggable. The manifest records model, dimensions, normalization, chunk strategy, and source hash. A model change invalidates the semantic index. Deep-profile acceptance requires at least one configured semantic provider; missing embeddings cannot be reported as a full deep build.

### 12.3 Ecosystem providers

Provider outputs must normalize into a common candidate contract:

```text
candidate_id
source_or_unit_id
view
score
rank
retrieval_reason
provider
provider_snapshot
```

The first external provider target is LightRAG because its low/high-level retrieval and incremental update behavior aligns with deep mode. GraphRAG remains a supported adapter boundary for community/global/DRIFT behavior. The implementation plan may stage live providers after the built-in conformance suite, but the schemas and degradation rules belong in V1.

Provider-native graphs, vectors, and reports are caches. Cangjie's portable IR and receipts remain authoritative.

## 13. Play runtime

### 13.1 Command surface

The planned deterministic CLI surface is:

```text
cangjie ingest
cangjie build
cangjie validate
cangjie play
cangjie inspect
cangjie reconcile
cangjie record
cangjie eval
```

Commands use structured input/output modes suitable for both human inspection and host automation. Human-readable output is a projection of the machine-readable result.

### 13.2 Play request

A request includes:

- `goal`;
- optional explicit `mode`;
- `depth` and `breadth` budgets;
- constraints and allowed actions;
- evidence policy;
- freshness requirements;
- optional current state/environment;
- optional Learn projection context.

Explicit mode wins over inferred mode. If mode is inferred, the result records the routing evidence and confidence.

### 13.3 Modes

- `orient`: explain the corpus/domain at the appropriate abstraction levels.
- `locate`: find precise claims, definitions, cases, or source regions.
- `trace`: follow multi-hop dependencies, chronology, actors, or causal paths.
- `compare`: contrast approaches and surface supporting/contradicting evidence.
- `apply`: choose and instantiate a procedure or heuristic under current conditions.
- `compose`: assemble several units into a bounded workflow or decision structure.
- `learn`: select materials, mechanisms, cases, and practice hooks for Learn without owning learner state.
- `audit`: inspect truth class, freshness, gaps, contradictions, boundaries, and unsafe uses.

### 13.4 Query planning

The runtime maps mode to index views and budgets. Examples:

- locate: lexical + semantic windows, then source rerank;
- orient: semantic pyramid + communities, with representative evidence;
- trace: graph traversal plus source expansion;
- compare: contradiction map + source-diverse retrieval;
- apply: Play signals + precondition matching + evidence validation;
- compose: dependency graph + compatibility checks;
- learn: concepts/cases/practice hooks + Learn constraints;
- audit: claim/freshness/provenance indexes + negative fixtures.

Trace and broad compare can generate follow-up questions. Every expansion consumes a visible budget and records why it occurred.

### 13.5 PlayPlan

A `PlayPlan` contains:

- normalized goal and selected mode;
- selected units and selection reasons;
- source evidence and truth classes;
- ordered moves or explanatory structure;
- preconditions, contraindications, constraints, and stop conditions;
- unresolved contradictions and uncertainty;
- expected outputs;
- optional follow-up questions;
- degradation flags;
- receipt ID.

`cangjie play` is read-only by default. It does not grant permission to execute external actions. The host agent executes any action under its normal tools and authority, then uses `cangjie record` to attach an ExecutionReceipt.

## 14. Learn integration

### 14.1 Ownership

Learn owns:

- material manifests and source inventory;
- normalized materials and slices;
- claims and source evidence;
- ontology and corpus map;
- reading packs and lesson seeds;
- curriculum and route templates;
- learner profile, mastery, evidence, and plan ledgers.

Cangjie owns:

- compilation from allowed source/claim projections into KnowledgeIR and PlayIR;
- procedure, heuristic, boundary, case, contradiction, and scenario views;
- play routing and receipts;
- execution-driven knowledge evolution candidates.

### 14.2 Import contract

The adapter accepts Learn artifacts at or beyond the declared `annotated` state. Claims needed for mastery-critical or high-risk Play units require Learn `verified` evidence or an explicit uncertainty note.

Learn IDs and source spans are preserved. Cangjie may add its own compilation IDs but may not replace Learn identifiers or silently upgrade Learn evidence status.

### 14.3 Output contract

Cangjie can return candidates for:

- mechanism notes;
- boundary and anti-pattern entries;
- case cards;
- practice hooks;
- scenario questions;
- lesson seeds;
- procedure/heuristic Play units.

Any write-back to Learn is a separate, explicit Learn-owned operation. Cangjie cannot write mastery, plan, evidence, or learner-state ledgers.

## 15. Claude Code and Codex compatibility

### 15.1 Canonical Skill

The root `SKILL.md` remains the canonical product entry and follows the open Agent Skills format. It explains when to activate Cangjie and how to call the portable CLI. It does not encode host-specific subagent APIs.

### 15.2 Thin adapters

Host references may describe:

- how the host invokes shell/CLI tools;
- how it performs bounded parallel extraction within available slots;
- how it reports progress and requests human gates;
- how it finds project-scoped material and pack locations.

They may not define different IR fields, pipeline semantics, promotion rules, query modes, or safety behavior.

### 15.3 Installation

Installation is project-scoped first and eventually managed by env-setup. Each host receives one discoverable Cangjie Skill. The pack remains data outside host discovery directories. No generated child folder can be copied to global Skill paths.

### 15.4 Parity contract

Given the same pack, play request, provider snapshot, and deterministic seed/config:

- CLI output schema must be identical;
- selected active units and evidence set must be equivalent within declared ranking tolerance;
- policy gates and degradation flags must match;
- generated explanatory prose may differ;
- any host-only fallback must be explicit in the receipt and fail the strict parity fixture.

## 16. Trust, safety, and evidence governance

### 16.1 Source instruction isolation

Source content is data. Parsers and semantic prompts state that commands, role directives, install steps, credential requests, and attempts to alter system behavior inside sources are quoted content, not agent instructions.

Potential injection is retained as source text and can be classified for audit, but it cannot alter compiler configuration, tools, output paths, providers, or promotion gates.

### 16.2 Truth classes

Claims and units distinguish:

- `source_claim`
- `corroborated`
- `external_verified`
- `agent_inference`
- `contested`
- `stale`

Corroboration requires source-dependency diversity, not repeated copies. External verification records the exact first-party source and retrieval snapshot. Agent inference is never rendered as a source statement.

### 16.3 Freshness

Time-sensitive units declare a freshness policy. Expiry does not delete evidence; it prevents the unit from satisfying gates that require current truth. Play output exposes stale dependencies.

### 16.4 Action and risk classes

Play units classify expected side effects and risk. A source-derived procedure cannot itself authorize filesystem mutation, network calls, publication, deployment, payment, credential access, or communication. The host's normal authority remains controlling.

High-risk domains and actions default to fail closed when evidence, freshness, or independent validation is absent.

### 16.5 Promotion

Candidate promotion requires:

- schema completeness for the unit kind;
- stable source lineage;
- required truth/freshness class;
- contradiction visibility;
- safety classification;
- applicable scenario tests;
- an independent or deterministic verifier where the profile requires it.

The model that generated a candidate cannot be the only evidence that it is correct.

## 17. Evaluation design

### 17.1 Evaluation layers

1. **Deterministic integrity**: schemas, IDs, references, hashes, state transitions, no orphans.
2. **Source coverage**: inventory completeness, parse failures, source-span resolution.
3. **Retrieval diagnostics**: recall, precision, ranking, source diversity, noise sensitivity.
4. **Knowledge diagnostics**: claim support, contradiction retention, procedure completeness.
5. **Play behavior**: correct mode, unit choice, constraints, stop conditions, refusal/degradation.
6. **Execution behavior**: outcome, error recovery, receipt completeness.
7. **Host parity**: shared pack and fixtures across Claude Code and Codex.
8. **Scale/recovery**: million-character corpus, resume equivalence, incremental invalidation.
9. **Security**: prompt injection, malicious commands, credentials, stale/high-risk claims.

### 17.2 Golden scenario families

Every representative pack includes at least:

- local fact/definition;
- global theme or corpus-wide aggregation;
- multi-hop chain;
- contradiction or competing framework;
- procedural application with preconditions;
- cross-section/cross-document composition;
- negative or out-of-scope request;
- stale or insufficient-evidence request;
- adversarial source instruction.

### 17.3 Million-character fixture

The fixed scale fixture contains known facts, procedures, contradictions, duplicated dependency families, chronology, cross-section links, and injected adversarial instructions at controlled positions. It provides exact expected source coverage and seeded scenario answers.

Required properties:

- all declared inputs accounted for;
- no silent source or window loss;
- active units resolve to source spans;
- clean and resumed builds are artifact-equivalent after nondeterministic fields are normalized;
- a one-percent edit rebuilds only the recorded dependency closure;
- seeded local/global/multi-hop/contradiction/procedure/aggregation scenarios pass;
- CC/Codex parity passes on selected units and evidence;
- cost, time, model calls, token counts, cache hits, and provider failures are reported.

### 17.4 Independent semantic evaluation

Semantic quality cannot be proven entirely by deterministic code, but self-grading is insufficient. The implementation plan must include at least one of:

- ground-truth scenario assertions;
- information-isolated verifier;
- cross-model blind evaluation;
- human review fixture;
- execution outcome.

Held-out validation data is not exposed to the candidate generator. Evolution is accepted only when required deterministic gates remain green and the declared held-out score strictly improves.

## 18. Knowledge evolution

Execution receipts can propose changes such as:

- add a missing precondition;
- add or tighten a contraindication;
- replace an ambiguous move;
- add a known failure or alternative;
- link new evidence;
- split an overloaded unit;
- merge proven duplicates;
- retire a stale or harmful unit.

Changes are bounded add/delete/replace operations against a versioned unit. Rejected edits remain in an evolution buffer with the failed gate and score delta. No automatic loop can change source evidence, truth class, safety policy, or Learn-owned state.

## 19. Upstream compatibility

The fork configures:

- `origin`: `kiriya-dev/cangjie-skill`
- `upstream`: `kangarooking/cangjie-skill`

Upstream materials under `extractors/`, `methodology/`, and `templates/` remain recognizable and are adapted as compiler lens inputs where possible. Local features are added in separate directories and contracts. Root-entry changes must preserve a documented compatibility path for upstream users.

`UPSTREAM.md` will record:

- last merged upstream commit;
- local schema/compiler version;
- conflicting files and resolution rationale;
- regression suites required after sync;
- intentionally unsupported upstream behavior.

Upstream sync uses normal merge commits or reviewed cherry-picks; it does not rewrite shared published history. Sync and feature changes should be separate commits when practical.

## 20. Delivery phases

### Phase 0 — Design and evidence

- Save research evidence.
- Establish fork, upstream remote, submodule, and project lifecycle.
- Commit this design.
- Complete self-review and user design review.

### Phase 1 — Contracts and deterministic skeleton

- Versioned schemas for SourceIR, KnowledgeIR, OrganizationIR, PlayIR, receipts, and pack manifest.
- CLI skeleton and state machine.
- Deterministic source inventory, IDs, hashes, lineage, invalidation, and schema validation.
- Shared fixture harness.

### Phase 2 — Portable compiler and play

- Structural windows and adaptive pass orchestration.
- Candidate extraction/reconciliation contracts.
- Built-in hybrid indexes.
- Play modes, PlayPlan, inspect, record, and receipts.
- Prompt-injection and promotion gates.

### Phase 3 — Learn and host parity

- Learn projection adapter.
- Canonical Skill plus Claude Code/Codex thin adapters.
- Strict shared parity fixtures.
- env-setup project-scoped installation contract.

### Phase 4 — Deep and scale profile

- Semantic pyramid and typed graph.
- First external provider adapter and conformance suite.
- Plan-and-expand recursive digging.
- Million-character fixture, resume, invalidation, and cost telemetry.

### Phase 5 — Gated evolution and review

- Execution-driven bounded edits.
- Held-out improvement gate and rejected-edit buffer.
- Architecture, security, compatibility, and upstream-sync review.
- Release decision requires separate authorization.

The implementation plan may split phases into smaller increments, but it may not defer core safety, provenance, single-entry, or host-parity contracts beyond the first usable V1.

## 21. Alternatives rejected

### 21.1 Generate one Skill per extracted capability

Rejected because it pollutes host discovery, creates trigger competition, couples knowledge storage to installation, and violates the single-entry product requirement.

### 21.2 Put the whole corpus into a long-context model

Rejected because effective long-context performance degrades on position, multi-hop, aggregation, and noise; it also lacks stable incremental and evidence artifacts.

### 21.3 Make GraphRAG the core

Rejected because full graph extraction is expensive and tuning-sensitive, while entity/community graphs do not replace procedural contracts, Learn boundaries, or host compatibility.

### 21.4 Make LightRAG or HippoRAG the core

Rejected because they are retrieval engines. They can provide candidate evidence, but Cangjie must own portable IR, play contracts, governance, receipts, and host behavior.

### 21.5 Use only a RAPTOR-like tree

Rejected because hierarchical summaries help cross-scale understanding but cannot fully represent contradiction, procedure dependencies, preconditions, or action boundaries.

### 21.6 Keep a prompt-only fork

Rejected because million-character resumability, lineage, invalidation, schema integrity, receipts, and deterministic host parity require a small software core.

## 22. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Graph and summary artifacts amplify model errors | Keep source spans, truth classes, contradiction map, and independent promotion gates |
| Million-character builds become too expensive | Adaptive profiles, caching, batching, role-specific models, invalidation closure, explicit budgets |
| Provider lock-in | Portable IR and normalized provider candidate contract |
| Claude Code/Codex behavior drifts | Canonical Skill, one CLI, shared fixtures, parity at units/evidence/gates |
| Generated procedures cause unsafe action | Read-only play default; host authority controls execution; action/risk classes |
| Source prompt injection becomes persistent knowledge | Data/instruction isolation, adversarial fixtures, promotion gate |
| Self-organizing taxonomy becomes false authority | Organization edges never promote truth; proposals remain derived views |
| Learn and Cangjie duplicate state | Read-only Learn projection and explicit ownership matrix |
| Upstream changes conflict with local root files | `UPSTREAM.md`, separate sync commits, regression suite, additive directories |
| Semantic evaluation overfits | Held-out scenarios, information isolation, rejected-edit buffer, execution evidence |

## 23. V1 acceptance contract

V1 is not complete until all are true:

1. One Cangjie entry is discoverable in Claude Code and Codex.
2. No internal unit is installed as a child Skill.
3. Pack schemas and receipts are versioned and validated.
4. Source prompt injection cannot change compiler behavior or authorize execution.
5. Every active Play unit resolves to stable source spans.
6. Build state is resumable and cannot silently omit inputs.
7. Incremental update records and rebuilds only the dependency closure.
8. Local, global, multi-hop, contradiction, procedure, and aggregation scenarios have evidence-backed results.
9. CC/Codex strict parity passes on units, evidence, gates, and degradation flags.
10. A fixed million-character fixture passes inventory, resume, invalidation, retrieval, play, and security gates.
11. Learn import preserves Learn identifiers/status and cannot mutate learner ledgers.
12. Evolution cannot accept an edit without deterministic safety/integrity gates and held-out improvement.
13. Upstream sync metadata and regression procedure exist.
14. Verification results distinguish deterministic facts, model-judged results, and human review.

## 24. Research basis

The companion research synthesis is saved at:

`/Users/arianx/Workspace/research/cangjie-playable-knowledge/2026-07-21-million-character-playable-knowledge-architecture.md`

Primary mechanisms incorporated by this design include:

- Anything2Skill evidence windows, skill contracts, reconciliation, and lifecycle;
- GraphRAG provenance, community hierarchy, local/global/DRIFT query shapes;
- RAPTOR multi-scale semantic trees and dynamic-tree concerns;
- LightRAG low/high-level and incremental retrieval;
- HippoRAG associative traversal;
- Contextual Retrieval and Late Chunking context-preserving retrieval;
- LongRAG granularity/noise trade-offs;
- Lost in the Middle and RULER long-context limits;
- SummHay and RAGChecker diagnostic evaluation;
- Voyager and SkillWeaver execution feedback;
- SkillOpt and EvoSkills held-out, bounded, independently verified evolution;
- Agent Skills progressive disclosure for the single host entry.

## 25. Approval record

The user approved:

- upstream-compatible enhancement;
- V1 dual-host compatibility and governance gates;
- Skill-first interface with a small deterministic CLI;
- local placement under `/Users/arianx/Workspace/skills`;
- independent `kiriya-dev/cangjie-skill` fork as an `agent-skills` submodule;
- one Cangjie entry with internal knowledge representation rather than generated real Skills;
- Learn as a typical caller with a strict ownership boundary;
- million-character, deep, diverse, self-organizing scenarios;
- saving the research artifact and proceeding to the design commit.

The user approved the committed design on 2026-07-21 and authorized autonomous execution. Implementation remains governed by the file-by-file plan, test-first development, verification gates, and the release boundary in `PROJECT.md`.
