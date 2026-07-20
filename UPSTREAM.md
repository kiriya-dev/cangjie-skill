# Upstream compatibility ledger

## Snapshot

- Upstream repository: `https://github.com/kangarooking/cangjie-skill.git`
- Audited upstream commit: `355dd47a97eeb87d249bf7d32aab561405b6de76`
- Fork compiler/schema version: `0.1.0` / `1.0.0`
- Sync strategy: reviewed merge commits or reviewed cherry-picks; never rewrite published shared history.

## Preserved upstream surfaces

The `extractors/`, `methodology/`, and `templates/` directories remain recognizable. They are reusable lens/reference inputs to the portable compiler. The fork does not promise that upstream's old `books/<slug>/<child-skill>/` installation output remains the primary product.

## Intentional local deltas

- Root `SKILL.md` now exposes one Playable Knowledge entry instead of generating and installing many child Skills.
- `src/`, `schemas/`, `evals/`, and `adapters/` implement portable compilation, governance, receipts, host parity, scale, and recovery.
- Claude Code and Codex share one schema/CLI/pack contract.
- Learn import is read-only and rejects learner-owned state.
- Source instructions are retained as untrusted evidence and cannot change configuration or authorize execution.

## Likely sync conflicts

- `SKILL.md`: preserve the single-entry and source-isolation contracts while manually incorporating useful upstream methodology changes.
- `README*.md`: upstream wording may still describe multiple installed Skills; keep product claims aligned with the canonical entry.
- `methodology/` and `templates/`: accept compatible improvements, then run compiler, security, scale, and contract regressions.

## Required regression after every sync

```bash
npm ci
npm test
npm run typecheck
npm run build
npm run eval
npm run validate:skill
python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py .
git diff --check upstream/main...HEAD
```

Also inspect `git diff --name-status <previous-upstream>..<new-upstream>` and record conflict rationale in the sync commit. Keep upstream-only sync commits separate from local feature commits whenever practical.
