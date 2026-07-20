# Cangjie Playable Knowledge — Design Self-Review

**Reviewed design:** `5222129911162e3816135cee53f9c4573d604eb4`

**Review date:** 2026-07-21

**Decision:** READY FOR USER REVIEW

## Review method

The design was checked against the approved product decisions, the upstream audit, the Learn material-first contract, the Level-3 research synthesis, project lifecycle rules, the parent repository's dirty-worktree boundary, and a fresh remote clone with recursive submodule checkout.

## Findings

### 1. Single-entry product boundary — pass

The design consistently treats internal knowledge units as pack data and exposes only one Cangjie discovery entry per host. Host Skill routing and internal knowledge routing are separated. No design section reintroduces generated child Skills as an installation unit.

### 2. Million-character depth — pass

The design covers complete source inventory, structural and contextual windows, adaptive extraction, plan-and-expand follow-ups, multi-scale organization, explicit stop conditions, resumability, dependency invalidation, scale telemetry, and a fixed million-character fixture. It does not rely on a model's nominal context window.

### 3. Diverse and self-organizing scenarios — pass

Local, global, multi-hop, contradiction, procedural, composition, learning, and audit modes map to different index views. Taxonomy, graph, communities, questions, and coverage frontiers are auto-proposed, while promotion remains governed.

### 4. Evidence and truth boundary — pass

SourceIR remains canonical. Derived summaries and relations cannot erase evidence. Truth classes distinguish source claims, corroboration, external verification, inference, contested state, and staleness. Copied-source frequency is explicitly excluded as independent corroboration.

### 5. Prompt-injection and action safety — pass

Source content is always data. Source-embedded instructions cannot change configuration or authorize tools and side effects. Play is read-only by default, and execution remains under the host's normal authority.

### 6. Learn ownership — pass

Learn owns materials, claims, ontology, curriculum, and learner ledgers. Cangjie imports an allowed projection, preserves Learn IDs and statuses, and cannot write mastery, plan, evidence, or learner-state ledgers. Candidate write-back is explicitly Learn-owned.

### 7. Claude Code / Codex parity — pass

The design defines one platform-neutral schema/CLI and thin host adapters. Strict parity is tested on selected units, evidence, policy gates, and degradation flags rather than generated prose.

### 8. Ecosystem use without lock-in — pass

GraphRAG, RAPTOR, LightRAG, HippoRAG, contextual retrieval, and late chunking are used as mechanisms or replaceable providers. Portable IR and receipts remain authoritative; provider-native artifacts are rebuildable caches.

### 9. Evaluation quality — pass

Deterministic integrity, retrieval, semantic quality, Play behavior, execution, host parity, scale/recovery, and security are evaluated separately. Held-out tests and information-isolated verification prevent the candidate generator from being the only judge.

### 10. Upstream compatibility — pass

The upstream remote is retained, the current design is an additive one-commit delta from `upstream/main`, and the planned `UPSTREAM.md` records sync state and conflicts. No upstream product file was changed during the design phase.

### 11. Project and repository hygiene — pass with disclosure

The fork design commit contains only project metadata, agent instructions, the goal contract, and the design specification. A fresh clone of `kiriya-dev/agent-skills` with recursive submodules checked out the expected child commit and design document successfully.

The parent `agent-skills` worktree still contains pre-existing unrelated modified and untracked files; they were not staged or changed by this work. The parent branch was already 288 commits ahead of its remote before the submodule commit, so publishing the requested submodule advanced the remote across that existing local history as well. No history was rewritten and no dirty file was included in the submodule commit, but this remote advance is disclosed because it exceeded the single new parent commit.

## Non-blocking implementation decisions

The design intentionally leaves these exact choices to the file-by-file implementation plan:

- the maintained TypeScript SQLite/FTS library;
- the first supported embedding provider and local test substitute;
- whether the first live external deep provider is LightRAG REST or a process adapter;
- exact performance budgets after a measured million-character baseline;
- the smallest representative real-world corpus used alongside the deterministic synthetic scale fixture.

These choices do not alter the approved architecture. The plan must resolve them with current maintenance, portability, testability, and benchmark evidence before implementation.

## Verification evidence

- Child design commit: `5222129911162e3816135cee53f9c4573d604eb4`.
- Parent submodule commit: `341227dabcf032d89d06c1146ead34d1fc6c8fd6`.
- Fresh recursive clone resolved the child to `5222129911162e3816135cee53f9c4573d604eb4`.
- Child delta from `upstream/main`: six documentation/project files, one commit, no product implementation.
- `git diff --check upstream/main...HEAD`: pass.
- `project status`: planning.

## Gate

Do not write the implementation plan or product code until the user reviews the committed design and either approves it or requests a design revision.
