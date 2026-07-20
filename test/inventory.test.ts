import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inventorySources } from "../src/compiler/inventory.js";
import { atomicWriteJson, readJsonl, writeJsonl } from "../src/io/pack-store.js";

test("inventory accounts for supported, empty, and unsupported inputs", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-inventory-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const supported = join(directory, "guide.md");
  const empty = join(directory, "empty.txt");
  const unsupported = join(directory, "audio.mp3");
  await writeFile(supported, "# Guide\n\nAlpha evidence.\n", "utf8");
  await writeFile(empty, "", "utf8");
  await writeFile(unsupported, "not parsed", "utf8");

  const result = await inventorySources([supported, empty, unsupported]);

  assert.equal(result.entries.length, 3);
  assert.deepEqual(result.entries.map((entry) => entry.status), ["supported", "empty", "unsupported"]);
  assert.equal(result.spans.length, 1);
  assert.equal(result.spans[0]?.text, "# Guide\n\nAlpha evidence.\n");
  assert.equal(result.receipt.metrics.declared_inputs, 3);
  assert.equal(result.receipt.metrics.accounted_inputs, 3);
});

test("inventory IDs and source-set hash are deterministic", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-determinism-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "source.txt");
  await writeFile(source, "same bytes", "utf8");

  const first = await inventorySources([source]);
  const second = await inventorySources([source]);

  assert.equal(first.sourceSetHash, second.sourceSetHash);
  assert.equal(first.entries[0]?.source_id, second.entries[0]?.source_id);
  assert.equal(first.spans[0]?.source_span_id, second.spans[0]?.source_span_id);
});

test("source identity survives a content revision while source hash changes", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-revision-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, "source.txt");
  await writeFile(source, "revision one", "utf8");
  const first = await inventorySources([source]);
  await writeFile(source, "revision two", "utf8");
  const second = await inventorySources([source]);

  assert.equal(first.entries[0]?.source_id, second.entries[0]?.source_id);
  assert.notEqual(first.entries[0]?.source_hash, second.entries[0]?.source_hash);
  assert.notEqual(first.sourceSetHash, second.sourceSetHash);
});

test("pack store writes JSON and JSONL atomically and reads them back", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-store-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const jsonPath = join(directory, "state", "pipeline.json");
  const jsonlPath = join(directory, "source", "sources.jsonl");

  await atomicWriteJson(jsonPath, { state: "inventoried" });
  await writeJsonl(jsonlPath, [{ id: 1 }, { id: 2 }]);

  assert.deepEqual(JSON.parse(await readFile(jsonPath, "utf8")), { state: "inventoried" });
  assert.deepEqual(await readJsonl<{ id: number }>(jsonlPath), [{ id: 1 }, { id: 2 }]);
});

test("excluded sources emit no spans and reference-only sources remain non-compilable", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-policy-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const excluded = join(directory, "excluded.md");
  const reference = join(directory, "reference.md");
  await writeFile(excluded, "Excluded secret method.", "utf8");
  await writeFile(reference, "Reference-only background.", "utf8");

  const result = await inventorySources([
    { path: excluded, allowedUse: "excluded" },
    { path: reference, allowedUse: "reference_only" },
  ]);

  assert.deepEqual(result.entries.map((entry) => entry.status), ["excluded", "supported"]);
  assert.deepEqual(result.entries.map((entry) => entry.allowed_use), ["excluded", "reference_only"]);
  assert.equal(result.spans.length, 1);
  assert.equal(result.spans[0]?.source_id, result.entries[1]?.source_id);
});

test("malformed JSON and JSONL are accounted as failed inputs with line diagnostics", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "cangjie-parse-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const json = join(directory, "broken.json");
  const jsonl = join(directory, "broken.jsonl");
  await writeFile(json, "{ broken", "utf8");
  await writeFile(jsonl, '{"ok":true}\n{broken}\n', "utf8");

  const result = await inventorySources([json, jsonl]);

  assert.deepEqual(result.entries.map((entry) => entry.status), ["failed", "failed"]);
  assert.match(result.entries[0]?.error ?? "", /JSON_PARSE_FAILED/);
  assert.match(result.entries[1]?.error ?? "", /JSONL_PARSE_FAILED:2/);
  assert.equal(result.spans.length, 0);
});
