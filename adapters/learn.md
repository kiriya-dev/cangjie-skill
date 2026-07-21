# Learn projection adapter

Learn owns material manifests, claims, ontology, curriculum, mastery, learner evidence, and plan ledgers. Cangjie accepts only `annotated` or `verified` projections, preserves Learn IDs/evidence status, and maps material paths into SourceIR.

The adapter is read-only. Any projection containing mastery, learner profile, plan, evidence, or state ledger fields fails closed. A claim's own `evidence_status` is authoritative: an `annotated` claim remains `source_claim` even when it cites a `verified` source. When duplicate claims reconcile, `external_provenance` retains each Learn claim ID, truth class, and evidence refs; a mixed annotated/verified merge cannot silently upgrade the aggregate. Cangjie may return mechanism notes, boundaries, cases, practice hooks, scenario questions, lesson seeds, and Play units; Learn performs any write-back under its own authority.

```bash
node dist/src/cli.js ingest --pack <pack-path> --learn-projection <projection.json>
node dist/src/cli.js build --pack <pack-path> --profile learn
```
