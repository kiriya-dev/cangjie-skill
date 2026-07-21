import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("canonical Skill exposes one portable Playable Knowledge entry", async () => {
  const skill = await readFile("SKILL.md", "utf8");
  assert.match(skill, /Playable Knowledge Pack/);
  assert.match(skill, /Claude Code[\s\S]*Codex/);
  assert.match(skill, /cangjie play/);
  assert.match(skill, /never install[^\n]*child Skill/iu);
  assert.match(skill, /source content[^\n]*untrusted data/iu);
  assert.doesNotMatch(skill, /5 个 sub-agent/);
  assert.ok(skill.split(/\r?\n/u).length < 500);
});

test("Codex UI metadata invokes the canonical skill explicitly", async () => {
  const metadata = await readFile("agents/openai.yaml", "utf8");
  assert.match(metadata, /display_name: "Cangjie Playable Knowledge"/);
  assert.match(metadata, /default_prompt: "Use \$cangjie-skill/);
});

test("upstream ledger pins the audited source and regression commands", async () => {
  const ledger = await readFile("UPSTREAM.md", "utf8");
  assert.match(ledger, /355dd47a97eeb87d249bf7d32aab561405b6de76/);
  assert.match(ledger, /git diff --check upstream\/main\.\.\.HEAD/);
  assert.match(ledger, /npm test/);
});
