# Cangjie Playable Knowledge

> Compile books, transcripts, courses, and million-character corpora into traceable, composable knowledge packs served through one entry in Claude Code and Codex.

This is an upstream-compatible fork of [`kangarooking/cangjie-skill`](https://github.com/kangarooking/cangjie-skill). It preserves the upstream RIA-TV++ methodology, specialist extraction lenses, and pressure-testing material while replacing the “install many generated child Skills” delivery model with one Cangjie Skill and data-only Playable Knowledge Packs.

## Why one entry

- Claude Code and Codex use the same pack, schemas, CLI, retrieval, and safety gates.
- Every active Play unit resolves to stable source spans and compiler receipts.
- Contradictions, stale claims, source instructions, risk, and degradation stay explicit.
- Structural windows, per-window atomic checkpoints, closure-driven Knowledge reuse, and dependency invalidation support million-character corpora and incremental rebuilds.
- Learn provides a read-only material projection and retains authority over learner state.

```text
sources / Learn projection
          │
          ▼
SourceIR → Evidence Windows → KnowledgeIR → OrganizationIR → PlayIR
          └──────────── governed receipts and validation ────────────┘
                                      │
                                      ▼
                         one Cangjie Skill entry
                         ├─ Claude Code
                         └─ Codex
```

## Quick start

Node.js 22+ is required.

```bash
npm ci
npm run build

node dist/src/cli.js ingest --pack ./my-pack --source ./book.md
node dist/src/cli.js build --pack ./my-pack --profile portable
node dist/src/cli.js validate --pack ./my-pack
node dist/src/cli.js play \
  --pack ./my-pack \
  --goal "compare the approaches and retain conflicting evidence" \
  --mode compare \
  --host codex
```

Use `--host claude-code` for Claude Code. The eight read-only modes are `orient`, `locate`, `trace`, `compare`, `apply`, `compose`, `learn`, and `audit`. Apply/compose return bounded plans; they do not grant file, network, publication, payment, credential, or communication authority.

## Learn projection

```bash
node dist/src/cli.js ingest --pack ./learn-pack --learn-projection ./projection.json
node dist/src/cli.js build --pack ./learn-pack --profile learn
```

Only `annotated` or `verified` material is accepted. Claim-level evidence is authoritative: an annotated claim stays a `source_claim` even when it cites a verified source. Learner mastery, plans, evidence, and state ledgers fail closed.

## Governed evolution

```bash
node dist/src/cli.js eval --pack ./my-pack --evolution ./candidate.json
node dist/src/cli.js record --pack ./my-pack --evolution ./verified-edit.json
```

Evolution uses the repository's fixed ground-truth scenario suite and binds every scenario-definition hash into the receipt; caller-selected `--scenarios` and caller-authored scores are rejected. Only bounded edits with green integrity/safety gates and a strict improvement in actual scenario pass ratio can activate; field-completeness changes with identical outcomes are rejected. Accepted overlays survive rebuilds with versioned lineage.

Multi-file Pack artifacts are written to an invisible generation and committed by one atomic `.current` pointer. Incomplete snapshots are never read; compatibility symlinks resolve to one committed generation.

## Verification

```bash
npm test
npm run typecheck
npm run build
npm run eval
python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py .
```

`portable` is the deterministic V1 profile. `deep` fails closed when no recorded semantic provider is available.

## Repository map

```text
SKILL.md                  canonical single entry and operating contract
src/                      compiler, governance, retrieval, Play, and CLI
schemas/                  Source/Knowledge/Organization/Play/Receipt IR
adapters/                 Claude Code, Codex, and Learn boundaries
evals/                    executable scenarios and million-character fixture
methodology/ extractors/  retained upstream methodology and extraction lenses
UPSTREAM.md               fork baseline and sync policy
```

See `docs/superpowers/specs/2026-07-21-cangjie-playable-knowledge-design.md` for the full design. Read `UPSTREAM.md` and run the complete regression suite before syncing upstream changes.

## License

MIT. Upstream provenance and the pinned fork base are recorded in `UPSTREAM.md`.
