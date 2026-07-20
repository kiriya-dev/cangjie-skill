import { lstat, mkdir, readFile, readlink, rename, symlink, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

import type { PackData } from "../domain/types.js";

async function atomicWriteText(path: string, content: string): Promise<void> {
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const temporary = join(parent, `.${randomUUID()}.tmp`);
  await writeFile(temporary, content, "utf8");
  await rename(temporary, path);
}

export async function atomicWriteJson(path: string, value: unknown): Promise<void> {
  await atomicWriteText(path, `${JSON.stringify(value, null, 2)}\n`);
}

export async function writeJsonl(path: string, values: readonly unknown[]): Promise<void> {
  const content = values.length === 0 ? "" : `${values.map((value) => JSON.stringify(value)).join("\n")}\n`;
  await atomicWriteText(path, content);
}

export async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

export async function readJsonl<T>(path: string): Promise<T[]> {
  const content = await readFile(path, "utf8");
  if (content.trim().length === 0) return [];
  return content
    .split(/\r?\n/u)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as T);
}

async function writePackFiles(packPath: string, pack: PackData): Promise<void> {
  await Promise.all([
    atomicWriteJson(join(packPath, "cangjie.pack.json"), pack.manifest),
    writeJsonl(join(packPath, "source", "sources.jsonl"), pack.sources),
    writeJsonl(join(packPath, "source", "blocks.jsonl"), pack.spans),
    writeJsonl(join(packPath, "source", "windows.jsonl"), pack.windows),
    writeJsonl(join(packPath, "knowledge", "units.jsonl"), pack.knowledge_units),
    writeJsonl(join(packPath, "knowledge", "relations.jsonl"), pack.relations),
    writeJsonl(join(packPath, "knowledge", "contradictions.jsonl"), pack.contradictions),
    writeJsonl(join(packPath, "knowledge", "rejected.jsonl"), pack.rejected),
    atomicWriteJson(join(packPath, "organization", "organization.json"), pack.organization),
    writeJsonl(join(packPath, "play", "catalog.jsonl"), pack.play_units),
    writeJsonl(join(packPath, "receipts", "receipts.jsonl"), pack.receipts),
  ]);
}

async function atomicSymlink(path: string, target: string): Promise<void> {
  const temporary = join(dirname(path), `.${randomUUID()}.link`);
  await symlink(target, temporary);
  await rename(temporary, path);
}

async function ensureCompatibilityLink(
  packPath: string,
  generation: string,
  name: string,
): Promise<void> {
  const path = join(packPath, name);
  const target = join(".current", name);
  try {
    const status = await lstat(path);
    if (status.isSymbolicLink() && await readlink(path) === target) return;
    if (status.isSymbolicLink()) {
      await unlink(path);
    } else {
      const backup = join(packPath, ".legacy", generation, name);
      await mkdir(dirname(backup), { recursive: true });
      await rename(path, backup);
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  await symlink(target, path);
}

export async function writePack(packPath: string, pack: PackData): Promise<void> {
  const snapshots = join(packPath, ".snapshots");
  await mkdir(snapshots, { recursive: true });
  const nonce = randomUUID();
  const generation = `generation-${Date.now()}-${nonce}`;
  const staging = join(snapshots, `.${nonce}.tmp`);
  const committed = join(snapshots, generation);
  await mkdir(staging, { recursive: true });
  await writePackFiles(staging, pack);
  await rename(staging, committed);
  await atomicSymlink(join(packPath, ".current"), join(".snapshots", generation));
  for (const name of ["cangjie.pack.json", "source", "knowledge", "organization", "play", "receipts"]) {
    await ensureCompatibilityLink(packPath, generation, name);
  }
}

export async function readPack(packPath: string): Promise<PackData> {
  let committedPath = packPath;
  try {
    await lstat(join(packPath, ".current"));
    committedPath = join(packPath, ".current");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const [manifest, sources, spans, windows, knowledgeUnits, relations, contradictions, rejected, organization, playUnits, receipts] = await Promise.all([
    readJson<PackData["manifest"]>(join(committedPath, "cangjie.pack.json")),
    readJsonl<PackData["sources"][number]>(join(committedPath, "source", "sources.jsonl")),
    readJsonl<PackData["spans"][number]>(join(committedPath, "source", "blocks.jsonl")),
    readJsonl<PackData["windows"][number]>(join(committedPath, "source", "windows.jsonl")),
    readJsonl<PackData["knowledge_units"][number]>(join(committedPath, "knowledge", "units.jsonl")),
    readJsonl<PackData["relations"][number]>(join(committedPath, "knowledge", "relations.jsonl")),
    readJsonl<PackData["contradictions"][number]>(join(committedPath, "knowledge", "contradictions.jsonl")),
    readJsonl<PackData["rejected"][number]>(join(committedPath, "knowledge", "rejected.jsonl")),
    readJson<PackData["organization"]>(join(committedPath, "organization", "organization.json")),
    readJsonl<PackData["play_units"][number]>(join(committedPath, "play", "catalog.jsonl")),
    readJsonl<PackData["receipts"][number]>(join(committedPath, "receipts", "receipts.jsonl")),
  ]);
  return {
    manifest,
    sources,
    spans,
    windows,
    knowledge_units: knowledgeUnits,
    relations,
    contradictions,
    rejected,
    organization,
    play_units: playUnits,
    receipts,
  };
}
