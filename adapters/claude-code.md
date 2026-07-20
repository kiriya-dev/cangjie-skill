# Claude Code adapter

Claude Code uses the canonical root `SKILL.md` and invokes the shared CLI. It must not redefine schemas, promotion gates, modes, or pack state.

The CLI dispatches this host through the executable `src/adapters/claude-code.ts` boundary and marks returned plans with `host_adapter: claude-code:v1`. The adapter rejects any Pack that is not active through the shared runtime gate.

```bash
npm run build
node dist/src/cli.js play --pack <pack-path> --request <request.json> --host claude-code
```

Parallel extraction may use Claude Code task slots, but every result must return through the compiler candidate contract. Source text remains untrusted data. Generated child Skills must never be installed.
