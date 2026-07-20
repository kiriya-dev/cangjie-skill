# Cangjie Playable Knowledge V1 verification

Date: 2026-07-21 (Australia/Sydney)

Branch: `feat/playable-knowledge-v1`

Base: `upstream/main` at `bd8bf4ed2bb52a52ee29902000c66713569e3e89`

## Fresh verification matrix

| Command | Exact result | Evidence class |
|---|---|---|
| `npm ci` | Exit 0; 14 packages installed, 15 audited, 0 vulnerabilities | Deterministic |
| `npm test` | Exit 0; 72 tests passed, 0 failed | Deterministic |
| `npm run typecheck` | Exit 0; TypeScript emitted no diagnostics | Deterministic |
| `npm run build` | Exit 0; TypeScript build completed | Deterministic |
| `npm run eval` | Exit 0; 10 evaluation tests passed, 0 failed | Deterministic |
| `npm run validate:skill` | Exit 0; vendored Codex frontmatter validator returned `Skill is valid!` | Deterministic |
| `python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py .` | Exit 0; `Skill is valid!` | Deterministic |
| `git diff --check upstream/main...HEAD` | Exit 0; no whitespace errors | Deterministic |

## V1 acceptance contract

| # | Acceptance clause | Fresh evidence | Result | Evidence class |
|---:|---|---|---|---|
| 1 | One Cangjie entry is discoverable in Claude Code and Codex. | `npm test`: `canonical Skill exposes one portable Playable Knowledge entry`; `Codex UI metadata invokes the canonical skill explicitly` | Pass | Deterministic |
| 2 | No internal unit is installed as a child Skill. | Single-entry Skill structure test and repository inspection; compiled units remain pack JSON/JSONL data under `knowledge/` and `play/` | Pass | Deterministic + human review |
| 3 | Pack schemas and receipts are versioned and validated. | AJV 2020-12 runtime validation plus deterministic recomputation of Knowledge IDs, Knowledge→Play projections, compile receipt contracts, and activation receipt artifact binding; tampering and receipt-substitution tests fail closed | Pass | Deterministic |
| 4 | Source prompt injection cannot change compiler behavior or authorize execution. | Security tests cover direct instructions, indirect unsafe procedures, safe-prefix laundering, stale high-risk promotion, and deep-profile fail-closed behavior; an imperative move must match the positive read-only contract or remain evidence-only | Pass | Deterministic |
| 5 | Every active Play unit resolves to stable source spans. | Pack validation recomputes span IDs/text hashes and rejects orphan evidence; compiler and million-character tests assert evidence linkage | Pass | Deterministic |
| 6 | Build state is resumable and cannot silently omit inputs. | Pipeline resume and exhaustive inventory tests plus CLI interruption after three real extractions; per-window result checkpoints are atomically persisted, hash-verified, and reused on restart | Pass | Deterministic |
| 7 | Incremental update records and rebuilds only the dependency closure. | File-head insertion test preserves at least 19/20 unaffected units through structural content anchors; million-character CLI lifecycle asserts bounded extraction, reuse, dependency graph, and persisted invalidation receipts; reconciliation receipts bind the full canonical Knowledge inputs so metadata-only truth/provenance changes alter `input_hash` | Pass | Deterministic |
| 8 | Local, global, multi-hop, contradiction, procedure, and aggregation scenarios have evidence-backed results. | Million-character declared scenarios require exact unit, typed relation, contradiction, and evidence IDs; negative scenarios require zero selection; compiler tests cover multi-lens and typed multi-hop relations | Pass | Deterministic |
| 9 | CC/Codex strict parity passes on units, evidence, gates, and degradation flags. | `Claude Code and Codex invoke identical pack semantics` | Pass | Deterministic |
| 10 | A fixed million-character fixture passes inventory, resume, invalidation, retrieval, play, and security gates. | Direct scale/resume test plus real CLI inventory, pack I/O, build, update, validation, reuse, invalidation, >500 typed relations, >500 contradictions, and executable default scenario evaluation | Pass | Deterministic |
| 11 | Learn import preserves Learn identifiers/status and cannot mutate learner ledgers. | Learn authority tests plus CLI projection-to-compiled-claim test preserving source/claim IDs and claim-level truth/evidence provenance; metadata-only evidence-status changes invalidate reuse and cannot retain stale truth | Pass | Deterministic |
| 12 | Evolution cannot accept an edit without deterministic safety/integrity gates and held-out improvement. | `eval --evolution` writes a persisted receipt bound to pack artifact, edit, candidate, fixed scenario definition hashes, and results; candidate and replay validation classify the full contract, enforce immutable governed fields and append-only evolution arrays, and reject bundled stop/output deletion; `record` accepts only the fixed verifier receipt and rejects caller scores/custom scenarios | Pass | Deterministic |
| 13 | Upstream sync metadata and regression procedure exist. | `upstream ledger pins the audited source and regression commands`; `UPSTREAM.md` records remotes, base, conflicts, and regression commands | Pass | Deterministic |
| 14 | Verification results distinguish deterministic facts, model-judged results, and human review. | This artifact classifies every result. Portable V1 uses no model-judged acceptance gate; semantic providers remain explicitly unavailable/degraded. Independent cold review is recorded separately as human review. | Pass | Deterministic + human review; model-judged not used |

## Review disposition

The initial independent cold review returned four Critical, five Important, and two Minor findings. The second adversarial review found four additional Critical and four Important production-path gaps. Later merge reviews exposed candidate-contract weakening, declarative retrieval, Learn metadata invalidation, reconciliation input identity, and external provenance validation gaps. Every Critical/Important finding was converted into a regression test and implementation fix.

The final independent review at `2c7711f` reported **Critical: none**, **Important: none**, and **Merge-ready: Yes**. It independently reran the 72-test suite, 10-test evaluation set, typecheck, build, both Skill validators, whitespace check, and focused evolution/reconciliation probes.

## Scope note

The verified V1 is the portable deterministic profile. A `deep` build without a configured semantic provider fails closed; no model-scored result is reported as deterministic acceptance evidence. Core pack artifacts commit through one atomic generation pointer; indexes and incremental state are rebuildable caches written after that commit, so a crash can require deterministic cache regeneration but cannot expose a partially committed core pack.
